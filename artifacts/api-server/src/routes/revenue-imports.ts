import { Router, type IRouter } from "express";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { and, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import {
  brokersTable,
  db,
  policiesTable,
  revenueTransactionsTable,
  settingsTable,
} from "@workspace/db";
import {
  GetRevenueSourceResponse,
  ImportRevenueDataBody,
  ImportRevenueDataResponse,
  PreviewRevenueImportBody,
  PreviewRevenueImportResponse,
  UpdateRevenueSourceBody,
  UpdateRevenueSourceResponse,
} from "@workspace/api-zod";
import { dataScope, requireManagement } from "../lib/access";
import { sideForPolicy } from "../lib/revenue-accounting";

const router: IRouter = Router();
type BrokerRow = typeof brokersTable.$inferSelect;
type PreviewConfirmation = {
  scope: string;
  payloadHash: string;
  stateHash: string;
  expiresAt: number;
  canApply: boolean;
};

const PREVIEW_CONFIRMATION_TTL_MS = 10 * 60 * 1000;
const PREVIEW_AGAIN_ERROR =
  "This import preview expired or the financial data changed. Preview the file again before applying it.";

const digest = (value: unknown): string =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

const confirmationKey = (): Buffer => {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("SESSION_SECRET is required for revenue import confirmations");
  return createHash("sha256").update(secret).digest();
};

const issueConfirmation = (confirmation: PreviewConfirmation): string => {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", confirmationKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(confirmation), "utf8"),
    cipher.final(),
  ]);
  return [iv, cipher.getAuthTag(), encrypted]
    .map((part) => part.toString("base64url"))
    .join(".");
};

const readConfirmation = (token: string): PreviewConfirmation | null => {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [iv, authTag, encrypted] = parts.map((part) => Buffer.from(part, "base64url"));
    const decipher = createDecipheriv("aes-256-gcm", confirmationKey(), iv);
    decipher.setAuthTag(authTag);
    const value = JSON.parse(
      Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8"),
    ) as PreviewConfirmation;
    if (
      typeof value.scope !== "string" ||
      typeof value.payloadHash !== "string" ||
      typeof value.stateHash !== "string" ||
      typeof value.expiresAt !== "number" ||
      typeof value.canApply !== "boolean"
    ) {
      return null;
    }
    return value;
  } catch {
    return null;
  }
};

type RevenueStateReader = Pick<typeof db, "select">;

const hashRevenueRows = (
  policies: Array<typeof policiesTable.$inferSelect>,
  transactions: Array<typeof revenueTransactionsTable.$inferSelect>,
  brokers: BrokerRow[],
  settings: Array<typeof settingsTable.$inferSelect>,
): string => {
  const byId = <T extends { id: string | number }>(rows: T[]) =>
    [...rows].sort((left, right) => String(left.id).localeCompare(String(right.id)));
  return digest({
    policies: byId(policies),
    transactions: byId(transactions),
    brokers: byId(brokers),
    settings: byId(settings),
  });
};

const revenueStateHash = async (reader: RevenueStateReader, scope: string): Promise<string> => {
  const [policies, transactions, brokers, settings] = await Promise.all([
    reader.select().from(policiesTable).where(eq(policiesTable.scope, scope)),
    reader
      .select()
      .from(revenueTransactionsTable)
      .where(eq(revenueTransactionsTable.scope, scope)),
    reader.select().from(brokersTable).where(eq(brokersTable.scope, scope)),
    reader.select().from(settingsTable).where(eq(settingsTable.scope, scope)),
  ]);
  return hashRevenueRows(policies, transactions, brokers, settings);
};

const importPayloadHash = (source: string, records: unknown): string =>
  digest({ source, records });

const parseCalendarDate = (value: string): Date | null => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
    ? parsed
    : null;
};

const round = (value: number): number =>
  Math.round((value + Number.EPSILON) * 100) / 100;

