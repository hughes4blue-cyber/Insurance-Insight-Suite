import { describe, expect, it } from "vitest";
import type {
  RevenueBroker,
  RevenueLedgerEntry,
  RevenuePolicy,
} from "./revenue-accounting";
import {
  actualAgencyRevenue,
  earnedFraction,
  expectedBrokerCommission,
  isActiveForRevenue,
  latePaymentPolicies,
  metricsForPolicies,
  paidBrokerCommission,
  sideForPolicy,
} from "./revenue-accounting";

const policy = (
  overrides: Partial<RevenuePolicy> = {},
): RevenuePolicy => ({
  id: 1,
  scope: "test",
  policyNumber: "TEST-1",
  type: "commercial_auto",
  clientName: "Test Client",
  leadId: null,
  brokerId: null,
  channel: "retail",
  clientType: "traditional_commercial",
  classCode: null,
  status: "active",
  effectiveDate: "2026-01-01",
  expirationDate: "2027-01-01",
  carrier: null,
  agent: null,
  annualPremium: 12_000,
  taxes: null,
  fees: null,
  surcharges: null,
  paymentPlan: null,
  agencyCommissionAmount: 1_200,
  agencyCommissionPercent: null,
  premiumCollected: 0,
  balance: 0,
  pastDueBalance: 0,
  limits: null,
  deductibles: null,
  endorsements: null,
  additionalInsureds: null,
  underwriter: null,
  underwriterEmail: null,
  carrierContact: null,
  agencyCode: null,
  renewalStatus: null,
  renewalPremium: null,
  expiringPremium: null,
  renewalIncreasePercent: null,
  renewalNotes: null,
  atRisk: false,
  notes: null,
  source: null,
  sourceRecordId: null,
  importedAt: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  ...overrides,
});

const ledger = (
  overrides: Partial<RevenueLedgerEntry>,
): RevenueLedgerEntry => ({
  id: 1,
  scope: "test",
  policyId: 1,
  brokerId: null,
  businessSide: "retail",
  type: "agency_revenue_received",
  amount: 100,
  transactionDate: "2026-01-01",
  dueDate: null,
  status: "scheduled",
  notes: null,
  source: null,
  sourceRecordId: null,
  importedAt: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
  ...overrides,
});

const broker = (
  overrides: Partial<RevenueBroker> = {},
): RevenueBroker => ({
  id: 10,
  scope: "test",
  normalizedNameKey: "test-broker",
  companyName: "Test Broker",
  owner: null,
  email: null,
  phone: null,
  address: null,
  city: null,
  state: null,
  postalCode: null,
  website: null,
  domain: null,
  onboardingStatus: "active",
  commissionRate: 10,
  tier: null,
  achReceived: null,
  signedContract: null,
  w9Received: null,
  associatedContacts: [],
  associatedDeals: [],
  associatedContactCount: null,
  associatedDealCount: null,
  openDealCount: null,
  openDealValue: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
  ...overrides,
});

describe("revenue recognition", () => {
  it("prorates earned and unearned revenue over the policy term", () => {
    const asOf = new Date("2026-07-02T12:00:00Z");
    const row = policy();
    const metrics = metricsForPolicies([row], asOf);

    expect(earnedFraction(row, asOf)).toBeCloseTo(0.5, 5);
    expect(metrics.earnedRevenue).toBeCloseTo(600, 5);
    expect(metrics.unearnedRevenue).toBeCloseTo(600, 5);
  });

  it("keeps revenue unearned when the effective date is missing", () => {
    const metrics = metricsForPolicies(
      [policy({ effectiveDate: null, expirationDate: null })],
      new Date("2026-07-02T00:00:00Z"),
    );
    expect(metrics.expectedRevenue).toBe(1_200);
    expect(metrics.earnedRevenue).toBe(0);
    expect(metrics.unearnedRevenue).toBe(1_200);
  });

  it("identifies inactive policies so management totals can exclude them", () => {
    expect(isActiveForRevenue(policy({ status: "active" }))).toBe(true);
    for (const status of ["cancelled", "expired", "non_renewal"]) {
      expect(isActiveForRevenue(policy({ status }))).toBe(false);
    }
  });
});

describe("business side and broker linking", () => {
  it("classifies broker-channel policies as wholesale and all others as retail", () => {
    expect(sideForPolicy(policy({ channel: "broker" }))).toBe("wholesale");
    expect(sideForPolicy(policy({ channel: "retail" }))).toBe("retail");
    expect(sideForPolicy(policy({ channel: "direct" }))).toBe("retail");
  });

  it("calculates broker commission only for linked wholesale policies", () => {
    const rows = [
      policy({ id: 1, channel: "broker", brokerId: 10, annualPremium: 10_000 }),
      policy({ id: 2, channel: "retail", brokerId: 10, annualPremium: 20_000 }),
      policy({ id: 3, channel: "broker", brokerId: null, annualPremium: 30_000 }),
    ];
    expect(expectedBrokerCommission(rows, [broker()])).toBe(1_000);
  });
});

describe("ledger status effects", () => {
  const entries = [
    ledger({ id: 1, type: "agency_revenue_received", status: "scheduled", amount: 100 }),
    ledger({ id: 2, type: "agency_revenue_received", status: "received", amount: 200 }),
    ledger({ id: 3, type: "agency_revenue_received", status: "overdue", amount: 300 }),
    ledger({ id: 4, type: "broker_commission_paid", status: "scheduled", amount: 400 }),
    ledger({ id: 5, type: "broker_commission_paid", status: "paid", amount: 500 }),
    ledger({ id: 6, type: "broker_commission_paid", status: "overdue", amount: 600 }),
  ];

  it("counts only received agency revenue", () => {
    expect(actualAgencyRevenue(entries)).toBe(200);
  });

  it("counts only paid broker commission", () => {
    expect(paidBrokerCommission(entries)).toBe(500);
  });
});

describe("late-payment balances", () => {
  it("reports past-due balances and balances with an overdue due date", () => {
    const rows = [
      policy({ id: 1, policyNumber: "PAST-DUE", balance: 700, pastDueBalance: 250 }),
      policy({ id: 2, policyNumber: "OVERDUE-DATE", balance: 400 }),
      policy({ id: 3, policyNumber: "FUTURE", balance: 300 }),
    ];
    const entries = [
      ledger({ id: 1, policyId: 2, dueDate: "2026-01-02", status: "overdue" }),
      ledger({ id: 2, policyId: 3, dueDate: "2026-12-01", status: "scheduled" }),
    ];

    expect(latePaymentPolicies(rows, entries, "2026-09-15")).toEqual([
      expect.objectContaining({
        id: 1,
        amountDue: 700,
        pastDueBalance: 250,
      }),
      expect.objectContaining({
        id: 2,
        amountDue: 400,
        dueDate: "2026-01-02",
      }),
    ]);
  });
});