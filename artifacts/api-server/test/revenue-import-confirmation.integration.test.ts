import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Request } from "express";

process.env.SESSION_SECRET ??= "revenue-import-confirmation-test-secret";

const express = (await import("express")).default;
const revenueImportsRouter = (await import("../src/routes/revenue-imports")).default;
const { brokersTable, db, settingsTable } = await import("@workspace/db");
const request = (await import("supertest")).default;
const { eq } = await import("drizzle-orm");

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
  (req as Request & { log: unknown }).log = {
    info() {},
    warn() {},
    error() {},
    debug() {},
  };
  next();
});
app.use("/api", revenueImportsRouter);

let source: string;
const createdBrokerIds: number[] = [];

const records = [
  {
    csvRow: 2,
    recordKind: "policy" as const,
    sourceRecordId: "CONFIRMATION-TEST-POLICY",
    policyNumber: "CONFIRMATION-TEST-POLICY",
    clientName: "Confirmation Test Client",
    policyType: "commercial_auto",
    channel: "retail" as const,
    clientType: "traditional_commercial" as const,
  },
];

const preview = async (bodyRecords = records) =>
  request(app)
    .post("/api/revenue-imports/preview")
    .send({ source, records: bodyRecords })
    .expect(200);

beforeAll(async () => {
  const [settings] = await db
    .select({ financialSource: settingsTable.financialSource })
    .from(settingsTable)
    .where(eq(settingsTable.scope, "live"))
    .limit(1);
  source = settings?.financialSource ?? "Confirmation integration test source";
});

afterEach(async () => {
  vi.useRealTimers();
  for (const id of createdBrokerIds.splice(0)) {
    await db.delete(brokersTable).where(eq(brokersTable.id, id));
  }
});

describe.sequential("revenue import preview confirmations", () => {
  it("rejects a token issued for a preview with validation issues", async () => {
    const duplicateRecords = [records[0], { ...records[0], csvRow: 3 }];
    const response = await preview(duplicateRecords);

    expect(response.body.canApply).toBe(false);
    await request(app)
      .post("/api/revenue-imports")
      .send({
        source,
        records: duplicateRecords,
        confirmationToken: response.body.confirmationToken,
      })
      .expect(409);
  });

  it("rejects applying an altered payload", async () => {
    const response = await preview();

    await request(app)
      .post("/api/revenue-imports")
      .send({
        source,
        records: [{ ...records[0], clientName: "Altered after approval" }],
        confirmationToken: response.body.confirmationToken,
      })
      .expect(409);
  });

  it("rejects an expired confirmation", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-15T12:00:00Z"));
    const response = await preview();
    vi.setSystemTime(new Date("2026-09-15T12:11:00Z"));

    await request(app)
      .post("/api/revenue-imports")
      .send({
        source,
        records,
        confirmationToken: response.body.confirmationToken,
      })
      .expect(409);
  });

  it("rejects apply when financial state changes after preview", async () => {
    const response = await preview();
    const [broker] = await db
      .insert(brokersTable)
      .values({
        scope: "live",
        normalizedNameKey: `confirmation-test-broker-${Date.now()}`,
        companyName: `Confirmation test broker ${Date.now()}`,
        contactName: "Test",
        email: "confirmation-test@example.com",
      })
      .returning({ id: brokersTable.id });
    createdBrokerIds.push(broker.id);

    const applied = await request(app)
      .post("/api/revenue-imports")
      .send({
        source,
        records,
        confirmationToken: response.body.confirmationToken,
      })
      .expect(409);

    expect(applied.body.error).toMatch(/preview.*again/i);
  });
});