router.post("/revenue-imports/preview", requireManagement, async (req, res): Promise<void> => {
  const parsed = PreviewRevenueImportBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const scope = dataScope(req.identity);
  const settings = await getSettings(scope);
  const source = parsed.data.source.trim();
  if (!source) {
    res.status(400).json({ error: "Source is required" });
    return;
  }
  if (settings?.financialSource && settings.financialSource !== source) {
    res.status(400).json({
      error: "Import source must match the authoritative financial source confirmed for this scope",
    });
    return;
  }

  const [policies, transactions, brokers] = await Promise.all([
    db.select().from(policiesTable).where(eq(policiesTable.scope, scope)),
    db.select().from(revenueTransactionsTable).where(eq(revenueTransactionsTable.scope, scope)),
    db.select().from(brokersTable).where(eq(brokersTable.scope, scope)),
  ]);
  const stateHash = hashRevenueRows(policies, transactions, brokers, [settings]);
  const existingPolicyIds = new Set(
    policies
      .filter((policy) => policy.source === source && policy.sourceRecordId)
      .map((policy) => policy.sourceRecordId!),
  );
  const existingTransactionIds = new Set(
    transactions
      .filter((transaction) => transaction.source === source && transaction.sourceRecordId)
      .map((transaction) => transaction.sourceRecordId!),
  );
  const policyBySourceId = new Map(
    policies
      .filter((policy) => policy.source === source && policy.sourceRecordId)
      .map((policy) => [
        policy.sourceRecordId!,
        { channel: policy.channel, brokerId: policy.brokerId },
      ]),
  );
  const brokersByName = new Map<string, BrokerRow[]>();
  for (const broker of brokers) {
    const key = broker.companyName.trim().toLocaleLowerCase();
    brokersByName.set(key, [...(brokersByName.get(key) ?? []), broker]);
  }

  const issues: Array<{ csvRow: number; field: string; message: string }> = [];
  const issue = (csvRow: number | undefined, field: string, message: string) => {
    issues.push({ csvRow: csvRow ?? 0, field, message });
  };
  const seenPolicyIds = new Set<string>();
  const seenTransactionIds = new Set<string>();
  let policiesCreated = 0;
  let policiesUpdated = 0;
  let transactionsCreated = 0;
  let transactionsUpdated = 0;
  let totalAnnualPremium = 0;
  let totalTransactionAmount = 0;

  for (const record of parsed.data.records) {
    const row = record.csvRow;
    if (record.recordKind === "policy") {
      if (seenPolicyIds.has(record.sourceRecordId)) {
        issue(row, "sourceRecordId", "Duplicate policy sourceRecordId in this CSV");
      }
      seenPolicyIds.add(record.sourceRecordId);
      if (!record.policyNumber.trim()) issue(row, "policyNumber", "Policy number is required");
      if (!record.clientName.trim()) issue(row, "clientName", "Client name is required");
      if (!record.policyType.trim()) issue(row, "policyType", "Policy type is required");
      if (record.effectiveDate != null && !parseCalendarDate(record.effectiveDate)) {
        issue(row, "effectiveDate", "Use a valid date in YYYY-MM-DD format");
      }
      if (record.expirationDate != null && !parseCalendarDate(record.expirationDate)) {
        issue(row, "expirationDate", "Use a valid date in YYYY-MM-DD format");
      }
      if (record.annualPremium != null && !Number.isFinite(record.annualPremium)) {
        issue(row, "annualPremium", "Annual premium must be a number");
      }
      policyBySourceId.set(record.sourceRecordId, { channel: record.channel, brokerId: null });
      totalAnnualPremium += record.annualPremium ?? 0;
      if (existingPolicyIds.has(record.sourceRecordId)) policiesUpdated += 1;
      else policiesCreated += 1;
    }
  }

  for (const record of parsed.data.records) {
    if (record.recordKind === "policy") continue;
    const row = record.csvRow;
    if (seenTransactionIds.has(record.sourceRecordId)) {
      issue(row, "sourceRecordId", "Duplicate transaction sourceRecordId in this CSV");
    }
    seenTransactionIds.add(record.sourceRecordId);
    if (!Number.isFinite(record.amount) || record.amount <= 0) {
      issue(row, "amount", "Amount must be greater than zero");
    }
    const transactionDate = parseCalendarDate(record.transactionDate);
    const dueDate = record.dueDate ? parseCalendarDate(record.dueDate) : null;
    if (!transactionDate) issue(row, "transactionDate", "Use a valid date in YYYY-MM-DD format");
    if (record.dueDate && !dueDate) issue(row, "dueDate", "Use a valid date in YYYY-MM-DD format");
    if (transactionDate && dueDate && dueDate < transactionDate) {
      issue(row, "dueDate", "Due date cannot be before the transaction date");
    }
    const policy = policyBySourceId.get(record.policySourceRecordId);
    if (!policy) {
      issue(row, "policySourceRecordId", "Referenced policy was not found in this source or CSV");
    }
    if (record.recordKind === "broker_commission_paid" && policy) {
      const brokerMatches = record.brokerCompanyName
        ? brokersByName.get(record.brokerCompanyName.trim().toLocaleLowerCase()) ?? []
        : [];
      const broker = policy.brokerId
        ? brokers.find((item) => item.id === policy.brokerId)
        : brokerMatches.length === 1
          ? brokerMatches[0]
          : undefined;
      if (!broker || policy.channel !== "wholesale") {
        issue(
          row,
          "brokerCompanyName",
          "Broker commission requires a uniquely matched wholesale broker policy",
        );
      }
    }
    const status =
      record.status ?? (record.recordKind === "broker_commission_paid" ? "paid" : "received");
    const allowedStatuses =
      record.recordKind === "broker_commission_paid"
        ? ["scheduled", "paid", "overdue"]
        : ["scheduled", "received", "overdue"];
    if (!allowedStatuses.includes(status)) {
      issue(row, "status", `Status ${status} is invalid for ${record.recordKind}`);
    }
    totalTransactionAmount += Number.isFinite(record.amount) ? record.amount : 0;
    if (existingTransactionIds.has(record.sourceRecordId)) transactionsUpdated += 1;
    else transactionsCreated += 1;
  }

  res.json(
    PreviewRevenueImportResponse.parse({
      source,
      policiesCreated,
      policiesUpdated,
      transactionsCreated,
      transactionsUpdated,
      totalAnnualPremium: round(totalAnnualPremium),
      totalTransactionAmount: round(totalTransactionAmount),
      issues,
      canApply: issues.length === 0,
      confirmationToken: issueConfirmation({
        scope,
        payloadHash: importPayloadHash(source, parsed.data.records),
        stateHash,
        expiresAt: Date.now() + PREVIEW_CONFIRMATION_TTL_MS,
        canApply: issues.length === 0,
      }),
    }),
  );
});

