import { Router, type IRouter } from "express";
import { eq, or, desc } from "drizzle-orm";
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
} from "../lib/access";

const router: IRouter = Router();

// All access-management routes are executive/management only.
router.use(requireManagement);

type LinkRow = typeof customerLinksTable.$inferSelect;
const serializeLink = (r: LinkRow) => ({
  ...r,
  status: r.clerkUserId ? ("active" as const) : ("pending" as const),
  createdAt: r.createdAt.toISOString(),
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

router.get("/customer-links", async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(customerLinksTable)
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
      clerkUserId
        ? or(
            eq(customerLinksTable.email, email),
            eq(customerLinksTable.clerkUserId, clerkUserId),
          )
        : eq(customerLinksTable.email, email),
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

  res.status(201).json(CreateCustomerLinkResponse.parse(serializeLink(link)));
});

router.delete("/customer-links/:id", async (req, res): Promise<void> => {
  const params = DeleteCustomerLinkParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  await db
    .delete(customerLinksTable)
    .where(eq(customerLinksTable.id, params.data.id));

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
