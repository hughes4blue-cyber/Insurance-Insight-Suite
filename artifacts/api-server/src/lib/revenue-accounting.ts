import type {
  brokersTable,
  policiesTable,
  revenueTransactionsTable,
} from "@workspace/db";

export type RevenuePolicy = typeof policiesTable.$inferSelect;
export type RevenueLedgerEntry = typeof revenueTransactionsTable.$inferSelect;
export type RevenueBroker = typeof brokersTable.$inferSelect;

export const num = (value: number | null | undefined): number => value ?? 0;

export const normalizePercent = (value: number | null | undefined): number => {
  const rate = num(value);
  return rate > 1 ? rate / 100 : rate;
};

export const sideForPolicy = (
  policy: RevenuePolicy,
): "wholesale" | "retail" =>
  policy.channel === "broker" ? "wholesale" : "retail";

export const appliesToSide = (
  side: "all" | "wholesale" | "retail",
  businessSide: "wholesale" | "retail",
): boolean => side === "all" || side === businessSide;

export function policyDates(
  policy: RevenuePolicy,
): { effective: Date; expiration: Date } | null {
  if (!policy.effectiveDate) return null;
  const effective = new Date(`${policy.effectiveDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(effective.getTime())) return null;
  const expiration = policy.expirationDate
    ? new Date(`${policy.expirationDate.slice(0, 10)}T00:00:00Z`)
    : new Date(effective);
  if (!policy.expirationDate) {
    expiration.setUTCFullYear(expiration.getUTCFullYear() + 1);
  }
  if (Number.isNaN(expiration.getTime()) || expiration <= effective) return null;
  return { effective, expiration };
}

export function earnedFraction(policy: RevenuePolicy, asOf: Date): number {
  const dates = policyDates(policy);
  if (!dates || asOf <= dates.effective) return 0;
  if (asOf >= dates.expiration) return 1;
  return Math.max(
    0,
    Math.min(
      1,
      (asOf.getTime() - dates.effective.getTime()) /
        (dates.expiration.getTime() - dates.effective.getTime()),
    ),
  );
}

export function expectedAgencyRevenue(policy: RevenuePolicy): number {
  if (policy.agencyCommissionAmount != null) {
    return num(policy.agencyCommissionAmount);
  }
  return num(policy.annualPremium) *
    normalizePercent(policy.agencyCommissionPercent);
}

export function isActiveForRevenue(policy: RevenuePolicy): boolean {
  return !["cancelled", "expired", "non_renewal"].includes(policy.status);
}

export function metricsForPolicies(
  policies: RevenuePolicy[],
  asOf: Date,
) {
  const expectedRevenue = policies.reduce(
    (sum, policy) => sum + expectedAgencyRevenue(policy),
    0,
  );
  const earnedRevenue = policies.reduce(
    (sum, policy) =>
      sum + expectedAgencyRevenue(policy) * earnedFraction(policy, asOf),
    0,
  );
  return {
    totalPremium: policies.reduce(
      (sum, policy) => sum + num(policy.annualPremium),
      0,
    ),
    expectedRevenue,
    earnedRevenue,
    unearnedRevenue: Math.max(0, expectedRevenue - earnedRevenue),
    collectedPremium: policies.reduce(
      (sum, policy) => sum + num(policy.premiumCollected),
      0,
    ),
    outstandingPremium: policies.reduce(
      (sum, policy) => sum + num(policy.balance),
      0,
    ),
    pastDuePremium: policies.reduce(
      (sum, policy) => sum + num(policy.pastDueBalance),
      0,
    ),
  };
}

export function actualAgencyRevenue(entries: RevenueLedgerEntry[]): number {
  return entries
    .filter(
      (entry) =>
        entry.type === "agency_revenue_received" &&
        entry.status === "received",
    )
    .reduce((sum, entry) => sum + num(entry.amount), 0);
}

export function paidBrokerCommission(entries: RevenueLedgerEntry[]): number {
  return entries
    .filter(
      (entry) =>
        entry.type === "broker_commission_paid" && entry.status === "paid",
    )
    .reduce((sum, entry) => sum + num(entry.amount), 0);
}

export function expectedBrokerCommission(
  policies: RevenuePolicy[],
  brokers: RevenueBroker[],
): number {
  const brokerMap = new Map(brokers.map((broker) => [broker.id, broker]));
  return policies
    .filter((policy) => sideForPolicy(policy) === "wholesale")
    .reduce((sum, policy) => {
      const broker = policy.brokerId == null
        ? undefined
        : brokerMap.get(policy.brokerId);
      return sum +
        num(policy.annualPremium) * normalizePercent(broker?.commissionRate);
    }, 0);
}

export function dueDatesByPolicy(
  entries: RevenueLedgerEntry[],
): Map<number, string> {
  const dueDates = new Map<number, string>();
  for (const entry of entries) {
    if (entry.policyId == null || !entry.dueDate) continue;
    const prior = dueDates.get(entry.policyId);
    if (!prior || entry.dueDate < prior) {
      dueDates.set(entry.policyId, entry.dueDate);
    }
  }
  return dueDates;
}

export function latePaymentPolicies(
  policies: RevenuePolicy[],
  entries: RevenueLedgerEntry[],
  asOfDate: string,
) {
  const dueDates = dueDatesByPolicy(entries);
  return policies
    .filter((policy) => {
      const dueDate = dueDates.get(policy.id);
      return (
        num(policy.pastDueBalance) > 0 ||
        (num(policy.balance) > 0 && dueDate != null && dueDate < asOfDate)
      );
    })
    .sort((a, b) => num(b.pastDueBalance) - num(a.pastDueBalance))
    .map((policy) => ({
      id: policy.id,
      policyNumber: policy.policyNumber,
      clientName: policy.clientName,
      amountDue: num(policy.balance),
      pastDueBalance: num(policy.pastDueBalance),
      dueDate: dueDates.get(policy.id) ?? null,
    }));
}