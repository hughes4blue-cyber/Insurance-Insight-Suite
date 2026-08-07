import { Router, type IRouter } from "express";
import { eq, or, and, desc } from "drizzle-orm";
import { clerkClient } from "@clerk/express";
import {
  db,
  customerLinksTable,
  cleanClientName,
  normalizeClientNameKey,
} from "@workspace/db";
import {
  ListCustomerLinksResponse,
  CreateCustomerLinkBody,
  CreateCustomerLinkResponse,
  DeleteCustomerLinkParams,
  UpdateCustomerLinkEmailParams,
  UpdateCustomerLinkEmailBody,
  UpdateCustomerLinkEmailResponse,
  ResendCustomerLinkParams,
  ResendCustomerLinkResponse,
  ListStaffResponse,
  SetStaffRoleParams,
  SetStaffRoleBody,
  SetStaffRoleResponse,
} from "@workspace/api-zod";
import {
  requireManagement,
  isExecutive,
  isAffinityEmail,
  effectiveStaffRole,
  invalidateUser,
  dataScope,
} from "../lib/access";
import { sendMail } from "../lib/outlook";
import type { Request } from "express";

const router: IRouter = Router();

/**
 * Best-effort base URL of the app as reached by the browser. The API server
 * sits behind the same shared proxy/host as the CRM, so the incoming request
 * host is the customer-facing origin. Falls back to the first REPLIT_DOMAINS
 * entry when the host header is unavailable.
 */
function appBaseUrl(req: Request): string {
  const host = req.get("host");
  if (host) return `${req.protocol}://${host}`;
  const domain = (process.env.REPLIT_DOMAINS ?? "")
    .split(",")
    .map((d) => d.trim())
    .filter(Boolean)[0];
  return domain ? `https://${domain}` : "";
}

/**
 * Email a pending-invite recipient a link to sign up for the portal. On
 * successful sign-up (with this same email) the existing claim-on-sign-in logic
 * binds the invite automatically. Throws if the send fails so the caller can
 * surface the failure to staff rather than swallowing it.
 */
async function sendInviteEmail(req: Request, params: {
  email: string;
  clientName: string;
}): Promise<void> {
  const signUpUrl = `${appBaseUrl(req)}/sign-up`;
  const subject = "You've been invited to the Affinity Risk client portal";
  const body = [
    `Hello,`,
    ``,
    `Affinity Risk has given you access to the client portal for ${params.clientName}.`,
    `Through the portal you can view your policies and certificates of insurance.`,
    ``,
    `To get started, create your account using this email address (${params.email}):`,
    signUpUrl,
    ``,
    `Once you sign up, your access is applied automatically — no further steps needed.`,
    ``,
    `If you weren't expecting this invitation, you can safely ignore this email.`,
    ``,
    `— Affinity Risk`,
  ].join("\n");

  await sendMail({ to: params.email, subject, body });
}

// All access-management routes are executive/management only.
router.use(requireManagement);

type LinkRow = typeof customerLinksTable.$inferSelect;
const serializeLink = (r: LinkRow) => ({
  ...r,
  status: r.clerkUserId ? ("active" as const) : ("pending" as const),
  createdAt: r.createdAt.toISOString(),
  lastSentAt: r.lastSentAt ? r.lastSentAt.toISOString() : null,
});

/**
 * Find the Clerk user id that owns a *verified* copy of the given email, if
 * one exists. Returns null when no Clerk account has verified that email (no
 * account yet, or the address is present but unverified) — in that case the
 * grant is recorded as a pending invite and claimed on first sign-in once the
 * email is verified. Requiring verification prevents granting live access to
 * data before the invitee has proven they own the address.
 */
async function findClerkUserIdByEmail(email: string): Promise<string | null> {
  const list = await clerkClient.users.getUserList({
    emailAddress: [email],
    limit: 10,
  });
  const users = (list.data ?? list) as unknown as ClerkUserLike[];
  for (const u of users) {
    const match = u.emailAddresses.find(
      (e) => e.emailAddress.toLowerCase() === email,
    );
    if (match && match.verification?.status === "verified") return u.id;
  }
  return null;
}

