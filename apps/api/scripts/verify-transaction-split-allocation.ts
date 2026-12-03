import assert from 'node:assert/strict';

process.env.DATABASE_URL ??= 'postgresql://test:test@localhost:5432/test';

const { computeTransactionSplit } = await import('../src/services/Revenue/transactionSplit.service.js');

const company = { id: 'company', type: 'COMPANY' };
const distributor = { id: 'distributor', type: 'DISTRIBUTOR' };
const partner = { id: 'partner', type: 'PARTNER' };
const beforeAgreement = new Date('2026-11-27T12:49:43.000Z');
const duringDistributorAssignment = new Date('2026-12-02T10:58:00.000Z');
const afterPartnerAssignment = new Date('2026-12-02T11:00:00.000Z');
const agreementStart = new Date('2026-12-02T06:18:15.690Z');
const distributorAssignmentStart = new Date('2026-12-02T10:57:53.497Z');
const partnerAssignmentStart = new Date('2026-12-02T10:59:41.882Z');

const tx = (amount: number, occurredAt: Date) => ({
  id: `tx-${amount}-${occurredAt.getTime()}`,
  kioskId: 'A005',
  gameId: 'nilee-games',
  source: null,
  amount,
  occurredAt,
});
const assignment = (id: string, organization: typeof company, assignedFrom: Date, assignedTo: Date | null = null) => ({
  id,
  kioskId: 'A005',
  organization,
  assignedFrom,
  assignedTo,
});
const agreement = (id: string, parentOrg: typeof company, childOrg: typeof distributor, effectiveFrom = agreementStart) => ({
  id,
  parentOrgId: parentOrg.id,
  childOrgId: childOrg.id,
  parentOrg,
  childOrg,
  parentSharePct: 40,
  childSharePct: 60,
  effectiveFrom,
  effectiveTo: null,
});
const context = (kioskAssignments: any[], agreements: any[]) => ({
  gstRate: 0.18,
  pgRate: 0.025,
  kioskAssignments,
  agreements,
  ipProfileBySourceKey: new Map(),
  ipGameMap: new Map(),
  ipAgreements: [],
});

const companyAssignment = assignment('assignment-company', company, new Date('2026-11-24T02:05:37.000Z'), distributorAssignmentStart);
const expertwiseAssignment = assignment('assignment-distributor', distributor, distributorAssignmentStart, partnerAssignmentStart);
const partnerAssignment = assignment('assignment-partner', partner, partnerAssignmentStart);
const companyDistributor = agreement('agreement-company-distributor', company, distributor);
const distributorPartner = agreement('agreement-distributor-partner', distributor, partner, new Date('2026-12-02T06:25:33.394Z'));

const assertResolved = (split: ReturnType<typeof computeTransactionSplit>, expected: Record<string, string | null>) => {
  assert.equal(split.status, 'RESOLVED');
  for (const [key, value] of Object.entries(expected)) {
    assert.equal(split[key as keyof typeof split], value, key);
  }
};

// A005 regression: both historical November payments predate the agreement and stay Company-owned.
assertResolved(computeTransactionSplit(tx(35, new Date('2026-11-24T07:35:37.000Z')), context([companyAssignment], [companyDistributor])), {
  companyShare: '27.83', distributorShare: '0', partnerShare: '0', distributorAgreementId: null, partnerAgreementId: null,
});
assertResolved(computeTransactionSplit(tx(1000, beforeAgreement), context([companyAssignment], [companyDistributor])), {
  companyShare: '795', distributorShare: '0', partnerShare: '0', distributorAgreementId: null, partnerAgreementId: null,
});

// A payment during the direct Distributor assignment deducts GST/gateway first,
// then uses the active 40/60 Company-Distributor agreement on the net amount.
assertResolved(computeTransactionSplit(tx(100, duringDistributorAssignment), context([expertwiseAssignment], [companyDistributor])), {
  companyShare: '31.8', distributorShare: '47.7', partnerShare: '0', distributorAgreementId: 'agreement-company-distributor', partnerAgreementId: null,
});

// A payment after the Partner assignment uses both net agreements: 40% Company,
// then 40/60 of the Distributor remainder.
assertResolved(computeTransactionSplit(tx(100, afterPartnerAssignment), context([partnerAssignment], [companyDistributor, distributorPartner])), {
  companyShare: '31.8', distributorShare: '19.08', partnerShare: '28.62', distributorAgreementId: 'agreement-company-distributor', partnerAgreementId: 'agreement-distributor-partner',
});

// Missing historical agreement is never finalized as a payout.
const missingAgreement = computeTransactionSplit(tx(100, duringDistributorAssignment), context([expertwiseAssignment], []));
assert.equal(missingAgreement.status, 'UNRESOLVED');
assert.match(missingAgreement.unresolvedReason ?? '', /Missing active Company-Distributor agreement/);

// Invalid percentage records are flagged for review rather than silently using a remainder.
const invalidAgreement = { ...companyDistributor, parentSharePct: 70, childSharePct: 40 };
const invalidSplit = computeTransactionSplit(tx(100, duringDistributorAssignment), context([expertwiseAssignment], [invalidAgreement]));
assert.equal(invalidSplit.status, 'UNRESOLVED');
assert.match(invalidSplit.unresolvedReason ?? '', /shares must total 100%/);

console.log('Transaction split allocation verification passed');
