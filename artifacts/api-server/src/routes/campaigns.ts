import { Router, type IRouter, type Request, type Response } from "express";
import { and, eq, isNull } from "drizzle-orm";
import { randomUUID } from "crypto";
import {
  campaignFlyersTable,
  campaignRecipientsTable,
  campaignsTable,
  db,
} from "@workspace/db";
import {
  CancelCampaignParams,
  CancelCampaignResponse,
  CreateCampaignBody,
  CreateCampaignResponse,
  GetCampaignParams,
  GetCampaignResponse,
  ListCampaignsResponse,
  PreviewCampaignAudienceBody,
  PreviewCampaignAudienceResponse,
  RequestCampaignFlyerUploadBody,
  RequestCampaignFlyerUploadResponse,
  SendCampaignParams,
  SendCampaignResponse,
} from "@workspace/api-zod";
import { requireManagement } from "../lib/access";
import {
  campaignWithCounts,
  CAMPAIGN_FLYER_MAX_BYTES,
  CAMPAIGN_FLYER_TYPES,
  deliverCampaign,
  resolveAudience,
  type CampaignAudience,
  unsubscribeRecipient,
  verifyCampaignFlyer,
} from "../lib/campaigns";
import { ObjectStorageService } from "../lib/objectStorage";
import { logger } from "../lib/logger";

const router: IRouter = Router();
const scopeFor = (req: Request) => (req.identity?.demoMode ? "demo" : "live");
const iso = (value: Date | null) => value?.toISOString() ?? null;
const storage = new ObjectStorageService();

