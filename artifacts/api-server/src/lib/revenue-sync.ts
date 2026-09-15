import { BlockList, isIP } from "node:net";
import { lookup } from "node:dns/promises";
import { request } from "node:https";
import type { Readable } from "node:stream";
import { and, eq, isNotNull, isNull, lt, lte, ne, or } from "drizzle-orm";
import { db, settingsTable } from "@workspace/db";
import { logger } from "./logger";

const REQUEST_TIMEOUT_MS = 30_000;
const MAX_RESPONSE_BYTES = 10 * 1024 * 1024;
export const SYNC_LEASE_MS = 10 * 60_000;

const nonPublic = new BlockList();
for (const [network, prefix] of [
  ["::", 128], ["::1", 128], ["::ffff:0:0", 96], ["64:ff9b:1::", 48],
  ["100::", 64], ["2001::", 23], ["2001:db8::", 32], ["fc00::", 7],
  ["fe80::", 10], ["ff00::", 8],
] as const) {
  nonPublic.addSubnet(network, prefix, "ipv6");
}

const blockedIpv4Cidrs = [
  [0x00000000, 8], [0x0a000000, 8], [0x64400000, 10], [0x7f000000, 8],
  [0xa9fe0000, 16], [0xac100000, 12], [0xc0000000, 24], [0xc0000200, 24],
  [0xc0586300, 24], [0xc0a80000, 16], [0xc6120000, 15], [0xc6336400, 24],
  [0xcb007100, 24], [0xe0000000, 4], [0xf0000000, 4],
] as const;

function ipv4Number(address: string) {
  return address.split(".").reduce((value, part) => ((value << 8) | Number(part)) >>> 0, 0);
}

export function isPublicAddress(address: string) {
  const family = isIP(address);
  if (family === 4) {
    const value = ipv4Number(address);
    return !blockedIpv4Cidrs.some(([network, prefix]) => {
      const mask = (0xffffffff << (32 - prefix)) >>> 0;
      return (value & mask) >>> 0 === (network & mask) >>> 0;
    });
  }
  return family === 6 && !nonPublic.check(address, "ipv6");
}

export async function validateFinancialSyncUrl(value: string) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("Connector URL must be HTTPS and cannot contain credentials");
  }
  const addresses = await lookup(url.hostname, { all: true });
  if (addresses.length === 0 || addresses.some(({ address }) => !isPublicAddress(address))) {
    throw new Error("Connector URL must resolve only to public internet addresses");
  }
  return url.toString();
}