/** Postgres unique-constraint violation (SQLSTATE 23505), possibly wrapped. */
function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code === "23505" || e?.cause?.code === "23505";
}

router.get("/customer-links", async (req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(customerLinksTable)
    .where(eq(customerLinksTable.scope, dataScope(req.identity)))
    .orderBy(desc(customerLinksTable.createdAt));
  res.json(ListCustomerLinksResponse.parse(rows.map(serializeLink)));
});

router.post("/customer-links", async (req, res): Promise<void> => {
  const parsed = CreateCustomerLinkBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const clientName = cleanClientName(parsed.data.clientName);
  const clientKey = normalizeClientNameKey(clientName);
  if (!clientKey) {
    res.status(400).json({ error: "Client name is required" });
    return;
  }

  const email = parsed.data.email.trim().toLowerCase();
  if (!email) {
    res.status(400).json({ error: "Email is required" });
    return;
  }

  // Match an existing Clerk account with a verified copy of this email so the
  // grant is active immediately; otherwise record a pending invite claimed on
  // first sign-in.
  const clerkUserId = await findClerkUserIdByEmail(email);

  // Dedup by clientKey against any existing grant reachable via this email OR
  // the matched Clerk account. Checking clerkUserId too covers legacy rows that
  // predate the email column, which would otherwise collide with the
  // (clerkUserId, clientKey) unique index and surface as a 500.
  const existing = await db
    .select()
    .from(customerLinksTable)
    .where(
      and(
        eq(customerLinksTable.scope, dataScope(req.identity)),
        clerkUserId
          ? or(
              eq(customerLinksTable.email, email),
              eq(customerLinksTable.clerkUserId, clerkUserId),
            )
          : eq(customerLinksTable.email, email),
      ),
    );
  if (existing.some((l) => l.clientKey === clientKey)) {
    res
      .status(400)
      .json({ error: "This customer already has access to that client" });
    return;
  }

  let link: LinkRow | undefined;
  try {
    [link] = await db
      .insert(customerLinksTable)
      .values({
        scope: dataScope(req.identity),
        clerkUserId,
        email,
        clientKey,
        clientName,
        grantedBy: req.identity?.userId ?? null,
      })
      .returning();
  } catch (err) {
    // Race or legacy data hit a unique index — return a controlled 400 instead
    // of a 500.
    if (isUniqueViolation(err)) {
      res
        .status(400)
        .json({ error: "This customer already has access to that client" });
      return;
    }
    throw err;
  }

  if (!link) {
    res.status(500).json({ error: "Failed to create access grant" });
    return;
  }

  // For a pending invite (no Clerk account yet), email the customer a sign-up
  // link so they can self-onboard. The invite row is already recorded, so a
  // send failure must NOT lose the grant — instead we report the delivery
  // outcome to staff via inviteEmailStatus rather than swallowing it.
  let inviteEmailStatus: "sent" | "failed" | null = null;
  if (!clerkUserId) {
    try {
      await sendInviteEmail(req, { email, clientName });
      inviteEmailStatus = "sent";
      // Record when the invite email went out so staff can see "last sent"
      // on the pending row. Best-effort: the send already succeeded.
      const [stamped] = await db
        .update(customerLinksTable)
        .set({ lastSentAt: new Date() })
        .where(eq(customerLinksTable.id, link.id))
        .returning();
      if (stamped) link = stamped;
    } catch (err) {
      req.log.error({ err }, "Failed to send customer invitation email");
      inviteEmailStatus = "failed";
    }
  }

  res
    .status(201)
    .json(
      CreateCustomerLinkResponse.parse({
        ...serializeLink(link),
        inviteEmailStatus,
      }),
    );
});

