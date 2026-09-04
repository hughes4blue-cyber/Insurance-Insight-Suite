import { and, asc, eq, gte, inArray, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm";
import { randomUUID } from "crypto";
import {
  campaignFlyersTable,
  campaignDeliveryQuotasTable,
  campaignRecipientsTable,
  campaignSuppressionsTable,
  campaignsTable,
  db,
  leadsTable,
  policiesTable,
} from "@workspace/db";
import { ObjectStorageService } from "./objectStorage";
import { logger } from "./logger";
import { getResendEmail, ResendSendError, sendCampaignEmail } from "./resend";

export type CampaignAudience = "all_contacts" | "active_insureds" | "leads" | "renewals";

interface AudienceRecipient {
  id: number;
  email: string;
  name: string | null;
  source: "lead" | "insured";
  sourceId: number | null;
  status: "pending";
  error: null;
  sentAt: null;
}

export async function resolveAudience(scope: string, audience: CampaignAudience) {
  const suppressedRows = await db
    .select({ email: campaignSuppressionsTable.email })
    .from(campaignSuppressionsTable)
    .where(eq(campaignSuppressionsTable.scope, scope));
  const suppressed = new Set(suppressedRows.map((row) => row.email.toLowerCase()));
  const leads = await db
    .select({
      id: leadsTable.id,
      email: leadsTable.email,
      name: leadsTable.contactName,
      companyName: leadsTable.companyName,
    })
    .from(leadsTable)
    .where(eq(leadsTable.scope, scope))
    .orderBy(asc(leadsTable.companyName));

  let allowedLeadIds: Set<number> | null = null;
  if (audience === "active_insureds" || audience === "renewals") {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() + 90);
    const policyConditions = [
      eq(policiesTable.scope, scope),
      eq(policiesTable.status, "active"),
      sql`${policiesTable.leadId} is not null`,
    ];
    if (audience === "renewals") {
      policyConditions.push(lte(policiesTable.expirationDate, cutoff.toISOString().slice(0, 10)));
      policyConditions.push(sql`${policiesTable.expirationDate} >= ${new Date().toISOString().slice(0, 10)}`);
    }
    const policyLeads = await db
      .select({ leadId: policiesTable.leadId })
      .from(policiesTable)
      .where(and(...policyConditions));
    allowedLeadIds = new Set(
      policyLeads.map((row) => row.leadId).filter((id): id is number => id !== null),
    );
  }

  const seen = new Set<string>();
  let excludedWithoutEmail = 0;
  let duplicatesRemoved = 0;
  let suppressedCount = 0;
  const recipients: AudienceRecipient[] = [];

  for (const lead of leads) {
    if (allowedLeadIds && !allowedLeadIds.has(lead.id)) continue;
    const email = lead.email?.trim().toLowerCase();
    if (!email) {
      excludedWithoutEmail += 1;
      continue;
    }
    if (suppressed.has(email)) {
      suppressedCount += 1;
      continue;
    }
    if (seen.has(email)) {
      duplicatesRemoved += 1;
      continue;
    }
    seen.add(email);
    recipients.push({
      id: 0,
      email,
      name: lead.name ?? lead.companyName,
      source: audience === "leads" || audience === "all_contacts" ? "lead" : "insured",
      sourceId: lead.id,
      status: "pending",
      error: null,
      sentAt: null,
    });
  }

  return { recipients, excludedWithoutEmail, duplicatesRemoved, suppressedCount };
}

const storage = new ObjectStorageService();
export const CAMPAIGN_FLYER_MAX_BYTES = 3 * 1024 * 1024;
export const CAMPAIGN_FLYER_TYPES = ["application/pdf", "image/png", "image/jpeg"] as const;