async function getSettings(scope: string) {
  return (
    await db
      .select()
      .from(settingsTable)
      .where(eq(settingsTable.scope, scope))
      .limit(1)
  )[0];
}

async function getOrCreateSettings(scope: string) {
  await db
    .insert(settingsTable)
    .values({ scope })
    .onConflictDoNothing({ target: settingsTable.scope });
  return getSettings(scope);
}

router.get("/revenue-source", requireManagement, async (req, res): Promise<void> => {
  const scope = dataScope(req.identity);
  const settings = await getOrCreateSettings(scope);
  const [latestPolicy, latestTransaction] = await Promise.all([
    db
      .select({ importedAt: policiesTable.importedAt })
      .from(policiesTable)
      .where(and(eq(policiesTable.scope, scope), isNotNull(policiesTable.importedAt)))
      .orderBy(desc(policiesTable.importedAt))
      .limit(1),
    db
      .select({ importedAt: revenueTransactionsTable.importedAt })
      .from(revenueTransactionsTable)
      .where(
        and(
          eq(revenueTransactionsTable.scope, scope),
          isNotNull(revenueTransactionsTable.importedAt),
        ),
      )
      .orderBy(desc(revenueTransactionsTable.importedAt))
      .limit(1),
  ]);
  const latest = [latestPolicy[0]?.importedAt, latestTransaction[0]?.importedAt]
    .filter((value): value is Date => value != null)
    .sort((a, b) => b.getTime() - a.getTime())[0];
  res.json(
    GetRevenueSourceResponse.parse({
      source: settings.financialSource,
      lastImportedAt: latest?.toISOString() ?? null,
    }),
  );
});

