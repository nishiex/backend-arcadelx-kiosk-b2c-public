import { Prisma } from '../../generated/prisma/client';
import { prisma } from '../../utils/db';
import { asyncHandler } from '../../utils/asyncHandler';
import { ApiResponse } from '../../utils/ApiResponse';
import { ApiError } from '../../utils/ApiError';
import { MothershipPaymentsQuerySchema, SettingsSchema, RevenueSeriesQuerySchema } from '@shared-types/validationSchemas/Revenue/revenue.validation';
import { indiaCalendar, revenueMonth } from '../../services/Revenue/revenue-period';
import { RANGE_CONFIG, bucketKey, bucketLabel, rangeBuckets, rangeFilterStart, sqlBucket } from '../../services/Revenue/revenue-series';
import { getMothershipPayments, syncRevenueData } from '../../services/Revenue/revenueTransaction.services';
import { calculatePendingTransactionSplits } from '../../services/Revenue/transactionSplit.service';
import { syncDevices } from '../../services/Revenue/deviceSync.service';
import { mothershipPaymentsCsv, mothershipPaymentsPdf, type MothershipPaymentExportRow } from '../../services/Revenue/mothership-payment-export';

let revenueSyncInFlight: Promise<{ devices: Awaited<ReturnType<typeof syncDevices>> | null; transactions: Awaited<ReturnType<typeof syncRevenueData>>; splits: Awaited<ReturnType<typeof calculatePendingTransactionSplits>> }> | null = null;

async function agreementScopedSplitWhere(orgId: string, orgType: string): Promise<Prisma.TransactionSplitWhereInput> {
  if (orgType === 'COMPANY') return {};
  const agreements = await prisma.agreement.findMany({
    where: orgType === 'DISTRIBUTOR'
      ? { status: { in: ['ACTIVE', 'TERMINATED'] }, OR: [{ parentOrgId: orgId }, { childOrgId: orgId }] }
      : { childOrgId: orgId, status: { in: ['ACTIVE', 'TERMINATED'] } },
    select: { id: true },
  });
  const agreementIds = agreements.map((agreement) => agreement.id);
  return orgType === 'DISTRIBUTOR'
    ? { OR: [{ kioskAssignment: { is: { organizationId: orgId } } }, { distributorAgreementId: { in: agreementIds } }, { partnerAgreementId: { in: agreementIds } }] }
    : { OR: [{ kioskAssignment: { is: { organizationId: orgId } } }, { partnerAgreementId: { in: agreementIds } }] };
}

async function enrichPaymentExportRows(payments: Awaited<ReturnType<typeof getMothershipPayments>>['payments']): Promise<MothershipPaymentExportRow[]> {
  const identifiers = [...new Set(payments.map((payment) => payment.device_id).filter(Boolean))];
  const baseRows = payments.map((payment) => ({ ...payment, payment_date: payment.created_at.slice(0, 10), distributor_name: null, partner_name: null }));
  if (!identifiers.length) return baseRows;
  try {
    const kiosks = await prisma.kiosk.findMany({
      where: { OR: [{ externalDeviceId: { in: identifiers } }, { machineCode: { in: identifiers } }] },
      select: { externalDeviceId: true, machineCode: true, currentOrg: { select: { name: true, type: true } }, assignments: { select: { assignedFrom: true, assignedTo: true, organization: { select: { name: true, type: true } } } } },
    });
    const byIdentifier = new Map<string, (typeof kiosks)[number]>();
    for (const kiosk of kiosks) { if (kiosk.externalDeviceId) byIdentifier.set(kiosk.externalDeviceId, kiosk); byIdentifier.set(kiosk.machineCode, kiosk); }
    return baseRows.map((payment) => {
      const kiosk = byIdentifier.get(payment.device_id), occurredAt = new Date(payment.created_at);
      const assignment = kiosk?.assignments.filter((row) => row.assignedFrom <= occurredAt && (row.assignedTo === null || row.assignedTo > occurredAt)).sort((a, b) => b.assignedFrom.getTime() - a.assignedFrom.getTime())[0];
      const organization = assignment?.organization ?? kiosk?.currentOrg;
      return { ...payment, distributor_name: organization?.type === 'DISTRIBUTOR' ? organization.name : null, partner_name: organization?.type === 'PARTNER' ? organization.name : null };
    });
  } catch { return baseRows; }
}

