import { Router, type IRouter } from "express";
import { and, asc, desc, eq } from "drizzle-orm";
import { db, brokersTable, policiesTable, revenueTransactionsTable } from "@workspace/db";
import {
  CreateRevenueTransactionBody,
  CreateRevenueTransactionResponse,
  GetRevenueDashboardQueryParams,
  GetRevenueDashboardResponse,
  ListBrokersResponse,
  ListRevenueTransactionsQueryParams,
  ListRevenueTransactionsResponse,
} from "@workspace/api-zod";
import { dataScope, requireManagement } from "../lib/access";
import {
  actualAgencyRevenue,
  appliesToSide,
  expectedAgencyRevenue,
  expectedBrokerCommission,
  isActiveForRevenue,
  latePaymentPolicies,
  metricsForPolicies,
  normalizePercent,
  num,
  paidBrokerCommission,
  policyDates,
  sideForPolicy,
} from "../lib/revenue-accounting";
import revenueImportsRouter from "./revenue-imports";

const router: IRouter = Router();
type PolicyRow = typeof policiesTable.$inferSelect;
type LedgerRow = typeof revenueTransactionsTable.$inferSelect;
type BrokerRow = typeof brokersTable.$inferSelect;

const round = (value: number): number =>
  Math.round((value + Number.EPSILON) * 100) / 100;
const today = (): string => new Date().toISOString().slice(0, 10);
const asUtcDate = (value: string): Date => new Date(`${value}T00:00:00Z`);
const parseCalendarDate = (value: string): Date | null => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = asUtcDate(value);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
    ? parsed
    : null;
};
const formatMonth = (date: Date): string => date.toISOString().slice(0, 7);