router.put("/revenue-source", requireManagement, async (req, res): Promise<void> => {
  const parsed = UpdateRevenueSourceBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const source = parsed.data.source.trim();
  if (!source) {
    res.status(400).json({ error: "Source is required" });
    return;
  }
  const scope = dataScope(req.identity);
  const settings = await getOrCreateSettings(scope);
  const [claimed] = await db
    .update(settingsTable)
    .set({ financialSource: source })
    .where(
      and(
        eq(settingsTable.id, settings.id),
        eq(settingsTable.scope, scope),
        isNull(settingsTable.financialSource),
      ),
    )
    .returning();
  const effective =
    claimed ??
    (
      await db
        .select()
        .from(settingsTable)
        .where(and(eq(settingsTable.id, settings.id), eq(settingsTable.scope, scope)))
        .limit(1)
    )[0];
  if (effective.financialSource !== source) {
    res.status(400).json({
      error:
        "The authoritative source is already locked. Import with the existing source name to prevent duplicate financial records.",
    });
    return;
  }
  res.json(
    UpdateRevenueSourceResponse.parse({
      source: effective.financialSource,
      lastImportedAt: null,
    }),
  );
});

router.post("/revenue-imports", requireManagement, async (req, res): Promise<void> => {
  const parsed = ImportRevenueDataBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const scope = dataScope(req.identity);
  const settings = await getOrCreateSettings(scope);
  const source = parsed.data.source.trim();
  if (!source) {
    res.status(400).json({ error: "Source is required" });
    return;
  }
  if (settings.financialSource && settings.financialSource !== source) {
    res.status(400).json({
      error: "Import source must match the authoritative financial source confirmed for this scope",
    });
    return;
  }
  const confirmation = readConfirmation(parsed.data.confirmationToken);
  if (
    !confirmation ||
    !confirmation.canApply ||
    confirmation.scope !== scope ||
    confirmation.expiresAt <= Date.now() ||
    confirmation.payloadHash !== importPayloadHash(source, parsed.data.records)
  ) {
    res.status(409).json({ error: PREVIEW_AGAIN_ERROR });
    return;
  }
  const policyIds = new Set<string>();
  const transactionIds = new Set<string>();
  for (const record of parsed.data.records) {
    const ids = record.recordKind === "policy" ? policyIds : transactionIds;
    if (ids.has(record.sourceRecordId)) {
      res.status(400).json({
        error: `Duplicate ${record.recordKind === "policy" ? "policy" : "transaction"} sourceRecordId in this import`,
      });
      return;
    }
    ids.add(record.sourceRecordId);
  }

  const importedAt = new Date();
  try {
    const result = await db.transaction(
      async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`revenue-import:${scope}`}))`);
        if ((await revenueStateHash(tx, scope)) !== confirmation.stateHash) {
          throw new StaleRevenuePreviewError();
        }
        let policiesCreated = 0;
      let policiesUpdated = 0;
      let transactionsCreated = 0;
      let transactionsUpdated = 0;
      const [claimedSource] = await tx
        .update(settingsTable)
        .set({ financialSource: source })
        .where(
          and(
            eq(settingsTable.id, settings.id),
            eq(settingsTable.scope, scope),
            isNull(settingsTable.financialSource),
          ),
        )
        .returning({ financialSource: settingsTable.financialSource });
      const effectiveSource =
        claimedSource ??
        (
          await tx
            .select({ financialSource: settingsTable.financialSource })
            .from(settingsTable)
            .where(and(eq(settingsTable.id, settings.id), eq(settingsTable.scope, scope)))
            .limit(1)
        )[0];
      if (effectiveSource?.financialSource !== source) {
        throw new Error(
          "Import source must match the authoritative financial source confirmed for this scope",
        );
      }

      const policyRecords = parsed.data.records.filter(
        (record) => record.recordKind === "policy",
      );
      for (const record of policyRecords) {
        if (
          !record.policyNumber.trim() ||
          !record.clientName.trim() ||
          !record.policyType.trim()
        ) {
          throw new Error(
            `Policy ${record.sourceRecordId} is missing required policy fields`,
          );
        }
        for (const dateValue of [record.effectiveDate, record.expirationDate]) {
          if (dateValue != null && !parseCalendarDate(dateValue)) {
            throw new Error(`Policy ${record.sourceRecordId} has an invalid date`);
          }
        }
        const existing = (
          await tx
            .select({ id: policiesTable.id })
            .from(policiesTable)
            .where(
              and(
                eq(policiesTable.scope, scope),
                eq(policiesTable.source, source),
                eq(policiesTable.sourceRecordId, record.sourceRecordId),
              ),
            )
            .limit(1)
        )[0];
        const values = {
          scope,
          source,
          sourceRecordId: record.sourceRecordId,
          importedAt,
          policyNumber: record.policyNumber.trim(),
          clientName: record.clientName.trim(),
          type: record.policyType.trim(),
          channel: record.channel,
          clientType: record.clientType,
          status: record.policyStatus ?? "active",
          effectiveDate: record.effectiveDate ?? null,
          expirationDate: record.expirationDate ?? null,
          carrier: record.carrier?.trim() || null,
          agent: record.agent?.trim() || null,
          annualPremium: record.annualPremium ?? null,
          agencyCommissionAmount: record.agencyCommissionAmount ?? null,
          agencyCommissionPercent: record.agencyCommissionPercent ?? null,
          premiumCollected: record.premiumCollected ?? null,
          balance: record.balance ?? null,
          pastDueBalance: record.pastDueBalance ?? null,
        };
        if (existing) {
          await tx
            .update(policiesTable)
            .set(values)
            .where(and(eq(policiesTable.id, existing.id), eq(policiesTable.scope, scope)));
          policiesUpdated += 1;
        } else {
          await tx.insert(policiesTable).values(values);
          policiesCreated += 1;
        }
      }

      const policies = await tx
        .select()
        .from(policiesTable)
        .where(eq(policiesTable.scope, scope));
      const policyBySourceId = new Map(
        policies
          .filter((policy) => policy.source === source && policy.sourceRecordId)
          .map((policy) => [policy.sourceRecordId!, policy]),
      );
      const brokers = await tx
        .select()
        .from(brokersTable)
        .where(eq(brokersTable.scope, scope));
      const brokersByName = new Map<string, BrokerRow[]>();
      for (const broker of brokers) {
        const key = broker.companyName.trim().toLocaleLowerCase();
        brokersByName.set(key, [...(brokersByName.get(key) ?? []), broker]);
      }

      const transactionRecords = parsed.data.records.filter(
        (record) => record.recordKind !== "policy",
      );
      for (const record of transactionRecords) {
        if (!Number.isFinite(record.amount) || record.amount <= 0) {
          throw new Error(`Transaction ${record.sourceRecordId} requires a positive amount`);
        }
        const transactionDate = parseCalendarDate(record.transactionDate);
        const dueDate = record.dueDate ? parseCalendarDate(record.dueDate) : null;
        if (!transactionDate || (record.dueDate && !dueDate)) {
          throw new Error(`Transaction ${record.sourceRecordId} has an invalid date`);
        }
        if (dueDate && dueDate < transactionDate) {
          throw new Error(
            `Transaction ${record.sourceRecordId} has a due date before its transaction date`,
          );
        }
        const policy = policyBySourceId.get(record.policySourceRecordId);
        if (!policy) {
          throw new Error(
            `Transaction ${record.sourceRecordId} references unknown policy ${record.policySourceRecordId}`,
          );
        }
        const businessSide = sideForPolicy(policy);
        const brokerMatches = record.brokerCompanyName
          ? brokersByName.get(record.brokerCompanyName.trim().toLocaleLowerCase()) ?? []
          : [];
        const broker = policy.brokerId
          ? brokers.find((item) => item.id === policy.brokerId)
          : brokerMatches.length === 1
            ? brokerMatches[0]
            : undefined;
        if (
          record.recordKind === "broker_commission_paid" &&
          (!broker || businessSide !== "wholesale")
        ) {
          throw new Error(
            `Broker commission ${record.sourceRecordId} requires a uniquely matched wholesale broker policy`,
          );
        }
        const status =
          record.status ??
          (record.recordKind === "broker_commission_paid" ? "paid" : "received");
        const allowedStatuses =
          record.recordKind === "broker_commission_paid"
            ? ["scheduled", "paid", "overdue"]
            : ["scheduled", "received", "overdue"];
        if (!allowedStatuses.includes(status)) {
          throw new Error(
            `Transaction ${record.sourceRecordId} has status ${status}, which is invalid for ${record.recordKind}`,
          );
        }
        const existing = (
          await tx
            .select({ id: revenueTransactionsTable.id })
            .from(revenueTransactionsTable)
            .where(
              and(
                eq(revenueTransactionsTable.scope, scope),
                eq(revenueTransactionsTable.source, source),
                eq(revenueTransactionsTable.sourceRecordId, record.sourceRecordId),
              ),
            )
            .limit(1)
        )[0];
        const values = {
          scope,
          source,
          sourceRecordId: record.sourceRecordId,
          importedAt,
          policyId: policy.id,
          brokerId: broker?.id ?? null,
          businessSide,
          type: record.recordKind,
          amount: record.amount,
          transactionDate: record.transactionDate,
          dueDate: record.dueDate ?? null,
          status,
          notes: record.notes?.trim() || null,
        };
        if (existing) {
          await tx
            .update(revenueTransactionsTable)
            .set(values)
            .where(
              and(
                eq(revenueTransactionsTable.id, existing.id),
                eq(revenueTransactionsTable.scope, scope),
              ),
            );
          transactionsUpdated += 1;
        } else {
          await tx.insert(revenueTransactionsTable).values(values);
          transactionsCreated += 1;
        }
      }
        return {
          source,
          policiesCreated,
          policiesUpdated,
          transactionsCreated,
          transactionsUpdated,
          importedAt: importedAt.toISOString(),
        };
      },
      { isolationLevel: "serializable" },
    );
    res.json(ImportRevenueDataResponse.parse(result));
  } catch (error) {
    req.log.warn({ err: error }, "Revenue import rejected");
    const stale =
      error instanceof StaleRevenuePreviewError ||
      (typeof error === "object" &&
        error != null &&
        "code" in error &&
        error.code === "40001");
    res.status(stale ? 409 : 400).json({
      error: stale
        ? PREVIEW_AGAIN_ERROR
        : error instanceof Error
          ? error.message
          : "Revenue import failed",
    });
  }
});

class StaleRevenuePreviewError extends Error {
  constructor() {
    super(PREVIEW_AGAIN_ERROR);
    this.name = "StaleRevenuePreviewError";
  }
}

export default router;