export const getMothershipPaymentsFeed = asyncHandler(async (req, res) => {
  const { page, pageSize } = MothershipPaymentsQuerySchema.parse(req.query);
  const format = typeof req.query.format === 'string' ? req.query.format.toLowerCase() : 'json';
  if (!['json', 'csv', 'pdf'].includes(format)) throw new ApiError(400, 'format must be json, csv, or pdf');
  const result = await getMothershipPayments();

  // This endpoint is already restricted to Company Owners/Admins by the router.
  // Mothership owns the fleet-wide feed, so do not filter it through local kiosk
  // ownership mappings: an unsynced or renamed local device must not make a healthy
  // upstream payment feed appear empty in production.
  const payments = result.payments
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const enrichedPayments = await enrichPaymentExportRows(payments);
  const total = payments.length;
  if (format === 'csv') { res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', 'attachment; filename="mothership-payments.csv"'); return res.send(mothershipPaymentsCsv(enrichedPayments)); }
  if (format === 'pdf') { res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', 'attachment; filename="mothership-payments.pdf"'); return res.send(await mothershipPaymentsPdf(enrichedPayments)); }
  const pagePayments = enrichedPayments.slice((page - 1) * pageSize, page * pageSize);
  res.json(
    new ApiResponse(
      200,
      {
        ...result,
        total,
        payments: pagePayments,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
      'Mothership payments fetched successfully',
    ),
  );
});

/** Import the current Mothership feed into the local revenue ledger on demand. */
export const syncMothershipPayments = asyncHandler(async (_req, res) => {
  if (!revenueSyncInFlight) {
    revenueSyncInFlight = (async () => {
      const devices = await syncDevices();
      const transactions = await syncRevenueData();
      // Stage B of the nightly `sync-transactions` job, which this on-demand route
      // used to skip. Importing payments without splitting them leaves
      // TransactionSplit empty, so every agreement/share figure reads zero while
      // machine-wise revenue (which reads Transaction directly) is non-zero.
      const splits = await calculatePendingTransactionSplits();
      return { devices, transactions, splits };
    })().finally(() => {
      revenueSyncInFlight = null;
    });
  }
  const result = await revenueSyncInFlight;
  res.json(new ApiResponse(200, result, 'Mothership payments synchronized successfully'));
});

export const getMachineWiseRevenue = asyncHandler(async (req, res) => {
  const orgId = req.membership!.organizationId, orgType = req.membership!.type;
  const now = new Date(), calendar = indiaCalendar(now);
  const today = new Date(Date.UTC(calendar.year, calendar.month - 1, calendar.day) - 330 * 60000);
  const monthStart = revenueMonth(calendar.month, calendar.year).start;
  const agreements = orgType === 'DISTRIBUTOR' ? await prisma.agreement.findMany({ where: { parentOrgId: orgId, status: { in: ['ACTIVE', 'TERMINATED'] } }, select: { childOrgId: true, effectiveFrom: true, effectiveTo: true } }) : [];
  const orgIds = [orgId, ...agreements.map(a => a.childOrgId)];
  const assignments = await prisma.kioskAssignment.findMany({
    where: orgType === 'COMPANY' ? {} : { organizationId: { in: orgIds } },
    include: { organization: { select: { name: true, type: true, childAgreements: { where: { status: { in: ['ACTIVE', 'TERMINATED'] } }, select: { effectiveFrom: true, effectiveTo: true, parentOrg: { select: { name: true, type: true } } } } } }, kiosk: { select: { machineCode: true, location: true, transactions: { where: { occurredAt: { lte: now } }, select: { id: true, amount: true, currency: true, occurredAt: true } } } } },
    orderBy: [{ assignedFrom: 'desc' }, { id: 'asc' }],
  });
  type Row = { machineCode: string; location: string; distributor: string; partner: string; deployedPartner: string; today: number; thisMonth: number; totalRevenue: number };
  const rows = new Map<string, Row>(), seen = new Set<string>();
  for (const assignment of assignments) {
    const code = assignment.kiosk.machineCode;
    const displayDate = assignment.assignedTo ? new Date(assignment.assignedTo.getTime() - 1) : now;
    const parent = assignment.organization.childAgreements.find(a => a.parentOrg.type === 'DISTRIBUTOR' && a.effectiveFrom <= displayDate && (!a.effectiveTo || displayDate < a.effectiveTo));
    const row = rows.get(code) ?? { machineCode: code, location: assignment.kiosk.location || '-', distributor: assignment.organization.type === 'DISTRIBUTOR' ? assignment.organization.name : parent?.parentOrg.name ?? '-', partner: assignment.organization.type === 'PARTNER' ? assignment.organization.name : '-', deployedPartner: assignment.organization.type === 'PARTNER' ? assignment.organization.name : '-', today: 0, thisMonth: 0, totalRevenue: 0 };
    for (const payment of assignment.kiosk.transactions) {
      // Company gross is the raw payment ledger. Distributor and Partner gross
      // must come from the persisted agreement snapshot below: using today's
      // assignment here loses valid historical (and retroactively resolved) splits.
      if (orgType !== 'COMPANY') continue;
      const date = payment.occurredAt;
      if (date < assignment.assignedFrom || (assignment.assignedTo && date >= assignment.assignedTo)) continue;
      if (seen.has(payment.id)) throw new ApiError(409, 'Overlapping kiosk assignment history');
      if (payment.currency !== 'INR') throw new ApiError(409, 'Revenue reporting requires INR transactions');
      seen.add(payment.id);
      row.totalRevenue = new Prisma.Decimal(row.totalRevenue).plus(payment.amount).toNumber();
      if (date >= monthStart) row.thisMonth = new Prisma.Decimal(row.thisMonth).plus(payment.amount).toNumber();
      if (date >= today) row.today = new Prisma.Decimal(row.today).plus(payment.amount).toNumber();
    }
    rows.set(code, row);
  }

  if (orgType !== 'COMPANY') {
    const scopeWhere = await agreementScopedSplitWhere(orgId, orgType);
    const splits = await prisma.transactionSplit.findMany({
      where: { status: 'RESOLVED', ...scopeWhere, transaction: { is: { occurredAt: { lte: now }, currency: 'INR' } } },
      select: {
        transaction: { select: { id: true, amount: true, occurredAt: true, kiosk: { select: { machineCode: true, location: true } } } },
        kioskAssignment: { select: { organization: { select: { name: true, type: true } } } },
        distributorAgreement: { select: { parentOrg: { select: { name: true, type: true } }, childOrg: { select: { name: true, type: true } } } },
        partnerAgreement: { select: { parentOrg: { select: { name: true, type: true } }, childOrg: { select: { name: true, type: true } } } },
      },
    });
    for (const split of splits) {
      const payment = split.transaction, code = payment.kiosk.machineCode;
      if (seen.has(payment.id)) continue;
      seen.add(payment.id);
      const distributor = split.distributorAgreement?.childOrg.type === 'DISTRIBUTOR'
        ? split.distributorAgreement.childOrg.name
        : split.distributorAgreement?.parentOrg.type === 'DISTRIBUTOR' ? split.distributorAgreement.parentOrg.name : '-';
      const partner = split.partnerAgreement?.childOrg.type === 'PARTNER'
        ? split.partnerAgreement.childOrg.name
        : split.kioskAssignment?.organization.type === 'PARTNER' ? split.kioskAssignment.organization.name : '-';
      const row = rows.get(code) ?? { machineCode: code, location: payment.kiosk.location || '-', distributor, partner, deployedPartner: partner, today: 0, thisMonth: 0, totalRevenue: 0 };
      row.totalRevenue = new Prisma.Decimal(row.totalRevenue).plus(payment.amount).toNumber();
      if (payment.occurredAt >= monthStart) row.thisMonth = new Prisma.Decimal(row.thisMonth).plus(payment.amount).toNumber();
      if (payment.occurredAt >= today) row.today = new Prisma.Decimal(row.today).plus(payment.amount).toNumber();
      rows.set(code, row);
    }
  }
  res.json(new ApiResponse(200, { kiosks: [...rows.values()] }, 'Machine-wise revenue fetched successfully'));
});

type RevenueSplitMoney = {
  gross: Prisma.Decimal;
  gst: Prisma.Decimal;
  pgFee: Prisma.Decimal;
  net: Prisma.Decimal;
  companyShare: Prisma.Decimal;
  distributorShare: Prisma.Decimal;
  partnerShare: Prisma.Decimal;
  yourShare: Prisma.Decimal;
  tds: Prisma.Decimal;
  finalPayout: Prisma.Decimal;
};

const emptySplitMoney = (): RevenueSplitMoney => ({
  gross: new Prisma.Decimal(0),
  gst: new Prisma.Decimal(0),
  pgFee: new Prisma.Decimal(0),
  net: new Prisma.Decimal(0),
  companyShare: new Prisma.Decimal(0),
  distributorShare: new Prisma.Decimal(0),
  partnerShare: new Prisma.Decimal(0),
  yourShare: new Prisma.Decimal(0),
  tds: new Prisma.Decimal(0),
  finalPayout: new Prisma.Decimal(0),
});

const SPLIT_MONEY_KEYS = ['gross', 'gst', 'pgFee', 'net', 'companyShare', 'distributorShare', 'partnerShare', 'yourShare', 'tds', 'finalPayout'] as const;
const splitMoneyNumbers = (value: RevenueSplitMoney) =>
  Object.fromEntries(SPLIT_MONEY_KEYS.map((key) => [key, value[key].toDecimalPlaces(2).toNumber()])) as Record<(typeof SPLIT_MONEY_KEYS)[number], number>;

type RevenueSplitKioskRow = RevenueSplitMoney & { machineCode: string; location: string; transactions: number };

/**
 * Agreement-aware revenue shares for the authenticated organization's scope.
 *
 * Every resolved split is counted exactly once and filed under the agreement that
 * actually governed the kiosk at the transaction instant (the leaf agreement on
 * the split row). Splits that could not be resolved are reported separately instead of
 * being silently dropped, so allocated + unallocated always equals the split ledger.
 */
export const getRevenueSplits = asyncHandler(async (req, res) => {
  const period = typeof req.query.period === 'string' ? req.query.period : 'totalRevenue';
  if (!['today', 'thisMonth', 'totalRevenue'].includes(period)) {
    throw new ApiError(400, 'Invalid revenue split period');
  }

  // Optional IST calendar range. TransactionSplit.businessDate is a @db.Date, so the
  // bounds are UTC midnights of the calendar days, not IST instants.
  const parseDay = (value: unknown, field: string): Date | null => {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      throw new ApiError(400, `${field} must be an ISO date (YYYY-MM-DD)`);
    }
    const parsed = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
      throw new ApiError(400, `${field} is not a valid calendar date`);
    }
    return parsed;
  };
  const from = parseDay(req.query.from, 'from');
  const to = parseDay(req.query.to, 'to');
  if (from && to && from.getTime() > to.getTime()) {
    throw new ApiError(400, 'from must be on or before to');
  }

  const orgId = req.membership!.organizationId;
  const orgType = req.membership!.type;
  const networkAgreements = orgType === 'COMPANY'
    ? []
    : await prisma.agreement.findMany({
        where: orgType === 'DISTRIBUTOR'
          ? {
              status: { in: ['ACTIVE', 'TERMINATED'] },
              OR: [{ parentOrgId: orgId }, { childOrgId: orgId }],
            }
          : { childOrgId: orgId, status: { in: ['ACTIVE', 'TERMINATED'] } },
        select: { id: true },
      });
  const networkAgreementIds = networkAgreements.map((agreement) => agreement.id);

  // Scope by the agreement that governs each split instead of every assignment the
  // organization ever had: a partner that moved between distributors otherwise
  // appeared in both distributors' books.
  const scopeWhere: Prisma.TransactionSplitWhereInput = orgType === 'COMPANY'
    ? {}
    : orgType === 'DISTRIBUTOR'
      ? {
          OR: [
            { kioskAssignment: { is: { organizationId: orgId } } },
            { distributorAgreementId: { in: networkAgreementIds } },
            { partnerAgreementId: { in: networkAgreementIds } },
          ],
        }
      : {
          OR: [
            { kioskAssignment: { is: { organizationId: orgId } } },
            { partnerAgreementId: { in: networkAgreementIds } },
          ],
        };

  const now = new Date();
  let dateWhere: Prisma.TransactionSplitWhereInput = {};
  let rangeStart: Date | null = from;
  let rangeEndExclusive: Date | null = to ? new Date(to.getTime() + 86_400_000) : null;
  if (from || to) {
    dateWhere = {
      businessDate: {
        ...(from ? { gte: from } : {}),
        ...(rangeEndExclusive ? { lt: rangeEndExclusive } : {}),
      },
    };
  } else if (period === 'today') {
    const calendar = indiaCalendar(now);
    rangeStart = new Date(Date.UTC(calendar.year, calendar.month - 1, calendar.day));
    rangeEndExclusive = new Date(rangeStart.getTime() + 86_400_000);
    dateWhere = { businessDate: { gte: rangeStart, lt: rangeEndExclusive } };
  } else if (period === 'thisMonth') {
    const calendar = indiaCalendar(now);
    rangeStart = new Date(Date.UTC(calendar.year, calendar.month - 1, 1));
    rangeEndExclusive = new Date(Date.UTC(calendar.year, calendar.month, 1));
    dateWhere = { businessDate: { gte: rangeStart, lt: rangeEndExclusive } };
  }

  const splits = await prisma.transactionSplit.findMany({
    where: { ...scopeWhere, ...dateWhere },
    select: {
      status: true,
      grossAmount: true,
      gstAmount: true,
      pgFeeAmount: true,
      netAmount: true,
      companyShare: true,
      distributorShare: true,
      partnerShare: true,
      companyRetainedShare: true,
      distributorAgreementId: true,
      partnerAgreementId: true,
      transaction: { select: { kiosk: { select: { machineCode: true, location: true } } } },
      kioskAssignment: {
        select: {
          organization: { select: { id: true, name: true, type: true } },
          kiosk: { select: { machineCode: true, location: true } },
        },
      },
    },
  });

  const referencedAgreementIds = [...new Set(
    splits.flatMap((split) => [split.distributorAgreementId, split.partnerAgreementId]).filter((id): id is string => Boolean(id)),
  )];
  const agreementRows = referencedAgreementIds.length
    ? await prisma.agreement.findMany({
        where: { id: { in: referencedAgreementIds } },
        select: {
          id: true,
          parentSharePct: true,
          childSharePct: true,
          status: true,
          effectiveFrom: true,
          effectiveTo: true,
          parentOrg: { select: { id: true, name: true, type: true } },
          childOrg: { select: { id: true, name: true, type: true } },
        },
      })
    : [];
  const agreementById = new Map(agreementRows.map((agreement) => [agreement.id, agreement]));

  const settings = await prisma.systemSettings.findUnique({ where: { id: 'default' }, select: { tdsPercentage: true } });
  const tdsRate = Number(settings?.tdsPercentage ?? 2) / 100;
  const decimal = (value: unknown) => new Prisma.Decimal(value == null ? 0 : String(value));

  const applySplit = (target: RevenueSplitMoney & { transactions: number }, split: (typeof splits)[number]) => {
    const companyShare = split.companyRetainedShare ?? split.companyShare ?? 0;
    const distributorShare = split.distributorShare ?? 0;
    const partnerShare = split.partnerShare ?? 0;
    const yourShare = orgType === 'COMPANY' ? companyShare : orgType === 'DISTRIBUTOR' ? distributorShare : partnerShare;
    const yourShareValue = decimal(yourShare);
    const tds = orgType === 'COMPANY' ? new Prisma.Decimal(0) : yourShareValue.times(tdsRate);
    target.gross = target.gross.plus(split.grossAmount);
    target.gst = target.gst.plus(split.gstAmount ?? 0);
    target.pgFee = target.pgFee.plus(split.pgFeeAmount ?? 0);
    target.net = target.net.plus(split.netAmount ?? 0);
    target.companyShare = target.companyShare.plus(split.companyShare ?? 0);
    target.distributorShare = target.distributorShare.plus(distributorShare);
    target.partnerShare = target.partnerShare.plus(partnerShare);
    target.yourShare = target.yourShare.plus(yourShareValue);
    target.tds = target.tds.plus(tds);
    target.finalPayout = target.finalPayout.plus(yourShareValue.minus(tds));
    target.transactions += 1;
  };

  const totals = { ...emptySplitMoney(), transactions: 0 };
  const unallocated = { ...emptySplitMoney(), transactions: 0 };
  const rows = new Map<string, RevenueSplitKioskRow>();
  const groupMap = new Map<string, { agreementId: string | null; directOrgName: string | null; totals: RevenueSplitMoney & { transactions: number }; kiosks: Map<string, RevenueSplitKioskRow> }>();
  const parties = new Map<string, { organizationId: string; name: string; type: string; share: Prisma.Decimal }>();
  const addParty = (organization: { id: string; name: string; type: string } | null | undefined, share: Prisma.Decimal) => {
    if (!organization || share.isZero()) return;
    const current = parties.get(organization.id) ?? { organizationId: organization.id, name: organization.name, type: organization.type, share: new Prisma.Decimal(0) };
    current.share = current.share.plus(share);
    parties.set(organization.id, current);
  };

  for (const split of splits) {
    // Unresolved splits have no trustworthy allocation. Keep their gross visible so
    // the agreement table can be reconciled against the ledger instead of hiding it.
    if (split.status !== 'RESOLVED') {
      unallocated.gross = unallocated.gross.plus(split.grossAmount);
      unallocated.net = unallocated.net.plus(split.netAmount ?? 0);
      unallocated.transactions += 1;
      continue;
    }

    const assignment = split.kioskAssignment;
    const kiosk = assignment?.kiosk ?? split.transaction.kiosk;
    applySplit(totals, split);
    const machineKey = kiosk.machineCode;
    const machineRow = rows.get(machineKey) ?? { ...emptySplitMoney(), machineCode: machineKey, location: kiosk.location ?? '-', transactions: 0 };
    applySplit(machineRow, split);
    rows.set(machineKey, machineRow);

    const partnerAgreement = split.partnerAgreementId ? agreementById.get(split.partnerAgreementId) : undefined;
    const distributorAgreement = split.distributorAgreementId ? agreementById.get(split.distributorAgreementId) : undefined;
    const leafAgreement = partnerAgreement ?? distributorAgreement;
    const groupKey = leafAgreement ? `agreement:${leafAgreement.id}` : `direct:${assignment?.organization.id ?? 'unassigned'}`;
    const group = groupMap.get(groupKey) ?? {
      agreementId: leafAgreement?.id ?? null,
      directOrgName: leafAgreement ? null : assignment?.organization.name ?? 'Unassigned',
      totals: { ...emptySplitMoney(), transactions: 0 },
      kiosks: new Map<string, RevenueSplitKioskRow>(),
    };
    applySplit(group.totals, split);
    const groupKiosk = group.kiosks.get(machineKey) ?? { ...emptySplitMoney(), machineCode: machineKey, location: kiosk.location ?? '-', transactions: 0 };
    applySplit(groupKiosk, split);
    group.kiosks.set(machineKey, groupKiosk);
    groupMap.set(groupKey, group);

    // Party totals use the money each party actually keeps, so IP royalty is
    // excluded from the Company figure exactly as the headline "Your share" is.
    const companyOrg = distributorAgreement?.parentOrg.type === 'COMPANY'
      ? distributorAgreement.parentOrg
      : partnerAgreement?.parentOrg.type === 'COMPANY'
        ? partnerAgreement.parentOrg
        : assignment?.organization.type === 'COMPANY'
          ? assignment.organization
          : null;
    const distributorOrg = distributorAgreement?.childOrg.type === 'DISTRIBUTOR'
      ? distributorAgreement.childOrg
      : partnerAgreement?.parentOrg.type === 'DISTRIBUTOR'
        ? partnerAgreement.parentOrg
        : assignment?.organization.type === 'DISTRIBUTOR'
          ? assignment.organization
          : null;
    const partnerOrg = partnerAgreement?.childOrg.type === 'PARTNER'
      ? partnerAgreement.childOrg
      : assignment?.organization.type === 'PARTNER'
        ? assignment.organization
        : null;
    addParty(companyOrg, decimal(split.companyRetainedShare ?? split.companyShare));
    addParty(distributorOrg, decimal(split.distributorShare));
    addParty(partnerOrg, decimal(split.partnerShare));
  }

  const agreements = [...groupMap.values()]
    .map((group) => {
      const agreement = group.agreementId ? agreementById.get(group.agreementId) : undefined;
      return {
        ...splitMoneyNumbers(group.totals),
        transactions: group.totals.transactions,
        agreementId: group.agreementId,
        label: agreement ? `${agreement.parentOrg.name} → ${agreement.childOrg.name}` : `Direct · ${group.directOrgName ?? 'Unassigned'}`,
        parentOrgName: agreement?.parentOrg.name ?? null,
        childOrgName: agreement?.childOrg.name ?? null,
        parentSharePct: agreement ? Number(agreement.parentSharePct) : null,
        childSharePct: agreement ? Number(agreement.childSharePct) : null,
        status: agreement?.status ?? null,
        effectiveFrom: agreement?.effectiveFrom.toISOString() ?? null,
        effectiveTo: agreement?.effectiveTo?.toISOString() ?? null,
        kiosks: [...group.kiosks.values()].map((row) => ({
          ...splitMoneyNumbers(row),
          machineCode: row.machineCode,
          location: row.location,
          transactions: row.transactions,
        })),
      };
    })
    .sort((a, b) => b.gross - a.gross);

  const typeOrder: Record<string, number> = { COMPANY: 0, DISTRIBUTOR: 1, PARTNER: 2 };
  const ledgerGross = totals.gross.plus(unallocated.gross);
  const ledgerNet = totals.net.plus(unallocated.net);
  const result = {
    period,
    organizationType: orgType,
    tdsPercentage: Number((tdsRate * 100).toFixed(2)),
    range: {
      from: (from ?? rangeStart)?.toISOString().slice(0, 10) ?? null,
      to: to
        ? to.toISOString().slice(0, 10)
        : rangeEndExclusive
          ? new Date(rangeEndExclusive.getTime() - 86_400_000).toISOString().slice(0, 10)
          : null,
    },
    unresolvedCount: unallocated.transactions,
    reconciliation: {
      ledgerGross: ledgerGross.toDecimalPlaces(2).toNumber(),
      ledgerNet: ledgerNet.toDecimalPlaces(2).toNumber(),
      allocatedNet: totals.net.toDecimalPlaces(2).toNumber(),
      unallocatedNet: unallocated.net.toDecimalPlaces(2).toNumber(),
      difference: ledgerNet.minus(totals.net).minus(unallocated.net).toDecimalPlaces(2).toNumber(),
    },
    totals: splitMoneyNumbers(totals),
    parties: [...parties.values()]
      .sort((a, b) => (typeOrder[a.type] ?? 9) - (typeOrder[b.type] ?? 9) || b.share.comparedTo(a.share))
      .map((party) => ({ organizationId: party.organizationId, name: party.name, type: party.type, share: party.share.toDecimalPlaces(2).toNumber() })),
    agreements,
    rows: [...rows.values()].map((row) => ({
      ...splitMoneyNumbers(row),
      machineCode: row.machineCode,
      location: row.location,
      transactions: row.transactions,
    })),
  };
  res.json(new ApiResponse(200, result, 'Agreement-aware revenue splits fetched successfully'));
});
const defaults = { id: 'default', gstPercentage: 18, pgFeePercentage: 2.5, tdsPercentage: 2 };
/**
 * Revenue trend for the dashboard chart.
 *
 * Read-only and additive. It applies exactly the same organization scoping and
 * assignment/INR filters as `getMachineWiseRevenue` above, so the two endpoints
 * always agree for the same window; it only groups the payments into IST buckets
 * (day, ISO week, or month) instead of summing them per machine/today/month.
 */
export const getRevenueSeries = asyncHandler(async (req, res) => {
  const { range } = RevenueSeriesQuerySchema.parse(req.query);
  const orgId = req.membership!.organizationId, orgType = req.membership!.type;
  const now = new Date();
  const bucket = sqlBucket(range);
  const from = rangeFilterStart(range, now);
  // Company trend reads raw payments. Distributor/Partner trend reads the same
  // historical agreement snapshot as the split ledger, so a later kiosk move
  // cannot erase revenue already allocated to their agreement.
  if (orgType !== 'COMPANY') {
    const scopeWhere = await agreementScopedSplitWhere(orgId, orgType);
    const splits = await prisma.transactionSplit.findMany({
      where: { status: 'RESOLVED', ...scopeWhere, transaction: { is: { occurredAt: { gte: from, lte: now }, currency: 'INR' } } },
      select: { transaction: { select: { amount: true, occurredAt: true } } },
    });
    const totals = new Map<string, number>();
    for (const split of splits) {
      const key = bucketKey(split.transaction.occurredAt, bucket);
      totals.set(key, new Prisma.Decimal(totals.get(key) ?? 0).plus(split.transaction.amount).toNumber());
    }
    const points = rangeBuckets(range, now).map(start => {
      const key = start.toISOString().slice(0, 10);
      return { key, label: bucketLabel(start, bucket), revenue: totals.get(key) ?? 0 };
    });
    const total = points.reduce((sum, point) => new Prisma.Decimal(sum).plus(point.revenue).toNumber(), 0);
    return res.json(new ApiResponse(200, { range, granularity: RANGE_CONFIG[range].granularity, bucket, currency: 'INR', total, points }, 'Revenue series fetched successfully'));
  }

  const assignments = await prisma.kioskAssignment.findMany({
    where: {},
    select: { organizationId: true, assignedFrom: true, assignedTo: true, kiosk: { select: { transactions: { where: { occurredAt: { gte: from, lte: now } }, select: { id: true, amount: true, currency: true, occurredAt: true } } } } },
    orderBy: [{ assignedFrom: 'desc' }, { id: 'asc' }],
  });
  const totals = new Map<string, number>(), seen = new Set<string>();
  for (const assignment of assignments) {
    for (const payment of assignment.kiosk.transactions) {
      const date = payment.occurredAt;
      // The payment must belong to this organization's assignment window...
      if (date < assignment.assignedFrom || (assignment.assignedTo && date >= assignment.assignedTo)) continue;
      if (seen.has(payment.id)) throw new ApiError(409, 'Overlapping kiosk assignment history');
      if (payment.currency !== 'INR') throw new ApiError(409, 'Revenue reporting requires INR transactions');
      seen.add(payment.id);
      // Bucket the payment into its IST day/week/month.
      const key = bucketKey(date, bucket);
      totals.set(key, new Prisma.Decimal(totals.get(key) ?? 0).plus(payment.amount).toNumber());
    }
  }
  // Every bucket in the range is returned, so gaps chart as zero.
  const points = rangeBuckets(range, now).map(start => {
    const key = start.toISOString().slice(0, 10);
    return { key, label: bucketLabel(start, bucket), revenue: totals.get(key) ?? 0 };
  });
  const total = points.reduce((sum, point) => new Prisma.Decimal(sum).plus(point.revenue).toNumber(), 0);
  res.json(new ApiResponse(200, { range, granularity: RANGE_CONFIG[range].granularity, bucket, currency: 'INR', total, points }, 'Revenue series fetched successfully'));
});
export const getSystemSettings = asyncHandler(async (_req, res) => {
  const settings = await prisma.systemSettings.findUnique({ where: { id: 'default' } });
  res.json(new ApiResponse(200, { settings: settings ?? defaults }));
});
export const updateSystemSettings = asyncHandler(async (req, res) => {
  const input = SettingsSchema.parse(req.body);
  const settings = await prisma.systemSettings.upsert({
    where: { id: 'default' },
    update: {
      ...(input.gstPercentage === undefined ? {} : { gstPercentage: input.gstPercentage }),
      ...(input.pgFeePercentage === undefined ? {} : { pgFeePercentage: input.pgFeePercentage }),
      ...(input.tdsPercentage === undefined ? {} : { tdsPercentage: input.tdsPercentage }),
    },
    create: {
      id: 'default',
      gstPercentage: input.gstPercentage ?? 18,
      pgFeePercentage: input.pgFeePercentage ?? 2.5,
      tdsPercentage: input.tdsPercentage ?? 2,
    },
  });
  res.json(new ApiResponse(200, { settings }, 'System financial settings updated successfully'));
});
