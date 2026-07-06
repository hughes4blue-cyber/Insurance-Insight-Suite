import { Router, type IRouter } from "express";
import { eq, and, desc, type SQL } from "drizzle-orm";
import { db, emailsTable } from "@workspace/db";
import {
  ListEmailsQueryParams,
  ListEmailsResponse,
  SendEmailBody,
  SendEmailResponse,
  GetEmailConnectionStatusResponse,
} from "@workspace/api-zod";
import {
  sendMail,
  getConnectionStatus,
  OutlookNotConnectedError,
} from "../lib/outlook";
import { requireStaff, dataScope } from "../lib/access";

const router: IRouter = Router();

// Email sending/history is staff-only.
router.use(requireStaff);

type EmailRow = typeof emailsTable.$inferSelect;

const serialize = (e: EmailRow) => ({
  id: e.id,
  policyId: e.policyId,
  suspenseId: e.suspenseId,
  recipient: e.recipient,
  recipientType: e.recipientType,
  subject: e.subject,
  body: e.body,
  sentBy: e.sentBy,
  messageId: e.messageId,
  createdAt: e.createdAt.toISOString(),
});

router.get("/emails/connection-status", async (req, res): Promise<void> => {
  const status = await getConnectionStatus();
  res.json(GetEmailConnectionStatusResponse.parse(status));
});

router.get("/emails", async (req, res): Promise<void> => {
  const query = ListEmailsQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }

  const { policyId, suspenseId } = query.data;
  const conditions: SQL[] = [eq(emailsTable.scope, dataScope(req.identity))];
  if (policyId != null) conditions.push(eq(emailsTable.policyId, policyId));
  if (suspenseId != null)
    conditions.push(eq(emailsTable.suspenseId, suspenseId));

  const rows = await db
    .select()
    .from(emailsTable)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(emailsTable.createdAt));

  res.json(ListEmailsResponse.parse(rows.map(serialize)));
});

router.post("/emails", async (req, res): Promise<void> => {
  const parsed = SendEmailBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { policyId, suspenseId, recipient, recipientType, subject, body, sentBy } =
    parsed.data;

  let messageId: string | null = null;
  try {
    const result = await sendMail({ to: recipient, subject, body });
    messageId = result.messageId;
  } catch (err) {
    if (err instanceof OutlookNotConnectedError) {
      res.status(503).json({
        error:
          "Microsoft account is not connected. Connect an Outlook / Microsoft 365 account to send email.",
      });
      return;
    }
    req.log.error({ err }, "Failed to send email via Outlook");
    res.status(502).json({ error: "Failed to send email through Microsoft." });
    return;
  }

  const [email] = await db
    .insert(emailsTable)
    .values({
      scope: dataScope(req.identity),
      policyId: policyId ?? null,
      suspenseId: suspenseId ?? null,
      recipient,
      recipientType: recipientType ?? "other",
      subject,
      body,
      sentBy: sentBy ?? null,
      messageId,
    })
    .returning();

  res.status(201).json(SendEmailResponse.parse(serialize(email)));
});

export default router;