router.patch("/customer-links/:id", async (req, res): Promise<void> => {
  const params = UpdateCustomerLinkEmailParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const parsed = UpdateCustomerLinkEmailBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const email = parsed.data.email.trim().toLowerCase();
  if (!email) {
    res.status(400).json({ error: "Email is required" });
    return;
  }

  const [existing] = await db
    .select()
    .from(customerLinksTable)
    .where(
      and(
        eq(customerLinksTable.scope, dataScope(req.identity)),
        eq(customerLinksTable.id, params.data.id),
      ),
    );
  if (!existing) {
    res.status(404).json({ error: "Access grant not found" });
    return;
  }

  // Editing the email is only meaningful before the invite is claimed; an
  // active grant is already bound to a real Clerk account, so its address is
  // fixed.
  if (existing.clerkUserId) {
    res
      .status(400)
      .json({ error: "This customer has already claimed their invite" });
    return;
  }

  // Re-check whether the corrected address belongs to a verified Clerk account
  // so a fixed typo can activate the grant immediately instead of staying
  // pending.
  const clerkUserId = await findClerkUserIdByEmail(email);

  // Guard against colliding with another grant for the same client, reachable
  // via the new email or the matched Clerk account.
  const dupes = await db
    .select()
    .from(customerLinksTable)
    .where(
      and(
        eq(customerLinksTable.scope, dataScope(req.identity)),
        clerkUserId
          ? or(
              eq(customerLinksTable.email, email),
              eq(customerLinksTable.clerkUserId, clerkUserId),
            )
          : eq(customerLinksTable.email, email),
      ),
    );
  if (
    dupes.some(
      (l) => l.id !== existing.id && l.clientKey === existing.clientKey,
    )
  ) {
    res
      .status(400)
      .json({ error: "This customer already has access to that client" });
    return;
  }

  let link: LinkRow | undefined;
  try {
    [link] = await db
      .update(customerLinksTable)
      .set({ email, clerkUserId })
      .where(eq(customerLinksTable.id, existing.id))
      .returning();
  } catch (err) {
    if (isUniqueViolation(err)) {
      res
        .status(400)
        .json({ error: "This customer already has access to that client" });
      return;
    }
    throw err;
  }

  if (!link) {
    res.status(404).json({ error: "Access grant not found" });
    return;
  }

  res.json(UpdateCustomerLinkEmailResponse.parse(serializeLink(link)));
});

router.post("/customer-links/:id/resend", async (req, res): Promise<void> => {
  const params = ResendCustomerLinkParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [existing] = await db
    .select()
    .from(customerLinksTable)
    .where(
      and(
        eq(customerLinksTable.scope, dataScope(req.identity)),
        eq(customerLinksTable.id, params.data.id),
      ),
    );
  if (!existing) {
    res.status(404).json({ error: "Access grant not found" });
    return;
  }

  // Only pending invites can be resent; an active grant needs no invitation.
  if (existing.clerkUserId) {
    res
      .status(400)
      .json({ error: "This customer has already claimed their invite" });
    return;
  }

  // The customer may have created a verified account since the original invite;
  // if so, claim it now so the resend immediately grants access rather than
  // sending a redundant invitation.
  let link = existing;
  const clerkUserId = existing.email
    ? await findClerkUserIdByEmail(existing.email)
    : null;
  if (clerkUserId) {
    const [claimed] = await db
      .update(customerLinksTable)
      .set({ clerkUserId })
      .where(eq(customerLinksTable.id, existing.id))
      .returning();
    if (claimed) link = claimed;
  }

  // Still pending: actually resend the invitation email and record when it
  // went out so staff can see the "last sent" time on the pending row. A send
  // failure surfaces as an error rather than silently stamping a send that
  // never happened.
  if (!clerkUserId && link.email) {
    try {
      await sendInviteEmail(req, {
        email: link.email,
        clientName: link.clientName,
      });
    } catch (err) {
      req.log.error({ err }, "Failed to resend customer invitation email");
      res.status(502).json({ error: "Failed to send the invitation email" });
      return;
    }
    const [stamped] = await db
      .update(customerLinksTable)
      .set({ lastSentAt: new Date() })
      .where(eq(customerLinksTable.id, link.id))
      .returning();
    if (stamped) link = stamped;
  }

  req.log.info(
    { linkId: existing.id, claimed: Boolean(clerkUserId) },
    "customer invite resend requested",
  );

  res.json(ResendCustomerLinkResponse.parse(serializeLink(link)));
});