function hasExpectedSignature(contentType: string, buffer: Buffer) {
  if (contentType === "application/pdf") return buffer.subarray(0, 5).toString() === "%PDF-";
  if (contentType === "image/png") {
    return buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
  return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
}

export async function verifyCampaignFlyer(scope: string, flyerId: number) {
  const [flyer] = await db
    .select()
    .from(campaignFlyersTable)
    .where(
      and(
        eq(campaignFlyersTable.id, flyerId),
        eq(campaignFlyersTable.scope, scope),
        isNull(campaignFlyersTable.claimedAt),
      ),
    );
  if (!flyer) throw new Error("Flyer upload is invalid or already used");
  const file = await storage.getObjectEntityFile(flyer.objectPath);
  const [metadata] = await file.getMetadata();
  const actualSize = Number(metadata.size ?? 0);
  const actualType = String(metadata.contentType ?? "");
  if (
    actualSize !== flyer.size ||
    actualSize < 1 ||
    actualSize > CAMPAIGN_FLYER_MAX_BYTES ||
    actualType !== flyer.contentType ||
    !CAMPAIGN_FLYER_TYPES.includes(actualType as (typeof CAMPAIGN_FLYER_TYPES)[number])
  ) {
    throw new Error("Uploaded flyer does not match the reserved file metadata");
  }
  const [buffer] = await file.download();
  if (!hasExpectedSignature(actualType, buffer)) {
    throw new Error("Uploaded flyer content is not a valid PDF, PNG, or JPEG");
  }
  return flyer;
}

async function loadAttachment(campaign: typeof campaignsTable.$inferSelect) {
  if (!campaign.flyerId || !campaign.flyerObjectPath || !campaign.flyerName || !campaign.flyerContentType) {
    return undefined;
  }
  const [flyer] = await db
    .select()
    .from(campaignFlyersTable)
    .where(
      and(
        eq(campaignFlyersTable.id, campaign.flyerId),
        eq(campaignFlyersTable.scope, campaign.scope),
        eq(campaignFlyersTable.objectPath, campaign.flyerObjectPath),
      ),
    );
  if (!flyer) throw new Error("Campaign flyer is not available in this data scope");
  const file = await storage.getObjectEntityFile(campaign.flyerObjectPath);
  const [buffer] = await file.download();
  if (
    buffer.length !== campaign.flyerSize ||
    buffer.length > CAMPAIGN_FLYER_MAX_BYTES ||
    !hasExpectedSignature(campaign.flyerContentType, buffer)
  ) {
    throw new Error("Campaign flyer failed integrity validation");
  }
  return {
    name: campaign.flyerName,
    contentType: campaign.flyerContentType,
    contentBytes: buffer.toString("base64"),
  };
}

const utcDay = (date = new Date()) => date.toISOString().slice(0, 10);

async function reserveDailySend(scope: string, limit: number) {
  const [history] = await db
    .select({
      days: sql<number>`count(*) filter (where ${campaignDeliveryQuotasTable.day} < ${utcDay()})::int`,
    })
    .from(campaignDeliveryQuotasTable)
    .where(eq(campaignDeliveryQuotasTable.scope, scope));
  const sendingDays = history?.days ?? 0;
  const warmupLimit = sendingDays === 0 ? 100 : sendingDays === 1 ? 250 : limit;
  const [quota] = await db
    .insert(campaignDeliveryQuotasTable)
    .values({ scope, day: utcDay(), sentCount: 1 })
    .onConflictDoUpdate({
      target: [campaignDeliveryQuotasTable.scope, campaignDeliveryQuotasTable.day],
      set: {
        sentCount: sql`${campaignDeliveryQuotasTable.sentCount} + 1`,
        updatedAt: new Date(),
      },
      where: lt(campaignDeliveryQuotasTable.sentCount, warmupLimit),
    })
    .returning({ sentCount: campaignDeliveryQuotasTable.sentCount });
  return Boolean(quota);
}

async function releaseDailySend(scope: string) {
  await db
    .update(campaignDeliveryQuotasTable)
    .set({
      sentCount: sql`greatest(${campaignDeliveryQuotasTable.sentCount} - 1, 0)`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(campaignDeliveryQuotasTable.scope, scope),
        eq(campaignDeliveryQuotasTable.day, utcDay()),
      ),
    );
}

function nextUtcBatchTime() {
  const next = new Date();
  next.setUTCDate(next.getUTCDate() + 1);
  next.setUTCHours(0, 5, 0, 0);
  return next;
}

function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[char]!,
  );
}

