import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express from "express";
import request from "supertest";
import { and, eq, inArray } from "drizzle-orm";
import {
  db,
  policiesTable,
  revenueTransactionsTable,
  settingsTable,
} from "@workspace/db";
import revenueImportsRouter from "../src/routes/revenue-imports";

const MARK = "ZZTEST_REVENUE_PREVIEW";
const POLICY_EXISTING = `${MARK}_POLICY_EXISTING`;
const POLICY_NEW = `${MARK}_POLICY_NEW`;
const POLICY_ROLLBACK = `${MARK}_POLICY_ROLLBACK`;
const TRANSACTION_EXISTING = `${MARK}_TRANSACTION_EXISTING`;
const TRANSACTION_NEW = `${MARK}_TRANSACTION_NEW`;
const TRANSACTION_ROLLBACK = `${MARK}_TRANSACTION_ROLLBACK`;

const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  req.identity = {
    role: "management",
    demoMode: false,
    userId: "revenue-import-test",
    email: "revenue-import-test@affinityrisk.com",
    agentName: null,
    clients: [],
  };
  (req as unknown as { log: { warn(): void } }).log = { warn() {} };
  next();
});
app.use("/api", revenueImportsRouter);

let source: string;
let existingPolicyId: number;
let originalSettings: (typeof settingsTable.$inferSelect) | undefined;

const policyRecord = (
  csvRow: number,
  sourceRecordId: string,
  annualPremium: number,
) => ({
  csvRow,
  recordKind: "policy",
  sourceRecordId,
  policyNumber: `${MARK}-${csvRow}`,
  clientName: `${MARK} Client ${csvRow}`,
  policyType: "commercial_auto",
  channel: "retail",
  clientType: "traditional_commercial",
  policyStatus: "active",
  effectiveDate: "2026-01-01",
  expirationDate: "2027-01-01",
  annualPremium,
});

const transactionRecord = (
  csvRow: number,
  sourceRecordId: string,
  policySourceRecordId: string,
  amount: number,
) => ({
  csvRow,
  recordKind: "premium_payment",
  sourceRecordId,
  policySourceRecordId,
  amount,
  transactionDate: "2026-02-01",
  status: "received",
});

const mixedRecords = () => [
  policyRecord(2, POLICY_EXISTING, 1_200.55),
  policyRecord(3, POLICY_NEW, 300.1),
  transactionRecord(4, TRANSACTION_EXISTING, POLICY_EXISTING, 200.25),
  transactionRecord(5, TRANSACTION_NEW, POLICY_NEW, 50.5),
];

beforeAll(async () => {
  originalSettings = (
    await db
      .select()
      .from(settingsTable)
      .where(eq(settingsTable.scope, "live"))
      .limit(1)
  )[0];
  source = originalSettings?.financialSource ?? `${MARK}_SOURCE`;

  const [policy] = await db
    .insert(policiesTable)
    .values({
      scope: "live",
      source,
      sourceRecordId: POLICY_EXISTING,
      policyNumber: `${MARK}-ORIGINAL`,
      clientName: `${MARK} Existing Client`,
      type: "commercial_auto",
      channel: "retail",
      clientType: "traditional_commercial",
      status: "active",
      annualPremium: 999,
    })
    .returning();
  existingPolicyId = policy.id;

  await db.insert(revenueTransactionsTable).values({
    scope: "live",
    source,
    sourceRecordId: TRANSACTION_EXISTING,
    policyId: existingPolicyId,
    businessSide: "retail",
    type: "premium_payment",
    amount: 99,
    transactionDate: "2026-01-15",
    status: "received",
  });
});

afterAll(async () => {
  await db
    .delete(revenueTransactionsTable)
    .where(
      inArray(revenueTransactionsTable.sourceRecordId, [
        TRANSACTION_EXISTING,
        TRANSACTION_NEW,
        TRANSACTION_ROLLBACK,
      ]),
    );
  await db
    .delete(policiesTable)
    .where(
      inArray(policiesTable.sourceRecordId, [
        POLICY_EXISTING,
        POLICY_NEW,
        POLICY_ROLLBACK,
      ]),
    );

  if (originalSettings) {
    await db
      .update(settingsTable)
      .set({
        redDays: originalSettings.redDays,
        yellowDays: originalSettings.yellowDays,
        financialSource: originalSettings.financialSource,
      })
      .where(eq(settingsTable.id, originalSettings.id));
  } else {
    await db.delete(settingsTable).where(eq(settingsTable.scope, "live"));
  }
});