export async function readLimitedBody(stream: Readable, maxBytes = MAX_RESPONSE_BYTES) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > maxBytes) {
      stream.destroy();
      throw new Error("Source response is too large");
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function fetchFinancialRecords(value: string, token: string) {
  const url = new URL(value);
  const addresses = await lookup(url.hostname, { all: true });
  if (addresses.length === 0 || addresses.some(({ address }) => !isPublicAddress(address))) {
    throw new Error("Connector URL must resolve only to public internet addresses");
  }
  const pinned = addresses[0]!;
  return new Promise<unknown>((resolve, reject) => {
    const req = request(url, {
      method: "GET",
      headers: { accept: "application/json", authorization: `Bearer ${token}` },
      servername: url.hostname,
      lookup: (_hostname, _options, callback) => {
        callback(null, pinned.address, pinned.family);
      },
      timeout: REQUEST_TIMEOUT_MS,
    }, async (response) => {
      try {
        if ((response.statusCode ?? 500) < 200 || (response.statusCode ?? 500) >= 300) {
          response.resume();
          throw new Error(`Source returned HTTP ${response.statusCode ?? 500}`);
        }
        const declaredLength = Number(response.headers["content-length"] ?? 0);
        if (declaredLength > MAX_RESPONSE_BYTES) {
          response.destroy();
          throw new Error("Source response is too large");
        }
        resolve(JSON.parse(await readLimitedBody(response)));
      } catch (error) {
        reject(error);
      }
    });
    req.on("timeout", () => req.destroy(new Error("Financial source request timed out")));
    req.on("error", reject);
    req.end();
  });
}

function nextRun(intervalMinutes: number, from = new Date()) {
  return new Date(from.getTime() + intervalMinutes * 60_000);
}

export function syncLeaseStaleBefore(now = new Date()) {
  return new Date(now.getTime() - SYNC_LEASE_MS);
}

export function successfulSyncState(intervalMinutes: number, recordCount: number, now = new Date()) {
  return {
    financialSyncStatus: "succeeded",
    financialSyncLastSuccessAt: now,
    financialSyncNextRunAt: nextRun(intervalMinutes, now),
    financialSyncError: null,
    financialSyncLastRecordCount: recordCount,
  } as const;
}

export function failedSyncState(intervalMinutes: number, message: string, now = new Date()) {
  return {
    financialSyncStatus: "failed",
    financialSyncNextRunAt: nextRun(intervalMinutes, now),
    financialSyncError: message,
  } as const;
}

type ReconcileRevenueImport = (
  input: unknown,
  scope: string,
) => Promise<{
  source: string;
  policiesCreated: number;
  policiesUpdated: number;
  transactionsCreated: number;
  transactionsUpdated: number;
  importedAt: string;
}>;

export async function runRevenueSync(scope: string, reconcile: ReconcileRevenueImport) {
  const attemptedAt = new Date();
  const [claimed] = await db
    .update(settingsTable)
    .set({
      financialSyncStatus: "running",
      financialSyncLastAttemptAt: attemptedAt,
      financialSyncError: null,
    })
    .where(
      and(
        eq(settingsTable.scope, scope),
        eq(settingsTable.financialSyncEnabled, true),
        or(
          ne(settingsTable.financialSyncStatus, "running"),
          isNull(settingsTable.financialSyncLastAttemptAt),
          lt(settingsTable.financialSyncLastAttemptAt, syncLeaseStaleBefore()),
        ),
        isNotNull(settingsTable.financialSyncUrl),
      ),
    )
    .returning();
  if (!claimed) throw new Error("Financial sync is disabled, disconnected, or already running");

  try {
    const token = process.env.FINANCIAL_SYNC_BEARER_TOKEN;
    if (!token) throw new Error("FINANCIAL_SYNC_BEARER_TOKEN is not configured");
    const payload = await fetchFinancialRecords(claimed.financialSyncUrl!, token);
    const records =
      Array.isArray(payload)
        ? payload
        : payload && typeof payload === "object" && Array.isArray((payload as { records?: unknown }).records)
          ? (payload as { records: unknown[] }).records
          : null;
    if (!records) throw new Error("Source must return a JSON array or an object with a records array");
    const result = await reconcile(
      { source: claimed.financialSource, records },
      scope,
    );
    await db
      .update(settingsTable)
      .set(successfulSyncState(claimed.financialSyncIntervalMinutes!, records.length))
      .where(eq(settingsTable.id, claimed.id));
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 1000) : "Financial sync failed";
    await db
      .update(settingsTable)
      .set(failedSyncState(claimed.financialSyncIntervalMinutes!, message))
      .where(eq(settingsTable.id, claimed.id));
    throw new Error(message);
  }
}

let schedulerStarted = false;
export function startRevenueSyncScheduler(reconcile: ReconcileRevenueImport) {
  if (schedulerStarted) return;
  schedulerStarted = true;
  const run = async () => {
    const due = await db
      .select({ scope: settingsTable.scope })
      .from(settingsTable)
      .where(
        and(
          eq(settingsTable.financialSyncEnabled, true),
          isNotNull(settingsTable.financialSyncNextRunAt),
          lte(settingsTable.financialSyncNextRunAt, new Date()),
        ),
      );
    for (const item of due) {
      try {
        await runRevenueSync(item.scope, reconcile);
      } catch (error) {
        logger.error({ err: error, scope: item.scope }, "Scheduled financial sync failed");
      }
    }
  };
  setInterval(() => void run(), 60_000).unref();
  void run();
}