router.delete("/customer-links/:id", async (req, res): Promise<void> => {
  const params = DeleteCustomerLinkParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  await db
    .delete(customerLinksTable)
    .where(
      and(
        eq(customerLinksTable.scope, dataScope(req.identity)),
        eq(customerLinksTable.id, params.data.id),
      ),
    );

  res.sendStatus(204);
});

interface ClerkUserLike {
  id: string;
  primaryEmailAddressId: string | null;
  emailAddresses: {
    id: string;
    emailAddress: string;
    verification: { status: string | null } | null;
  }[];
  firstName: string | null;
  lastName: string | null;
  publicMetadata: Record<string, unknown>;
}

const verifiedEmail = (u: ClerkUserLike): string | null => {
  const primary = u.emailAddresses.find((e) => e.id === u.primaryEmailAddressId);
  return primary && primary.verification?.status === "verified"
    ? primary.emailAddress.toLowerCase()
    : null;
};

router.get("/staff", async (_req, res): Promise<void> => {
  const list = await clerkClient.users.getUserList({ limit: 200 });
  const users = (list.data ?? list) as unknown as ClerkUserLike[];

  const staff = users
    .map((u) => {
      const email = verifiedEmail(u);
      if (!isAffinityEmail(email)) return null;
      const metaRole =
        typeof u.publicMetadata?.role === "string"
          ? (u.publicMetadata.role as string)
          : null;
      const agentName =
        typeof u.publicMetadata?.agentName === "string"
          ? (u.publicMetadata.agentName as string)
          : null;
      return {
        userId: u.id,
        email,
        firstName: u.firstName,
        lastName: u.lastName,
        role: effectiveStaffRole(email, metaRole),
        agentName,
      };
    })
    .filter((u): u is NonNullable<typeof u> => u !== null);

  res.json(ListStaffResponse.parse(staff));
});

router.patch("/staff/:userId", async (req, res): Promise<void> => {
  const params = SetStaffRoleParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const parsed = SetStaffRoleBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  // Only executives may grant the executive role or modify an existing
  // executive. This blocks a management user from escalating themselves or a
  // peer to executive (server-side broken-access-control protection).
  if (!isExecutive(req.identity)) {
    if (parsed.data.role === "executive") {
      res
        .status(403)
        .json({ error: "Only executives can assign the executive role" });
      return;
    }
    const target = (await clerkClient.users.getUser(
      params.data.userId,
    )) as unknown as ClerkUserLike;
    const targetMetaRole =
      typeof target.publicMetadata?.role === "string"
        ? (target.publicMetadata.role as string)
        : null;
    if (effectiveStaffRole(verifiedEmail(target), targetMetaRole) === "executive") {
      res
        .status(403)
        .json({ error: "Only executives can modify an executive" });
      return;
    }
  }

  const agentName = parsed.data.agentName ?? null;
  const updated = (await clerkClient.users.updateUserMetadata(
    params.data.userId,
    { publicMetadata: { role: parsed.data.role, agentName } },
  )) as unknown as ClerkUserLike;
  invalidateUser(params.data.userId);

  res.json(
    SetStaffRoleResponse.parse({
      userId: updated.id,
      email: verifiedEmail(updated),
      firstName: updated.firstName,
      lastName: updated.lastName,
      role: parsed.data.role,
      agentName,
    }),
  );
});

export default router;
