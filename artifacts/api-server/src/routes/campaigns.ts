import { Router, type IRouter, type Request, type Response } from "express";
import { and, eq, isNull } from "drizzle-orm";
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
  verifyCampaignFlyer,
} from "../lib/campaigns";
import { OutlookNotConnectedError } from "../lib/outlook";
import { ObjectStorageService } from "../lib/objectStorage";

const router: IRouter = Router();
router.use("/campaigns", requireManagement);

const scopeFor = (req: Request) => (req.identity?.demoMode ? "demo" : "live");
const iso = (value: Date | null) => value?.toISOString() ?? null;
const storage = new ObjectStorageService();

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
  try {
    const result = await deliverCampaign(params.data.id, scopeFor(req));
    if (!result) {
      res.status(404).json({ error: "Campaign not found" });
      return;
    }
    const [row] = await campaignWithCounts(scopeFor(req), params.data.id);
    res.json(SendCampaignResponse.parse(campaignDto(row)));
  } catch (error) {
    if (error instanceof OutlookNotConnectedError) {
      res.status(503).json({ error: error.message });
      return;
    }
    const message = error instanceof Error ? error.message : "Campaign send failed";
    res.status(400).json({ error: message });
  }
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