function campaignContent(body: string, unsubscribeUrl: string) {
  const htmlBody = escapeHtml(body).replace(/\n/g, "<br>");
  return {
    text: `${body}\n\nUnsubscribe from marketing email: ${unsubscribeUrl}`,
    html: `<div style="font-family:Arial,sans-serif;line-height:1.5">${htmlBody}</div>
      <p style="margin-top:32px;font:12px Arial,sans-serif;color:#64748b">
        You are receiving this message from Apex Risk Insurance.
        <a href="${escapeHtml(unsubscribeUrl)}">Unsubscribe</a>
      </p>`,
  };
}

export async function deliverCampaign(campaignId: number, scope: string) {
  if (scope === "demo") {
    throw new Error("Campaign delivery is disabled in demo mode");
  }
  const leaseToken = randomUUID();
  const leaseUntil = () => new Date(Date.now() + 5 * 60_000);
  const [campaign] = await db
    .update(campaignsTable)
    .set({
      status: "sending",
      leaseToken,
      leaseExpiresAt: leaseUntil(),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(campaignsTable.id, campaignId),
        eq(campaignsTable.scope, scope),
        or(
          inArray(campaignsTable.status, ["draft", "scheduled", "failed", "partial"]),
          and(
            eq(campaignsTable.status, "sending"),
            lt(campaignsTable.leaseExpiresAt, new Date()),
          ),
        ),
      ),
    )
    .returning();
  if (!campaign) {
    const [existing] = await db
      .select({ id: campaignsTable.id })
      .from(campaignsTable)
      .where(and(eq(campaignsTable.id, campaignId), eq(campaignsTable.scope, scope)));
    if (!existing) return null;
    throw new Error("This campaign is already sending or cannot be sent");
  }

  // If this is a lease takeover, an in-flight recipient's outcome cannot be
  // known safely. Skip it for manual review rather than risk a duplicate send.
  await db
    .update(campaignRecipientsTable)
    .set({
      status: "skipped",
      error: "Delivery outcome is unknown after an interrupted worker; review manually",
    })
    .where(
      and(
        eq(campaignRecipientsTable.campaignId, campaign.id),
        eq(campaignRecipientsTable.scope, scope),
        eq(campaignRecipientsTable.status, "sending"),
        or(
          isNull(campaignRecipientsTable.leaseToken),
          sql`${campaignRecipientsTable.leaseToken} <> ${leaseToken}`,
        ),
      ),
    );

  const heartbeat = async () => {
    const renewed = await db
      .update(campaignsTable)
      .set({ leaseExpiresAt: leaseUntil(), updatedAt: new Date() })
      .where(
        and(
          eq(campaignsTable.id, campaign.id),
          eq(campaignsTable.status, "sending"),
          eq(campaignsTable.leaseToken, leaseToken),
        ),
      )
      .returning({ id: campaignsTable.id });
    return renewed.length > 0;
  };

  let sent = 0;
  let failed = 0;
  let quotaExhausted = false;
  try {
    const attachment = await loadAttachment(campaign);
    if (!(await heartbeat())) throw new Error("Campaign delivery lease was lost");
    const recipients = await db
      .select()
      .from(campaignRecipientsTable)
      .where(
        and(
          eq(campaignRecipientsTable.campaignId, campaign.id),
          eq(campaignRecipientsTable.scope, scope),
          inArray(campaignRecipientsTable.status, ["pending", "failed"]),
        ),
      );

    for (const recipient of recipients) {
      if (!(await heartbeat())) throw new Error("Campaign delivery lease was lost");
      const [suppression] = await db
        .select({ id: campaignSuppressionsTable.id })
        .from(campaignSuppressionsTable)
        .where(
          and(
            eq(campaignSuppressionsTable.scope, scope),
            eq(campaignSuppressionsTable.email, recipient.email.toLowerCase()),
          ),
        )
        .limit(1);
      if (suppression) {
        await db
          .update(campaignRecipientsTable)
          .set({ status: "skipped", error: "Suppressed from marketing email" })
          .where(eq(campaignRecipientsTable.id, recipient.id));
        continue;
      }
      const [claimed] = await db
        .update(campaignRecipientsTable)
        .set({ status: "sending", leaseToken, error: null })
        .where(
          and(
            eq(campaignRecipientsTable.id, recipient.id),
            inArray(campaignRecipientsTable.status, ["pending", "failed"]),
          ),
        )
        .returning();
      if (!claimed) continue;
      if (!(await reserveDailySend(scope, campaign.dailyLimit))) {
        await db
          .update(campaignRecipientsTable)
          .set({ status: "pending", leaseToken: null, error: null })
          .where(
            and(
              eq(campaignRecipientsTable.id, claimed.id),
              eq(campaignRecipientsTable.leaseToken, leaseToken),
            ),
          );
        quotaExhausted = true;
        break;
      }
      try {
        if (!campaign.publicBaseUrl) {
          throw new Error("Campaign is missing its public unsubscribe URL");
        }
        const unsubscribeUrl = `${campaign.publicBaseUrl}/api/campaigns/unsubscribe/${claimed.unsubscribeToken}`;
        const content = campaignContent(campaign.body, unsubscribeUrl);
        const delivered = await db.transaction(async (tx) => {
          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtextextended(${`${scope}:${claimed.email.toLowerCase()}`}, 0))`,
          );
          const [stillAuthorized] = await tx
            .select({ id: campaignRecipientsTable.id })
            .from(campaignRecipientsTable)
            .leftJoin(
              campaignSuppressionsTable,
              and(
                eq(campaignSuppressionsTable.scope, claimed.scope),
                eq(campaignSuppressionsTable.email, claimed.email.toLowerCase()),
              ),
            )
            .where(
              and(
                eq(campaignRecipientsTable.id, claimed.id),
                eq(campaignRecipientsTable.status, "sending"),
                eq(campaignRecipientsTable.leaseToken, leaseToken),
                isNull(campaignSuppressionsTable.id),
              ),
            )
            .limit(1);
          if (!stillAuthorized) return false;
          const result = await sendCampaignEmail({
            to: claimed.email,
            subject: campaign.subject,
            text: content.text,
            html: content.html,
            unsubscribeUrl,
            idempotencyKey: `campaign-${campaign.id}-recipient-${claimed.id}`,
            attachment,
          });
          const transitioned = await tx
            .update(campaignRecipientsTable)
            .set({
              status: "sent",
              sentAt: new Date(),
              providerMessageId: result.id,
              providerEvent: "sent",
              providerCheckedAt: new Date(),
              error: null,
            })
            .where(
              and(
                eq(campaignRecipientsTable.id, claimed.id),
                eq(campaignRecipientsTable.status, "sending"),
                eq(campaignRecipientsTable.leaseToken, leaseToken),
              ),
            )
            .returning({ id: campaignRecipientsTable.id });
          return transitioned.length > 0;
        });
        if (!delivered) {
          await releaseDailySend(scope);
          continue;
        }
        sent += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message.slice(0, 500) : "Unknown send error";
        const providerSuppressed = /suppress|hard bounce|complain/i.test(message);
        const knownRejection =
          error instanceof ResendSendError &&
          error.status !== undefined &&
          error.status >= 400 &&
          error.status < 500;
        if (knownRejection) await releaseDailySend(scope);
        const status = providerSuppressed ? "skipped" : knownRejection ? "failed" : "skipped";
        await db
          .update(campaignRecipientsTable)
          .set({
            status,
            leaseToken: null,
            error: providerSuppressed
              ? "Suppressed by Resend after a bounce or complaint"
              : knownRejection
                ? message
                : `Delivery outcome unknown; not retried automatically: ${message}`,
          })
          .where(
            and(
              eq(campaignRecipientsTable.id, claimed.id),
              eq(campaignRecipientsTable.leaseToken, leaseToken),
            ),
          );
        if (providerSuppressed) {
          await suppressAddress(
            scope,
            claimed.email,
            "Suppressed by Resend after a bounce or complaint",
            "resend_suppression",
          );
        }
        failed += 1;
      }
    }
  } catch (error) {
    await db
      .update(campaignsTable)
      .set({
        status: "failed",
        leaseToken: null,
        leaseExpiresAt: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(campaignsTable.id, campaign.id),
          eq(campaignsTable.leaseToken, leaseToken),
        ),
      );
    throw error;
  }

  const [deliveryCounts] = await db
    .select({
      sent: sql<number>`count(*) filter (where ${campaignRecipientsTable.status} = 'sent')::int`,
      problems: sql<number>`count(*) filter (where ${campaignRecipientsTable.status} in ('failed', 'skipped'))::int`,
      pending: sql<number>`count(*) filter (where ${campaignRecipientsTable.status} = 'pending')::int`,
    })
    .from(campaignRecipientsTable)
    .where(
      and(
        eq(campaignRecipientsTable.campaignId, campaign.id),
        eq(campaignRecipientsTable.scope, scope),
      ),
    );
  const totalSent = deliveryCounts?.sent ?? sent;
  const problems = deliveryCounts?.problems ?? failed;
  const pending = deliveryCounts?.pending ?? 0;
  const status =
    pending > 0 ? "scheduled" : problems === 0 ? "sent" : totalSent > 0 ? "partial" : "failed";
  const [updated] = await db
    .update(campaignsTable)
    .set({
      status,
      sentAt: totalSent > 0 ? new Date() : null,
      scheduledAt: pending > 0 && quotaExhausted ? nextUtcBatchTime() : campaign.scheduledAt,
      leaseToken: null,
      leaseExpiresAt: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(campaignsTable.id, campaign.id),
        eq(campaignsTable.leaseToken, leaseToken),
      ),
    )
    .returning();
  return updated ?? campaign;
}

async function suppressAddress(
  scope: string,
  email: string,
  reason: string,
  source: string,
) {
  const normalized = email.trim().toLowerCase();
  await db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`${scope}:${normalized}`}, 0))`,
    );
    await tx
      .insert(campaignSuppressionsTable)
      .values({ scope, email: normalized, reason, source })
      .onConflictDoNothing();
    await tx
      .update(campaignRecipientsTable)
      .set({ status: "skipped", leaseToken: null, error: `Suppressed: ${reason}` })
      .where(
        and(
          eq(campaignRecipientsTable.scope, scope),
          eq(campaignRecipientsTable.email, normalized),
          inArray(campaignRecipientsTable.status, ["pending", "failed", "sending"]),
        ),
      );
  });
}

export async function unsubscribeRecipient(token: string) {
  const [recipient] = await db
    .select({ scope: campaignRecipientsTable.scope, email: campaignRecipientsTable.email })
    .from(campaignRecipientsTable)
    .where(eq(campaignRecipientsTable.unsubscribeToken, token))
    .limit(1);
  if (!recipient) return false;
  await suppressAddress(recipient.scope, recipient.email, "Recipient unsubscribed", "unsubscribe");
  return true;
}

let resendStatusLookupDisabled = false;
export async function reconcileResendDeliveryEvents() {
  if (resendStatusLookupDisabled) return;
  const staleBefore = new Date(Date.now() - 15 * 60_000);
  const rows = await db
    .select({
      id: campaignRecipientsTable.id,
      scope: campaignRecipientsTable.scope,
      email: campaignRecipientsTable.email,
      providerMessageId: campaignRecipientsTable.providerMessageId,
    })
    .from(campaignRecipientsTable)
    .where(
      and(
        isNotNull(campaignRecipientsTable.providerMessageId),
        eq(campaignRecipientsTable.status, "sent"),
        or(
          isNull(campaignRecipientsTable.providerCheckedAt),
          lt(campaignRecipientsTable.providerCheckedAt, staleBefore),
        ),
        gte(campaignRecipientsTable.sentAt, new Date(Date.now() - 7 * 24 * 60 * 60_000)),
      ),
    )
    .limit(50);
  for (const row of rows) {
    try {
      const event = await getResendEmail(row.providerMessageId!);
      const providerEvent = event.last_event ?? "unknown";
      await db
        .update(campaignRecipientsTable)
        .set({ providerEvent, providerCheckedAt: new Date() })
        .where(eq(campaignRecipientsTable.id, row.id));
      if (providerEvent === "bounced" || providerEvent === "complained") {
        await db
          .update(campaignRecipientsTable)
          .set({
            status: "failed",
            error: providerEvent === "bounced" ? "Email bounced" : "Spam complaint",
          })
          .where(eq(campaignRecipientsTable.id, row.id));
        await suppressAddress(
          row.scope,
          row.email,
          providerEvent === "bounced" ? "Email bounced" : "Spam complaint",
          `resend_${providerEvent}`,
        );
      }
    } catch (error) {
      if (error instanceof ResendSendError && (error.status === 401 || error.status === 403)) {
        resendStatusLookupDisabled = true;
        logger.info(
          "Resend connection is send-only; relying on Resend automatic bounce and complaint suppression",
        );
        break;
      }
      logger.warn({ err: error, recipientId: row.id }, "Could not reconcile Resend delivery event");
    }
  }
}

let schedulerStarted = false;
export function startCampaignScheduler() {
  if (schedulerStarted) return;
  schedulerStarted = true;
  const run = async () => {
    await reconcileResendDeliveryEvents();
    const due = await db
      .select({ id: campaignsTable.id, scope: campaignsTable.scope })
      .from(campaignsTable)
      .where(
        or(
          and(
            eq(campaignsTable.scope, "live"),
            eq(campaignsTable.status, "scheduled"),
            lte(campaignsTable.scheduledAt, new Date()),
          ),
          and(
            eq(campaignsTable.scope, "live"),
            eq(campaignsTable.status, "sending"),
            lt(campaignsTable.leaseExpiresAt, new Date()),
          ),
        ),
      );
    for (const campaign of due) {
      try {
        await deliverCampaign(campaign.id, campaign.scope);
      } catch (error) {
        logger.error({ err: error, campaignId: campaign.id }, "Scheduled campaign failed");
      }
    }
  };
  setInterval(() => void run(), 60_000).unref();
  void run();
}

export async function campaignWithCounts(scope: string, id?: number) {
  const conditions = [eq(campaignsTable.scope, scope)];
  if (id !== undefined) conditions.push(eq(campaignsTable.id, id));
  return db
    .select({
      campaign: campaignsTable,
      recipientCount: sql<number>`count(${campaignRecipientsTable.id})::int`,
      sentCount: sql<number>`count(*) filter (where ${campaignRecipientsTable.status} = 'sent')::int`,
      failedCount: sql<number>`count(*) filter (where ${campaignRecipientsTable.status} = 'failed')::int`,
      pendingCount: sql<number>`count(*) filter (where ${campaignRecipientsTable.status} = 'pending')::int`,
    })
    .from(campaignsTable)
    .leftJoin(
      campaignRecipientsTable,
      and(
        eq(campaignRecipientsTable.campaignId, campaignsTable.id),
        eq(campaignRecipientsTable.scope, scope),
      ),
    )
    .where(and(...conditions))
    .groupBy(campaignsTable.id)
    .orderBy(sql`${campaignsTable.createdAt} desc`);
}