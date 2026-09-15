import { Router, type IRouter } from "express";
import { and, desc, eq, isNotNull, isNull } from "drizzle-orm";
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
  UpdateRevenueSourceBody,
  UpdateRevenueSourceResponse,
} from "@workspace/api-zod";
import { dataScope, requireManagement } from "../lib/access";
import { sideForPolicy } from "../lib/revenue-accounting";

const router: IRouter = Router();
type BrokerRow = typeof brokersTable.$inferSelect;

const parseCalendarDate = (value: string): Date | null => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
    ? parsed
    : null;
};

async function getOrCreateSettings(scope: string) {
  await db
    .insert(settingsTable)
    .values({ scope })
    .onConflictDoNothing({ target: settingsTable.scope });
  return (
    await db
      .select()
      .from(settingsTable)
      .where(eq(settingsTable.scope, scope))
      .limit(1)
  )[0];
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

  const importedAt = new Date();
  try {
    const result = await db.transaction(async (tx) => {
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
    });
    res.json(ImportRevenueDataResponse.parse(result));
  } catch (error) {
    req.log.warn({ err: error }, "Revenue import rejected");
    res.status(400).json({
      error: error instanceof Error ? error.message : "Revenue import failed",
    });
  }
});

export default router;