function serializeLedger(row: LedgerRow) {
  return {
    id: row.id,
    policyId: row.policyId,
    brokerId: row.brokerId,
    businessSide: row.businessSide,
    type: row.type,
    amount: row.amount,
    transactionDate: row.transactionDate,
    dueDate: row.dueDate,
    status: row.status,
    notes: row.notes,
    source: row.source,
    sourceRecordId: row.sourceRecordId,
    importedAt: row.importedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

router.get("/brokers", requireManagement, async (req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(brokersTable)
    .where(eq(brokersTable.scope, dataScope(req.identity)))
    .orderBy(asc(brokersTable.companyName));
  res.json(ListBrokersResponse.parse(rows));
});

router.get("/revenue-transactions", requireManagement, async (req, res): Promise<void> => {
  const parsed = ListRevenueTransactionsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const side = parsed.data.side ?? "all";
  const rows = await db
    .select()
    .from(revenueTransactionsTable)
    .where(eq(revenueTransactionsTable.scope, dataScope(req.identity)))
    .orderBy(desc(revenueTransactionsTable.transactionDate), desc(revenueTransactionsTable.createdAt));
  const filtered = rows.filter((row) =>
    appliesToSide(side, row.businessSide as "wholesale" | "retail"),
  );
  res.json(ListRevenueTransactionsResponse.parse(filtered.map(serializeLedger)));
});

router.post("/revenue-transactions", requireManagement, async (req, res): Promise<void> => {
  const parsed = CreateRevenueTransactionBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const body = parsed.data;
  const scope = dataScope(req.identity);
  const transactionDate = parseCalendarDate(body.transactionDate);
  const dueDate = body.dueDate == null ? null : parseCalendarDate(body.dueDate);
  if (
    !Number.isFinite(body.amount) ||
    body.amount <= 0 ||
    !transactionDate ||
    (body.dueDate != null && !dueDate)
  ) {
    res.status(400).json({
      error: "Amount must be finite and greater than zero; dates must be valid ISO calendar dates",
    });
    return;
  }
  if (dueDate && dueDate < transactionDate) {
    res.status(400).json({ error: "dueDate must be on or after transactionDate" });
    return;
  }
  if (body.businessSide === "retail" && body.brokerId != null) {
    res.status(400).json({ error: "Retail transactions cannot reference a broker" });
    return;
  }
  if (
    body.type === "broker_commission_paid" &&
    (body.businessSide !== "wholesale" ||
      body.brokerId == null ||
      !["scheduled", "paid", "overdue"].includes(body.status))
  ) {
    res.status(400).json({
      error:
        "broker_commission_paid requires wholesale, brokerId, and scheduled, paid, or overdue status",
    });
    return;
  }
  if (
    (body.type === "agency_revenue_received" || body.type === "premium_payment") &&
    !["scheduled", "received", "overdue"].includes(body.status)
  ) {
    res.status(400).json({
      error: `${body.type} requires scheduled, received, or overdue status`,
    });
    return;
  }

  let policy: PolicyRow | undefined;
  if (body.policyId != null) {
    policy = (
      await db
        .select()
        .from(policiesTable)
        .where(and(eq(policiesTable.id, body.policyId), eq(policiesTable.scope, scope)))
    )[0];
    if (!policy) {
      res.status(400).json({ error: "Policy not found in the current scope" });
      return;
    }
    if (sideForPolicy(policy) !== body.businessSide) {
      res.status(400).json({ error: "Business side does not match the policy channel" });
      return;
    }
    if (body.brokerId != null && policy.brokerId !== body.brokerId) {
      res.status(400).json({ error: "Broker does not match the policy broker" });
      return;
    }
  }
  if (body.brokerId != null) {
    const broker = (
      await db
        .select({ id: brokersTable.id })
        .from(brokersTable)
        .where(and(eq(brokersTable.id, body.brokerId), eq(brokersTable.scope, scope)))
    )[0];
    if (!broker) {
      res.status(400).json({ error: "Broker not found in the current scope" });
      return;
    }
    if (body.businessSide !== "wholesale") {
      res.status(400).json({ error: "A broker can only be linked to wholesale transactions" });
      return;
    }
  }

  const [created] = await db
    .insert(revenueTransactionsTable)
    .values({
      scope,
      policyId: body.policyId ?? null,
      brokerId: body.brokerId ?? null,
      businessSide: body.businessSide,
      type: body.type,
      amount: body.amount,
      transactionDate: body.transactionDate,
      dueDate: body.dueDate ?? null,
      status: body.status,
      notes: body.notes ?? null,
    })
    .returning();
  res.status(201).json(CreateRevenueTransactionResponse.parse(serializeLedger(created)));
});

router.get("/dashboard/revenue", requireManagement, async (req, res): Promise<void> => {
  const parsed = GetRevenueDashboardQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const side = parsed.data.side ?? "all";
  const scope = dataScope(req.identity);
  const [allPolicies, ledger, brokers] = await Promise.all([
    db.select().from(policiesTable).where(eq(policiesTable.scope, scope)),
    db
      .select()
      .from(revenueTransactionsTable)
      .where(eq(revenueTransactionsTable.scope, scope))
      .orderBy(desc(revenueTransactionsTable.transactionDate), desc(revenueTransactionsTable.createdAt)),
    db.select().from(brokersTable).where(eq(brokersTable.scope, scope)),
  ]);
  const policyBase = allPolicies.filter(isActiveForRevenue);
  const policies = policyBase.filter((policy) => appliesToSide(side, sideForPolicy(policy)));
  const selectedPolicyIds = new Set(policies.map((policy) => policy.id));
  const selectedLedger = ledger.filter(
    (entry) =>
      appliesToSide(side, entry.businessSide as "wholesale" | "retail") &&
      (entry.policyId == null || selectedPolicyIds.has(entry.policyId)),
  );
  const asOf = asUtcDate(today());
  const metrics = metricsForPolicies(policies, asOf);
  const collectedPremium = selectedLedger
    .filter((entry) => entry.type === "premium_payment" && entry.status === "received")
    .reduce((sum, entry) => sum + num(entry.amount), 0);
  const actualRevenue = actualAgencyRevenue(selectedLedger);
  const wholesalePolicies = policies.filter((policy) => sideForPolicy(policy) === "wholesale");
  const brokerCommissionExpected = expectedBrokerCommission(wholesalePolicies, brokers);
  const brokerCommissionPaid = paidBrokerCommission(selectedLedger);

  const series = Array.from({ length: 12 }, (_, index) => {
    const month = new Date(asOf);
    month.setUTCDate(1);
    month.setUTCMonth(month.getUTCMonth() - (11 - index));
    const next = new Date(month);
    next.setUTCMonth(next.getUTCMonth() + 1);
    const amountForMonth = (policy: PolicyRow): number => {
      const dates = policyDates(policy);
      if (!dates || dates.effective >= next || dates.expiration <= month) return 0;
      const start = Math.max(dates.effective.getTime(), month.getTime());
      const end = Math.min(dates.expiration.getTime(), next.getTime());
      return (
        expectedAgencyRevenue(policy) *
        (Math.max(0, end - start) /
          (dates.expiration.getTime() - dates.effective.getTime()))
      );
    };
    const amount = policies.reduce((sum, policy) => sum + amountForMonth(policy), 0);
    return {
      month: formatMonth(month),
      earnedRevenue: round(amount),
      expectedRevenue: round(amount),
    };
  });

  const comparison = (["wholesale", "retail"] as const).map((businessSide) => {
    const sidePolicies = policyBase.filter((policy) => sideForPolicy(policy) === businessSide);
    const itemMetrics = metricsForPolicies(sidePolicies, asOf);
    const itemIds = new Set(sidePolicies.map((policy) => policy.id));
    const itemLedger = ledger.filter(
      (entry) =>
        entry.businessSide === businessSide &&
        entry.policyId != null &&
        itemIds.has(entry.policyId),
    );
    return {
      side: businessSide,
      totalPremium: round(itemMetrics.totalPremium),
      expectedRevenue: round(itemMetrics.expectedRevenue),
      earnedRevenue: round(itemMetrics.earnedRevenue),
      actualRevenue: round(actualAgencyRevenue(itemLedger)),
      collectedPremium: round(
        itemLedger
          .filter((entry) => entry.type === "premium_payment" && entry.status === "received")
          .reduce((sum, entry) => sum + num(entry.amount), 0),
      ),
      outstandingPremium: round(itemMetrics.outstandingPremium),
    };
  });

  const brokerRows =
    side === "retail"
      ? []
      : brokers
          .map((broker: BrokerRow) => {
            const linked = wholesalePolicies.filter((policy) => policy.brokerId === broker.id);
            const expectedCommission = linked.reduce(
              (sum, policy) =>
                sum + num(policy.annualPremium) * normalizePercent(broker.commissionRate),
              0,
            );
            const paidCommission = selectedLedger
              .filter(
                (entry) =>
                  entry.brokerId === broker.id &&
                  entry.type === "broker_commission_paid" &&
                  entry.status === "paid",
              )
              .reduce((sum, entry) => sum + num(entry.amount), 0);
            return {
              brokerId: broker.id,
              brokerName: broker.companyName,
              onboardingStatus: broker.onboardingStatus,
              openDealCount: broker.openDealCount,
              openDealValue: broker.openDealValue,
              policyCount: linked.length,
              totalPremium: round(
                linked.reduce((sum, policy) => sum + num(policy.annualPremium), 0),
              ),
              expectedCommission: round(expectedCommission),
              paidCommission: round(paidCommission),
              outstandingCommission: round(Math.max(0, expectedCommission - paidCommission)),
            };
          })
          .sort(
            (a, b) =>
              b.totalPremium - a.totalPremium ||
              (b.openDealValue ?? 0) - (a.openDealValue ?? 0),
          )
          .slice(0, 10);

  res.json(
    GetRevenueDashboardResponse.parse({
      side,
      totalPremium: round(metrics.totalPremium),
      expectedRevenue: round(metrics.expectedRevenue),
      earnedRevenue: round(metrics.earnedRevenue),
      unearnedRevenue: round(metrics.unearnedRevenue),
      actualRevenue: round(actualRevenue),
      collectedPremium: round(collectedPremium),
      outstandingPremium: round(metrics.outstandingPremium),
      pastDuePremium: round(metrics.pastDuePremium),
      brokerCommissionExpected: round(brokerCommissionExpected),
      brokerCommissionPaid: round(brokerCommissionPaid),
      brokerCommissionOutstanding: round(
        Math.max(0, brokerCommissionExpected - brokerCommissionPaid),
      ),
      earnedRevenueSeries: series,
      businessSideComparison: comparison,
      recentLedgerEntries: selectedLedger.slice(0, 10).map(serializeLedger),
      latePaymentPolicies: latePaymentPolicies(policies, selectedLedger, today()).slice(0, 25),
      topWholesaleBrokers: brokerRows,
    }),
  );
});

router.use(revenueImportsRouter);

export default router;