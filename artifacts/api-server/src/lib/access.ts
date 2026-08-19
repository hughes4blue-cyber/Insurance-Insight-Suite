import type { Request, Response, NextFunction } from "express";
import { getAuth, clerkClient } from "@clerk/express";
import { and, eq, isNull } from "drizzle-orm";
import { db, customerLinksTable, normalizeClientNameKey } from "@workspace/db";
import { isDemoModeEnabled } from "./demo-seed";

export type Role =
  | "executive"
  | "management"
  | "agent"
  | "customer"
  | "machine";

export interface LinkedClient {
  clientKey: string;
  clientName: string;
}

export interface Identity {
  role: Role;
  demoMode: boolean;
  userId: string | null;
  email: string | null;
  agentName: string | null;
  clients: LinkedClient[];
}

const STAFF_ROLES = new Set<Role>(["executive", "management", "agent"]);
const AFFINITY_DOMAIN = "@affinityrisk.com";

// Bootstrap executives: emails listed here always resolve to executive so the
// agency is never locked out of role management. Every other verified
// @affinityrisk.com user defaults to the least-privileged staff role (agent)
// until an executive assigns an explicit role via the role management screen.
const EXECUTIVE_EMAILS = new Set(
  (process.env.EXECUTIVE_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean),
);

const DEMO_IDENTITY: Identity = {
  role: "executive",
  demoMode: true,
  userId: null,
  email: null,
  agentName: null,
  clients: [],
};

const MACHINE_IDENTITY: Identity = {
  role: "machine",
  demoMode: false,
  userId: null,
  email: null,
  agentName: null,
  clients: [],
};

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      identity?: Identity;
    }
  }
}

interface CachedUser {
  email: string | null;
  metaRole: string | null;
  agentName: string | null;
  expires: number;
}

const USER_TTL_MS = 30_000;
const userCache = new Map<string, CachedUser>();

async function fetchUser(userId: string): Promise<CachedUser> {
  const cached = userCache.get(userId);
  if (cached && cached.expires > Date.now()) return cached;

  const user = await clerkClient.users.getUser(userId);
  const primary = user.emailAddresses.find(
    (e) => e.id === user.primaryEmailAddressId,
  );
  const email =
    primary && primary.verification?.status === "verified"
      ? primary.emailAddress.toLowerCase()
      : null;
  const meta = user.publicMetadata as Record<string, unknown> | undefined;
  const metaRole =
    typeof meta?.role === "string" ? (meta.role as string) : null;
  const agentName =
    typeof meta?.agentName === "string" ? (meta.agentName as string) : null;

  const resolved: CachedUser = {
    email,
    metaRole,
    agentName,
    expires: Date.now() + USER_TTL_MS,
  };
  userCache.set(userId, resolved);
  return resolved;
}

export const isAffinityEmail = (email: string | null): boolean =>
  !!email && email.endsWith(AFFINITY_DOMAIN);

/**
 * Effective staff role for a verified @affinityrisk.com user. Bootstrap
 * executives always remain executives, even if stale Clerk metadata contains a
 * lower role; otherwise valid publicMetadata.role wins and everyone else
 * defaults to agent (least privilege).
 */
export function effectiveStaffRole(
  email: string | null,
  metaRole: string | null,
  bootstrapEmails: ReadonlySet<string> = EXECUTIVE_EMAILS,
): Extract<Role, "executive" | "management" | "agent"> {
  if (email && bootstrapEmails.has(email)) return "executive";
  if (metaRole && STAFF_ROLES.has(metaRole as Role)) {
    return metaRole as "executive" | "management" | "agent";
  }
  return "agent";
}

/**
 * Claim any pending customer invites (rows with a null clerkUserId) whose email
 * matches the signing-in user, binding them to this Clerk user id. This is how
 * an invite created before the customer signed up becomes an active access
 * grant automatically. Emails are stored lowercased. If the user already has an
 * active link for the same client, the redundant pending row is dropped to
 * avoid violating the (clerkUserId, clientKey) unique index.
 */
async function claimPendingInvites(userId: string, email: string): Promise<void> {
  const pending = await db
    .select()
    .from(customerLinksTable)
    .where(
      and(
        eq(customerLinksTable.scope, "live"),
        isNull(customerLinksTable.clerkUserId),
        eq(customerLinksTable.email, email),
      ),
    );
  if (pending.length === 0) return;

  const existing = await db
    .select({ clientKey: customerLinksTable.clientKey })
    .from(customerLinksTable)
    .where(
      and(
        eq(customerLinksTable.scope, "live"),
        eq(customerLinksTable.clerkUserId, userId),
      ),
    );
  const activeKeys = new Set(existing.map((r) => r.clientKey));

  for (const invite of pending) {
    if (activeKeys.has(invite.clientKey)) {
      await db
        .delete(customerLinksTable)
        .where(eq(customerLinksTable.id, invite.id));
    } else {
      await db
        .update(customerLinksTable)
        .set({ clerkUserId: userId })
        .where(eq(customerLinksTable.id, invite.id));
      activeKeys.add(invite.clientKey);
    }
  }
}

