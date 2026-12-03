import { Prisma } from "../../generated/prisma/client";
import { prisma } from "../../utils/db";
import { generateRevenueStatement, type RevenueRow } from "../pdf/revenue.pdf";
import {
  attemptDelivery,
  queueRevenueStatement,
  revenueDeliveryKey,
} from "../email/delivery.service";
import { revenueMonth } from "./revenue-period";

export async function processRevenueStatement(
  targetOrgId: string,
  month: number,
  year: number,
) {
  const { start, end } = revenueMonth(month, year);
  const statementId = await prisma.$transaction(
    async (tx) => {
      // One statement and one durable email job even across workers or manual retries.
      await tx.$queryRawUnsafe(
        "SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext($1))",
        "revenue:" + targetOrgId + ":" + year + ":" + month,
      );
      const existing = await tx.revenueStatement.findUnique({
        where: {
          organizationId_Month_Year: {
            organizationId: targetOrgId,
            Month: month,
            Year: year,
          },
        },
      });
      if (existing) {
        await queueRevenueStatement(tx, targetOrgId, existing.id);
        return existing.id;
      }
      const org = await tx.organization.findUnique({
        where: { id: targetOrgId },
        select: { id: true, name: true, type: true },
      });
      if (!org || org.type === "COMPANY" || org.type === "IP_PARTY") return null;
      const settings = await tx.systemSettings.findUnique({
        where: { id: "default" },
      });
      const gstRate = new Prisma.Decimal(settings?.gstPercentage ?? 18).div(100);
      const pgRate = new Prisma.Decimal(settings?.pgFeePercentage ?? 2.5).div(
        100,
      );
      const tdsRate = new Prisma.Decimal(settings?.tdsPercentage ?? 2).div(100);
      if (gstRate.plus(pgRate).gt(1))
        throw new Error("GST and gateway deductions exceed revenue");
      // TransactionSplit is the immutable, timestamp-resolved allocation ledger.
      // Statements must never reconstruct historical ownership from today's kiosk
      // assignment or agreement configuration: that changes past payouts whenever a
      // kiosk moves or an agreement is amended.
      const agreementIds = await tx.agreement.findMany({
        where: {
          status: { in: ["ACTIVE", "TERMINATED"] },
          OR: [{ parentOrgId: org.id }, { childOrgId: org.id }],
        },
        select: { id: true, parentOrg: { select: { type: true } } },
      });
      const networkAgreementIds = agreementIds.map((agreement) => agreement.id);
      const scope = org.type === "DISTRIBUTOR"
        ? {
            OR: [
              { kioskAssignment: { is: { organizationId: org.id } } },
              { distributorAgreementId: { in: networkAgreementIds } },
              { partnerAgreementId: { in: networkAgreementIds } },
            ],
          }
        : {
            OR: [
              { kioskAssignment: { is: { organizationId: org.id } } },
              { partnerAgreementId: { in: networkAgreementIds } },
            ],
          };
      const splits = await tx.transactionSplit.findMany({
        where: {
          ...scope,
          status: "RESOLVED",
          businessDate: { gte: start, lt: end },
        },
        select: {
          grossAmount: true,
          gstAmount: true,
          pgFeeAmount: true,
          netAmount: true,
          companyShare: true,
          companyRetainedShare: true,
          distributorShare: true,
          partnerShare: true,
          transaction: { select: { kiosk: { select: { machineCode: true } } } },
          distributorAgreement: { select: { parentOrg: { select: { type: true } } } },
          partnerAgreement: { select: { parentOrg: { select: { type: true } } } },
        },
      });
      const rows = new Map<string, RevenueRow>();
      const money = (value: Prisma.Decimal) => value.toDecimalPlaces(2);
      let parentOrgType: "COMPANY" | "DISTRIBUTOR" | undefined;
      for (const split of splits) {
        const companyShare = split.companyRetainedShare ?? split.companyShare ?? new Prisma.Decimal(0);
        const distributorShare = split.distributorShare ?? new Prisma.Decimal(0);
        const partnerShare = split.partnerShare ?? new Prisma.Decimal(0);
        const share = org.type === "PARTNER" ? partnerShare : distributorShare;
        const tds = money(share.mul(tdsRate));
        const amounts = {
          gross: split.grossAmount,
          gst: split.gstAmount ?? new Prisma.Decimal(0),
          pgFee: split.pgFeeAmount ?? new Prisma.Decimal(0),
          net: split.netAmount ?? split.grossAmount,
          companyShare,
          distributorShare,
          partnerShare,
          tds,
          finalPayout: share.minus(tds),
        };
        const code = split.transaction.kiosk.machineCode;
        const row = rows.get(code) ?? {
          machineCode: code,
          gross: 0, gst: 0, pgFee: 0, net: 0,
          companyShare: 0, distributorShare: 0, partnerShare: 0,
          tds: 0, finalPayout: 0,
        };
        for (const key of Object.keys(amounts) as (keyof typeof amounts)[])
          row[key] = new Prisma.Decimal(row[key]).plus(amounts[key]).toNumber();
        rows.set(code, row);
        const parentType = split.partnerAgreement?.parentOrg.type ?? split.distributorAgreement?.parentOrg.type;
        if (parentType === "COMPANY" || parentType === "DISTRIBUTOR") {
          parentOrgType = parentType;
        }
      }
      if (!rows.size) return null;
      const data = [...rows.values()];
      const total = (key: Exclude<keyof RevenueRow, "machineCode">) =>
        data.reduce((sum, row) => sum.plus(row[key]), new Prisma.Decimal(0));
      const pdfPath = await generateRevenueStatement({
        orgName: org.name,
        orgType: org.type,
        ...(parentOrgType ? { parentOrgType } : {}),
        month,
        year,
        gstRate: gstRate.mul(100).toNumber(),
        pgRate: pgRate.mul(100).toNumber(),
        tdsRate: tdsRate.mul(100).toNumber(),
        rows: data,
      });
      const statement = await tx.revenueStatement.create({
        data: {
          organizationId: org.id,
          Month: month,
          Year: year,
          GrossRevenue: total("gross"),
          netRevenue: total("net"),
          companyShare: total("companyShare"),
          distributorShare: total("distributorShare"),
          partnerShare: total("partnerShare"),
          tdsAmount: total("tds"),
          finalPayout: total("finalPayout"),
          pdfPath,
          status: "GENERATED",
        },
      });
      await queueRevenueStatement(tx, targetOrgId, statement.id);
      return statement.id;
    },
    { timeout: 60000 },
  );
  // A saved statement does not imply email delivery. Retry the existing leased job.
  if (statementId && !(await attemptDelivery(revenueDeliveryKey(statementId))))
    throw new Error("Revenue statement email is pending; retry delivery");
  return statementId;
}