function publicBaseUrl(req: Request) {
  const allowed = (process.env.REPLIT_DOMAINS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const forwardedHost = req.get("x-forwarded-host")?.split(",")[0]?.trim();
  const requestHost = forwardedHost ?? req.get("host") ?? "";
  const host = allowed.includes(requestHost) ? requestHost : allowed[0] ?? requestHost;
  if (!host) throw new Error("Unable to determine the public campaign URL");
  const protocol = host.includes("localhost") ? "http" : "https";
  return `${protocol}://${host}`;
}

function unsubscribePage(complete = false) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
  <title>${complete ? "Unsubscribed" : "Unsubscribe"}</title></head>
  <body style="font-family:Arial,sans-serif;max-width:560px;margin:80px auto;padding:24px;color:#0f172a">
  <h1>${complete ? "You are unsubscribed" : "Stop marketing emails?"}</h1>
  <p>${complete ? "This address will no longer receive marketing campaigns from Apex Risk Insurance." : "Confirm that you no longer want marketing campaigns from Apex Risk Insurance."}</p>
  ${complete ? "" : `<form method="post"><button style="background:#0f172a;color:white;border:0;border-radius:6px;padding:12px 18px;font-weight:600">Unsubscribe</button></form>`}
  </body></html>`;
}

router.get("/campaigns/unsubscribe/:token", (req: Request, res: Response): void => {
  res.type("html").send(unsubscribePage());
});

router.post("/campaigns/unsubscribe/:token", async (req: Request, res: Response): Promise<void> => {
  const token = Array.isArray(req.params.token) ? req.params.token[0] : req.params.token;
  const removed = await unsubscribeRecipient(token);
  if (!removed) {
    res.status(404).type("html").send("<h1>Unsubscribe link not found</h1>");
    return;
  }
  res.type("html").send(unsubscribePage(true));
});

router.use("/campaigns", requireManagement);

function campaignDto(row: Awaited<ReturnType<typeof campaignWithCounts>>[number]) {
  const c = row.campaign;
  return {
    ...c,
    scheduledAt: iso(c.scheduledAt),
    sentAt: iso(c.sentAt),
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
    recipientCount: row.recipientCount,
    sentCount: row.sentCount,
    failedCount: row.failedCount,
    pendingCount: row.pendingCount,
  };
}

router.post("/campaigns/audience-preview", async (req: Request, res: Response): Promise<void> => {
  const parsed = PreviewCampaignAudienceBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const preview = await resolveAudience(scopeFor(req), parsed.data.audience);
  res.json(PreviewCampaignAudienceResponse.parse(preview));
});

router.post("/campaigns/flyers/request-url", async (req: Request, res: Response): Promise<void> => {
  const parsed = RequestCampaignFlyerUploadBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (
    parsed.data.size > CAMPAIGN_FLYER_MAX_BYTES ||
    !CAMPAIGN_FLYER_TYPES.includes(
      parsed.data.contentType as (typeof CAMPAIGN_FLYER_TYPES)[number],
    )
  ) {
    res.status(400).json({ error: "Flyer must be a PDF, PNG, or JPEG no larger than 3 MB" });
    return;
  }
  const uploadURL = await storage.getObjectEntityUploadURL();
  const objectPath = storage.normalizeObjectEntityPath(uploadURL);
  const [flyer] = await db
    .insert(campaignFlyersTable)
    .values({
      scope: scopeFor(req),
      objectPath,
      name: parsed.data.name,
      contentType: parsed.data.contentType,
      size: parsed.data.size,
      createdBy: req.identity?.email,
    })
    .returning();
  res.json(
    RequestCampaignFlyerUploadResponse.parse({
      flyerId: flyer.id,
      uploadURL,
      objectPath,
    }),
  );
});

router.get("/campaigns", async (req: Request, res: Response): Promise<void> => {
  const rows = await campaignWithCounts(scopeFor(req));
  res.json(ListCampaignsResponse.parse(rows.map(campaignDto)));
});

router.post("/campaigns", async (req: Request, res: Response): Promise<void> => {
  const parsed = CreateCampaignBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const scope = scopeFor(req);
  const audience = await resolveAudience(scope, parsed.data.audience as CampaignAudience);
  const selected = new Set(parsed.data.recipientEmails.map((email) => email.toLowerCase()));
  const recipients = audience.recipients.filter((recipient) => selected.has(recipient.email));
  if (recipients.length === 0) {
    res.status(400).json({ error: "Select at least one valid recipient" });
    return;
  }

  const scheduledAt = parsed.data.scheduledAt ? new Date(parsed.data.scheduledAt) : null;
  if (scheduledAt && scheduledAt.getTime() <= Date.now()) {
    res.status(400).json({ error: "Scheduled time must be in the future" });
    return;
  }
  const status = scheduledAt ? "scheduled" : "draft";
  const flyer = parsed.data.flyerId
    ? await verifyCampaignFlyer(scope, parsed.data.flyerId)
    : null;
  const [campaign] = await db.transaction(async (tx) => {
    const inserted = await tx
      .insert(campaignsTable)
      .values({
        scope,
        name: parsed.data.name,
        subject: parsed.data.subject,
        body: parsed.data.body,
        audience: parsed.data.audience,
        status,
        flyerId: flyer?.id,
        flyerObjectPath: flyer?.objectPath,
        flyerName: flyer?.name,
        flyerContentType: flyer?.contentType,
        flyerSize: flyer?.size,
        scheduledAt,
        dailyLimit: 500,
        publicBaseUrl: publicBaseUrl(req),
        createdBy: req.identity?.email,
      })
      .returning();
    if (flyer) {
      const claimed = await tx
        .update(campaignFlyersTable)
        .set({ claimedAt: new Date() })
        .where(
          and(
            eq(campaignFlyersTable.id, flyer.id),
            eq(campaignFlyersTable.scope, scope),
            isNull(campaignFlyersTable.claimedAt),
          ),
        )
        .returning({ id: campaignFlyersTable.id });
      if (claimed.length === 0) throw new Error("Flyer upload was already used");
    }
    await tx.insert(campaignRecipientsTable).values(
      recipients.map((recipient) => ({
        campaignId: inserted[0].id,
        scope,
        email: recipient.email,
        name: recipient.name,
        source: recipient.source,
        sourceId: recipient.sourceId,
        unsubscribeToken: randomUUID(),
      })),
    );
    return inserted;
  });
  const [row] = await campaignWithCounts(scope, campaign.id);
  res.status(201).json(CreateCampaignResponse.parse(campaignDto(row)));
});

router.get("/campaigns/:id", async (req: Request, res: Response): Promise<void> => {
  const params = GetCampaignParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const scope = scopeFor(req);
  const [row] = await campaignWithCounts(scope, params.data.id);
  if (!row) {
    res.status(404).json({ error: "Campaign not found" });
    return;
  }
  const recipients = await db
    .select()
    .from(campaignRecipientsTable)
    .where(
      and(
        eq(campaignRecipientsTable.campaignId, params.data.id),
        eq(campaignRecipientsTable.scope, scope),
      ),
    );
  res.json(
    GetCampaignResponse.parse({
      ...campaignDto(row),
      recipients: recipients.map((recipient) => ({
        ...recipient,
        sentAt: iso(recipient.sentAt),
      })),
    }),
  );
});

router.post("/campaigns/:id/send", async (req: Request, res: Response): Promise<void> => {
  const params = SendCampaignParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const scope = scopeFor(req);
  if (scope === "demo") {
    res.status(400).json({ error: "Campaign delivery is disabled in demo mode" });
    return;
  }
  const [existing] = await db
    .select({ id: campaignsTable.id })
    .from(campaignsTable)
    .where(and(eq(campaignsTable.id, params.data.id), eq(campaignsTable.scope, scope)));
  if (!existing) {
      res.status(404).json({ error: "Campaign not found" });
      return;
  }
  void deliverCampaign(params.data.id, scope).catch((error) => {
    logger.error({ err: error, campaignId: params.data.id }, "Queued campaign delivery failed");
  });
  const [row] = await campaignWithCounts(scope, params.data.id);
  res.json(SendCampaignResponse.parse(campaignDto(row)));
});

router.post("/campaigns/:id/cancel", async (req: Request, res: Response): Promise<void> => {
  const params = CancelCampaignParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const scope = scopeFor(req);
  const [campaign] = await db
    .select()
    .from(campaignsTable)
    .where(and(eq(campaignsTable.id, params.data.id), eq(campaignsTable.scope, scope)));
  if (!campaign) {
    res.status(404).json({ error: "Campaign not found" });
    return;
  }
  if (campaign.status !== "scheduled") {
    res.status(400).json({ error: "Only scheduled campaigns can be cancelled" });
    return;
  }
  const [cancelled] = await db
    .update(campaignsTable)
    .set({ status: "cancelled", updatedAt: new Date() })
    .where(
      and(
        eq(campaignsTable.id, campaign.id),
        eq(campaignsTable.scope, scope),
        eq(campaignsTable.status, "scheduled"),
      ),
    )
    .returning({ id: campaignsTable.id });
  if (!cancelled) {
    res.status(400).json({ error: "Campaign has already started and cannot be cancelled" });
    return;
  }
  const [row] = await campaignWithCounts(scope, campaign.id);
  res.json(CancelCampaignResponse.parse(campaignDto(row)));
});

export default router;