async function resolveIdentity(userId: string): Promise<Identity> {
  const { email, metaRole, agentName } = await fetchUser(userId);
  const role: Role = isAffinityEmail(email)
    ? effectiveStaffRole(email, metaRole)
    : "customer";

  let clients: LinkedClient[] = [];
  if (role === "customer") {
    if (email) await claimPendingInvites(userId, email);
    const links = await db
      .select()
      .from(customerLinksTable)
      .where(
        and(
          eq(customerLinksTable.scope, "live"),
          eq(customerLinksTable.clerkUserId, userId),
        ),
      );
    clients = links.map((l) => ({
      clientKey: l.clientKey,
      clientName: l.clientName,
    }));
  }

  return {
    role,
    demoMode: false,
    userId,
    email,
    agentName,
    clients,
  };
}

/**
 * Resolves the caller's identity onto req.identity. In demo mode no session is
 * required and a full-access demo executive identity is used. In live mode a
 * Clerk session is required (401 otherwise) and the effective role + data
 * bindings are computed from the verified Clerk user. Trusted machine ingest
 * (set by machineIngestGuard) bypasses with a machine identity.
 */
export async function attachIdentity(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (req.machineClient) {
      req.identity = MACHINE_IDENTITY;
      next();
      return;
    }
    // A signed-in user can opt out of demo mode for their own session by
    // sending `x-affinity-live: 1` (set client-side after they choose "Sign
    // In" from the demo shell). When present, skip the demo short-circuit and
    // require a real Clerk session, so that user gets their true role/scoping
    // while demo mode stays on globally for everyone else.
    const liveOverride = req.get("x-affinity-live") === "1";
    if (isDemoModeEnabled() && !liveOverride) {
      req.identity = DEMO_IDENTITY;
      next();
      return;
    }

    const auth = getAuth(req);
    const userId =
      (auth?.sessionClaims?.userId as string | undefined) || auth?.userId;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    req.userId = userId;
    req.identity = await resolveIdentity(userId);
    next();
  } catch (err) {
    next(err);
  }
}

export const isStaff = (id?: Identity): boolean =>
  !!id && (STAFF_ROLES.has(id.role) || id.role === "machine");
export const isManagement = (id?: Identity): boolean =>
  !!id && (id.role === "executive" || id.role === "management");
export const isExecutive = (id?: Identity): boolean =>
  !!id && id.role === "executive";
export const isAgent = (id?: Identity): boolean => !!id && id.role === "agent";
export const isCustomer = (id?: Identity): boolean =>
  !!id && id.role === "customer";

/**
 * Data partition for the caller. Demo mode is a fully isolated sandbox: demo
 * identities only ever read and write rows tagged scope="demo"; every real
 * (live) caller — staff, customers, and machine ingest — operates on
 * scope="live". Every query against a tenant table MUST filter by this and
 * every insert MUST stamp it, or demo and real client data would bleed
 * together in the shared database.
 */
export type DataScope = "demo" | "live";
export const dataScope = (id?: Identity): DataScope =>
  id?.demoMode ? "demo" : "live";

/** Router guard: any staff role (blocks customers). */
export function requireStaff(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (isStaff(req.identity)) next();
  else res.status(403).json({ error: "Forbidden" });
}

/** Router guard: executive or management only. */
export function requireManagement(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (isManagement(req.identity)) next();
  else res.status(403).json({ error: "Forbidden" });
}

const clientKeySet = (id: Identity): Set<string> =>
  new Set(id.clients.map((c) => c.clientKey));

/** Whether the identity may view a given policy-like row. */
export function canAccessPolicy(
  id: Identity | undefined,
  policy: { clientName: string; agent?: string | null },
): boolean {
  if (!id) return false;
  if (isManagement(id) || id.role === "machine") return true;
  if (isAgent(id)) {
    return !!id.agentName && policy.agent === id.agentName;
  }
  if (isCustomer(id)) {
    return clientKeySet(id).has(normalizeClientNameKey(policy.clientName));
  }
  return false;
}

/** Post-read scoping for policy lists. */
export function scopePolicies<T extends { clientName: string; agent?: string | null }>(
  id: Identity | undefined,
  rows: T[],
): T[] {
  if (!id) return [];
  if (isManagement(id)) return rows;
  if (isAgent(id)) {
    if (!id.agentName) return [];
    return rows.filter((r) => r.agent === id.agentName);
  }
  if (isCustomer(id)) {
    const keys = clientKeySet(id);
    return rows.filter((r) => keys.has(normalizeClientNameKey(r.clientName)));
  }
  return [];
}

/** Post-read scoping for lead lists (agents see only their book). */
export function scopeLeads<T extends { agentName?: string | null }>(
  id: Identity | undefined,
  rows: T[],
): T[] {
  if (!id) return [];
  if (isManagement(id) || id.role === "machine") return rows;
  if (isAgent(id)) {
    if (!id.agentName) return [];
    return rows.filter((r) => r.agentName === id.agentName);
  }
  return [];
}

/** Post-read scoping for suspense lists (agents see only their own). */
export function scopeSuspenses<T extends { agentName?: string | null }>(
  id: Identity | undefined,
  rows: T[],
): T[] {
  if (!id) return [];
  if (isManagement(id)) return rows;
  if (isAgent(id)) {
    if (!id.agentName) return [];
    return rows.filter((r) => r.agentName === id.agentName);
  }
  return [];
}

/** Invalidate a cached Clerk user (e.g. after a role change). */
export function invalidateUser(userId: string): void {
  userCache.delete(userId);
}
