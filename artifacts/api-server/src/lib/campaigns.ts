import { and, asc, eq, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { randomUUID } from "crypto";
import {
  campaignFlyersTable,
  campaignRecipientsTable,
  campaignsTable,
  db,
  leadsTable,
  policiesTable,
} from "@workspace/db";
import { ObjectStorageService } from "./objectStorage";
import { OutlookNotConnectedError, sendMail } from "./outlook";
import { logger } from "./logger";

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
  const recipients: AudienceRecipient[] = [];

  for (const lead of leads) {
    if (allowedLeadIds && !allowedLeadIds.has(lead.id)) continue;
    const email = lead.email?.trim().toLowerCase();
    if (!email) {
      excludedWithoutEmail += 1;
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

  return { recipients, excludedWithoutEmail, duplicatesRemoved };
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

export async function deliverCampaign(campaignId: number, scope: string) {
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
      try {
        await sendMail({
          to: claimed.email,
          subject: campaign.subject,
          body: campaign.body,
          attachment,
        });
        const delivered = await db
          .update(campaignRecipientsTable)
          .set({ status: "sent", sentAt: new Date(), error: null })
          .where(
            and(
              eq(campaignRecipientsTable.id, claimed.id),
              eq(campaignRecipientsTable.status, "sending"),
              eq(campaignRecipientsTable.leaseToken, leaseToken),
            ),
          )
          .returning({ id: campaignRecipientsTable.id });
        if (delivered.length > 0) sent += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message.slice(0, 500) : "Unknown send error";
        await db
          .update(campaignRecipientsTable)
          .set({ status: "failed", leaseToken: null, error: message })
          .where(
            and(
              eq(campaignRecipientsTable.id, claimed.id),
              eq(campaignRecipientsTable.leaseToken, leaseToken),
            ),
          );
        if (error instanceof OutlookNotConnectedError) throw error;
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
  const status = problems === 0 ? "sent" : totalSent > 0 ? "partial" : "failed";
  const [updated] = await db
    .update(campaignsTable)
    .set({
      status,
      sentAt: totalSent > 0 ? new Date() : null,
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

let schedulerStarted = false;
export function startCampaignScheduler() {
  if (schedulerStarted) return;
  schedulerStarted = true;
  const run = async () => {
    const due = await db
      .select({ id: campaignsTable.id, scope: campaignsTable.scope })
      .from(campaignsTable)
      .where(
        or(
          and(
            eq(campaignsTable.status, "scheduled"),
            lte(campaignsTable.scheduledAt, new Date()),
          ),
          and(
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