describe("financial import preview and apply", () => {
  it("summarizes a mixed import without changing policies, transactions, or source settings", async () => {
    const policiesBefore = await db
      .select()
      .from(policiesTable)
      .where(eq(policiesTable.scope, "live"));
    const transactionsBefore = await db
      .select()
      .from(revenueTransactionsTable)
      .where(eq(revenueTransactionsTable.scope, "live"));
    const settingsBefore = await db
      .select()
      .from(settingsTable)
      .where(eq(settingsTable.scope, "live"));

    const response = await request(app)
      .post("/api/revenue-imports/preview")
      .send({ source, records: mixedRecords() });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      source,
      policiesCreated: 1,
      policiesUpdated: 1,
      transactionsCreated: 1,
      transactionsUpdated: 1,
      totalAnnualPremium: 1500.65,
      totalTransactionAmount: 250.75,
      issues: [],
      canApply: true,
    });
    expect(
      await db.select().from(policiesTable).where(eq(policiesTable.scope, "live")),
    ).toEqual(policiesBefore);
    expect(
      await db
        .select()
        .from(revenueTransactionsTable)
        .where(eq(revenueTransactionsTable.scope, "live")),
    ).toEqual(transactionsBefore);
    expect(
      await db.select().from(settingsTable).where(eq(settingsTable.scope, "live")),
    ).toEqual(settingsBefore);
  });

  it("reports invalid values with their CSV row and field", async () => {
    const response = await request(app)
      .post("/api/revenue-imports/preview")
      .send({
        source,
        records: [
          {
            ...policyRecord(8, `${MARK}_INVALID_POLICY`, 10),
            effectiveDate: "2026-02-30",
          },
          policyRecord(9, `${MARK}_DUPLICATE_POLICY`, 10),
          policyRecord(10, `${MARK}_DUPLICATE_POLICY`, 10),
          {
            ...transactionRecord(
              11,
              `${MARK}_INVALID_TRANSACTION`,
              POLICY_EXISTING,
              -5,
            ),
            transactionDate: "2026-02-30",
            status: "paid",
          },
          transactionRecord(
            12,
            `${MARK}_UNKNOWN_POLICY`,
            `${MARK}_MISSING_POLICY`,
            10,
          ),
          {
            ...transactionRecord(
              13,
              `${MARK}_INVALID_BROKER`,
              POLICY_EXISTING,
              10,
            ),
            recordKind: "broker_commission_paid",
            brokerCompanyName: `${MARK} Missing Broker`,
            status: "paid",
          },
          transactionRecord(
            14,
            `${MARK}_DUPLICATE_TRANSACTION`,
            POLICY_EXISTING,
            10,
          ),
          transactionRecord(
            15,
            `${MARK}_DUPLICATE_TRANSACTION`,
            POLICY_EXISTING,
            10,
          ),
        ],
      });

    expect(response.status).toBe(200);
    expect(response.body.canApply).toBe(false);
    expect(response.body.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ csvRow: 8, field: "effectiveDate" }),
        expect.objectContaining({ csvRow: 10, field: "sourceRecordId" }),
        expect.objectContaining({ csvRow: 11, field: "amount" }),
        expect.objectContaining({ csvRow: 11, field: "transactionDate" }),
        expect.objectContaining({ csvRow: 11, field: "status" }),
        expect.objectContaining({ csvRow: 12, field: "policySourceRecordId" }),
        expect.objectContaining({ csvRow: 13, field: "brokerCompanyName" }),
        expect.objectContaining({ csvRow: 15, field: "sourceRecordId" }),
      ]),
    );
  });

  it("applies a clean preview payload and commits all policy and ledger changes together", async () => {
    const response = await request(app)
      .post("/api/revenue-imports")
      .send({ source, records: mixedRecords() });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      source,
      policiesCreated: 1,
      policiesUpdated: 1,
      transactionsCreated: 1,
      transactionsUpdated: 1,
    });

    const importedPolicies = await db
      .select()
      .from(policiesTable)
      .where(
        and(
          eq(policiesTable.scope, "live"),
          inArray(policiesTable.sourceRecordId, [POLICY_EXISTING, POLICY_NEW]),
        ),
      );
    const importedTransactions = await db
      .select()
      .from(revenueTransactionsTable)
      .where(
        and(
          eq(revenueTransactionsTable.scope, "live"),
          inArray(revenueTransactionsTable.sourceRecordId, [
            TRANSACTION_EXISTING,
            TRANSACTION_NEW,
          ]),
        ),
      );
    expect(importedPolicies).toHaveLength(2);
    expect(
      importedPolicies
        .map((row) => row.annualPremium)
        .sort((left, right) => (left ?? 0) - (right ?? 0)),
    ).toEqual([300.1, 1200.55]);
    expect(importedTransactions).toHaveLength(2);
    expect(
      importedTransactions
        .map((row) => row.amount)
        .sort((left, right) => left - right),
    ).toEqual([50.5, 200.25]);
    expect(importedPolicies.every((row) => row.importedAt != null)).toBe(true);
    expect(importedTransactions.every((row) => row.importedAt != null)).toBe(true);
  });

  it("rolls back earlier policy writes when a later ledger row is rejected", async () => {
    const response = await request(app)
      .post("/api/revenue-imports")
      .send({
        source,
        records: [
          policyRecord(20, POLICY_ROLLBACK, 123),
          transactionRecord(
            21,
            TRANSACTION_ROLLBACK,
            `${MARK}_UNKNOWN_FOR_ROLLBACK`,
            25,
          ),
        ],
      });

    expect(response.status).toBe(400);
    expect(
      await db
        .select()
        .from(policiesTable)
        .where(eq(policiesTable.sourceRecordId, POLICY_ROLLBACK)),
    ).toEqual([]);
    expect(
      await db
        .select()
        .from(revenueTransactionsTable)
        .where(eq(revenueTransactionsTable.sourceRecordId, TRANSACTION_ROLLBACK)),
    ).toEqual([]);
  });
});