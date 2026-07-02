import { Router, type IRouter } from "express";
import { eq, desc } from "drizzle-orm";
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
  createdAt: r.createdAt.toISOString(),
});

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

  const existing = await db
    .select()
    .from(customerLinksTable)
    .where(eq(customerLinksTable.clerkUserId, parsed.data.clerkUserId));
  if (existing.some((l) => l.clientKey === clientKey)) {
    res
      .status(400)
      .json({ error: "This customer already has access to that client" });
    return;
  }

  const [link] = await db
    .insert(customerLinksTable)
    .values({
      clerkUserId: parsed.data.clerkUserId,
      clientKey,
      clientName,
      grantedBy: req.identity?.userId ?? null,
    })
    .returning();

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
