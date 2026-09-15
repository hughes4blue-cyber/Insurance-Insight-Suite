import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  vi,
} from "vitest";
import type { Request } from "express";

/**
 * These tests exercise the real Express router (routes/index.ts) against the
 * real database, with only Clerk mocked. Identity is selected per request via
 * an `x-test-user` header that the mocked `getAuth` turns into a Clerk userId;
 * the mocked `clerkClient` resolves that id to a fake Clerk user. This means
 * the FULL access-control stack runs: attachIdentity resolves the role/bindings
 * exactly as in production, and every per-router guard and scoping filter is
 * applied. Data is seeded with a unique marker and removed in afterAll.
 */

const MARK = "ZZTEST_RBAC";
const AGENT_A = `${MARK}_AGENT_A`;
const AGENT_B = `${MARK}_AGENT_B`;
const CLIENT_A = `${MARK} Insured A`;
const CLIENT_B = `${MARK} Insured B`;

interface FakeClerkUser {
  id: string;
  primaryEmailAddressId: string;
  emailAddresses: {
    id: string;
    emailAddress: string;
    verification: { status: string };
  }[];
  firstName: string | null;
  lastName: string | null;
  publicMetadata: Record<string, unknown>;
}

function makeUser(
  id: string,
  email: string,
  publicMetadata: Record<string, unknown> = {},
): FakeClerkUser {
  return {
    id,
    primaryEmailAddressId: `${id}_email`,
    emailAddresses: [
      {
        id: `${id}_email`,
        emailAddress: email,
        verification: { status: "verified" },
      },
    ],
    firstName: "Test",
    lastName: id,
    publicMetadata,
  };
}

// The test user registry the mocked clerkClient resolves against.
const USERS: Record<string, FakeClerkUser> = {
  u_exec: makeUser("u_exec", "exec@affinityrisk.com", { role: "executive" }),
  u_mgmt: makeUser("u_mgmt", "mgr@affinityrisk.com", { role: "management" }),
  u_agentA: makeUser("u_agentA", "agenta@affinityrisk.com", {
    role: "agent",
    agentName: AGENT_A,
  }),
  u_agentB: makeUser("u_agentB", "agentb@affinityrisk.com", {
    role: "agent",
    agentName: AGENT_B,
  }),
  u_agentNone: makeUser("u_agentNone", "agentn@affinityrisk.com", {
    role: "agent",
  }),
  u_cust1: makeUser("u_cust1", "cust1@example.com"),
  u_cust2: makeUser("u_cust2", "cust2@example.com"),
};

vi.mock("@clerk/express", () => ({
  clerkMiddleware: () => (_req: unknown, _res: unknown, next: () => void) =>
    next(),
  getAuth: (req: Request) => {
    const header = req.headers["x-test-user"];
    const userId = Array.isArray(header) ? header[0] : header;
    return { userId: userId || undefined };
  },
  clerkClient: {
    users: {
      getUser: async (id: string) => {
        const u = USERS[id];
        if (!u) throw new Error(`Unknown test user: ${id}`);
        return u;
      },
      getUserList: async () => ({ data: Object.values(USERS) }),
      updateUserMetadata: async (
        id: string,
        params: { publicMetadata: Record<string, unknown> },
      ) => ({ ...USERS[id], publicMetadata: params.publicMetadata }),
    },
  },
}));

// Imported after vi.mock so the mocked @clerk/express is in effect.
const express = (await import("express")).default;
const router = (await import("../src/routes/index")).default;
const {
  db,
  policiesTable,
  leadsTable,
  suspensesTable,
  customerLinksTable,
  normalizeClientNameKey,
} = await import("@workspace/db");
const request = (await import("supertest")).default;
const { eq, like } = await import("drizzle-orm");

// app.ts normally wires pino-http (which sets req.log). The test app mounts
// only the router, so provide a no-op req.log before the router runs.
const withLog = express();
withLog.use((req, _res, next) => {
  (req as unknown as { log: unknown }).log = {
    info() {},
    warn() {},
    error() {},
    debug() {},
  };
  next();
});
withLog.use(express.json());
withLog.use("/api", router);

const as = (userId: string) => (path: string) =>
  request(withLog).get(path).set("x-test-user", userId);

let policyAId: number;
let policyBId: number;
let leadAId: number;
let leadBId: number;

beforeAll(async () => {
  const [pA] = await db
    .insert(policiesTable)
    .values({
      scope: "live",
      policyNumber: `${MARK}-A`,
      type: "commercial_auto",
      clientName: CLIENT_A,
      channel: "broker",
      clientType: "transportation",
      status: "active",
      agent: AGENT_A,
      expirationDate: "2099-01-01",
    })
    .returning();
  policyAId = pA.id;

  const [pB] = await db
    .insert(policiesTable)
    .values({
      scope: "live",
      policyNumber: `${MARK}-B`,
      type: "commercial_auto",
      clientName: CLIENT_B,
      channel: "retail",
      clientType: "traditional_commercial",
      status: "active",
      agent: AGENT_B,
      expirationDate: "2099-01-01",
    })
    .returning();
  policyBId = pB.id;

  const [lA] = await db
    .insert(leadsTable)
    .values({
      scope: "live",
      companyName: `${MARK} Lead A`,
      channel: "broker",
      clientType: "transportation",
      stage: "new_lead",
      agentName: AGENT_A,
    })
    .returning();
  leadAId = lA.id;

  const [lB] = await db
    .insert(leadsTable)
    .values({
      scope: "live",
      companyName: `${MARK} Lead B`,
      channel: "retail",
      clientType: "traditional_commercial",
      stage: "new_lead",
      agentName: AGENT_B,
    })
    .returning();
  leadBId = lB.id;

  await db.insert(suspensesTable).values([
    {
      scope: "live",
      policyId: policyAId,
      agentName: AGENT_A,
      milestone: "info_90",
      title: `${MARK} suspense A`,
      dueDate: "2098-10-01",
      status: "open",
    },
    {
      scope: "live",
      policyId: policyBId,
      agentName: AGENT_B,
      milestone: "info_90",
      title: `${MARK} suspense B`,
      dueDate: "2098-10-01",
      status: "open",
    },
  ]);

  await db.insert(customerLinksTable).values({
    scope: "live",
    clerkUserId: "u_cust1",
    clientKey: normalizeClientNameKey(CLIENT_A),
    clientName: CLIENT_A,
  });
  await db.insert(customerLinksTable).values({
    scope: "live",
    clerkUserId: "u_cust2",
    clientKey: normalizeClientNameKey(CLIENT_B),
    clientName: CLIENT_B,
  });
});

afterAll(async () => {
  await db.delete(suspensesTable).where(like(suspensesTable.title, `${MARK}%`));
  await db.delete(policiesTable).where(like(policiesTable.policyNumber, `${MARK}%`));
  await db.delete(leadsTable).where(like(leadsTable.companyName, `${MARK}%`));
  await db
    .delete(customerLinksTable)
    .where(eq(customerLinksTable.clientName, CLIENT_A));
  await db
    .delete(customerLinksTable)
    .where(eq(customerLinksTable.clientName, CLIENT_B));
});

describe("agents are scoped to their own book of business", () => {
  it("an agent sees only their own policies, never another agent's", async () => {
    const res = await as("u_agentA")("/api/policies");
    expect(res.status).toBe(200);
    const ids = res.body.map((p: { id: number }) => p.id);
    expect(ids).toContain(policyAId);
    expect(ids).not.toContain(policyBId);
    expect(
      res.body.every((p: { agent: string }) => p.agent === AGENT_A),
    ).toBe(true);
  });

  it("an agent sees only their own leads", async () => {
    const res = await as("u_agentA")("/api/leads");
    expect(res.status).toBe(200);
    const ids = res.body.map((l: { id: number }) => l.id);
    expect(ids).toContain(leadAId);
    expect(ids).not.toContain(leadBId);
    expect(
      res.body.every((l: { agentName: string }) => l.agentName === AGENT_A),
    ).toBe(true);
  });

  it("an agent sees only their own suspenses", async () => {
    const res = await as("u_agentA")("/api/suspenses");
    expect(res.status).toBe(200);
    expect(
      res.body.every(
        (s: { agentName: string }) => s.agentName === AGENT_A,
      ),
    ).toBe(true);
    expect(
      res.body.some((s: { title: string }) => s.title === `${MARK} suspense B`),
    ).toBe(false);
  });

  it("an agent cannot fetch another agent's policy detail (404)", async () => {
    const res = await as("u_agentB")(`/api/policies/${policyAId}`);
    expect(res.status).toBe(404);
  });

  it("an agent cannot override scoping via ?agentName query", async () => {
    const res = await as("u_agentA")(
      `/api/suspenses?agentName=${encodeURIComponent(AGENT_B)}`,
    );
    expect(res.status).toBe(200);
    // Query override is ignored; agent stays locked to their own book.
    expect(
      res.body.every(
        (s: { agentName: string }) => s.agentName === AGENT_A,
      ),
    ).toBe(true);
  });

  it("an agent with no agentName sees nothing (NO_MATCH sentinel)", async () => {
    const policies = await as("u_agentNone")("/api/policies");
    expect(policies.status).toBe(200);
    expect(policies.body).toEqual([]);

    const leads = await as("u_agentNone")("/api/leads");
    expect(leads.status).toBe(200);
    expect(leads.body).toEqual([]);

    const suspenses = await as("u_agentNone")("/api/suspenses");
    expect(suspenses.status).toBe(200);
    expect(suspenses.body).toEqual([]);
  });
});

describe("customers see only their own linked policies", () => {
  it("a customer sees only policies for the clients they are linked to", async () => {
    const res = await as("u_cust1")("/api/portal/policies");
    expect(res.status).toBe(200);
    const ids = res.body.map((p: { id: number }) => p.id);
    expect(ids).toContain(policyAId);
    expect(ids).not.toContain(policyBId);
    expect(
      res.body.every(
        (p: { clientName: string }) =>
          normalizeClientNameKey(p.clientName) ===
          normalizeClientNameKey(CLIENT_A),
      ),
    ).toBe(true);
  });

  it("a different customer sees only their own linked client", async () => {
    const res = await as("u_cust2")("/api/portal/policies");
    expect(res.status).toBe(200);
    const ids = res.body.map((p: { id: number }) => p.id);
    expect(ids).toContain(policyBId);
    expect(ids).not.toContain(policyAId);
  });

  it("a customer can read the document list for their own policy", async () => {
    const res = await as("u_cust1")(`/api/policies/${policyAId}/documents`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it("a customer can fetch the COI for their own policy", async () => {
    const res = await as("u_cust1")(`/api/policies/${policyAId}/coi.pdf`);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("application/pdf");
  });

  it("a customer cannot read documents for a policy they are not linked to (404)", async () => {
    const res = await as("u_cust1")(`/api/policies/${policyBId}/documents`);
    expect(res.status).toBe(404);
  });

  it("a customer cannot fetch the COI for an unlinked policy (404)", async () => {
    const res = await as("u_cust1")(`/api/policies/${policyBId}/coi.pdf`);
    expect(res.status).toBe(404);
  });

  it("a customer cannot download a document from an unlinked policy (404)", async () => {
    const res = await as("u_cust1")(
      `/api/policies/${policyBId}/documents/999999/download`,
    );
    expect(res.status).toBe(404);
  });
});

describe("customers are blocked from every staff router", () => {
  const staffRoutes = [
    "/api/carriers",
    "/api/dashboard/executive",
    "/api/dashboard/employee",
    "/api/suspenses",
    "/api/settings/colors",
    "/api/customer-links",
    "/api/staff",
    "/api/storage/objects/some-object",
  ];

  for (const route of staffRoutes) {
    it(`returns 403 for a customer hitting ${route}`, async () => {
      const res = await as("u_cust1")(route);
      expect(res.status).toBe(403);
    });
  }
});

describe("management-only routes reject agents", () => {
  const managementRoutes = [
    "/api/dashboard/executive",
    "/api/dashboard/revenue",
    "/api/brokers",
    "/api/revenue-transactions",
    "/api/customer-links",
    "/api/staff",
    "/api/storage/objects/some-object",
  ];

  for (const route of managementRoutes) {
    it(`returns 403 for an agent hitting ${route}`, async () => {
      const res = await as("u_agentA")(route);
      expect(res.status).toBe(403);
    });
  }

  it("allows management to read the executive dashboard", async () => {
    const res = await as("u_mgmt")("/api/dashboard/executive");
    expect(res.status).toBe(200);
  });

  it("allows management to list customer links", async () => {
    const res = await as("u_mgmt")("/api/customer-links");
    expect(res.status).toBe(200);
  });

  it("allows management to read revenue reporting", async () => {
    expect((await as("u_mgmt")("/api/dashboard/revenue")).status).toBe(200);
    expect((await as("u_mgmt")("/api/brokers")).status).toBe(200);
    expect((await as("u_mgmt")("/api/revenue-transactions")).status).toBe(200);
  });
});

describe("only executives can grant or modify the executive role", () => {
  const patch = (userId: string, targetId: string) =>
    request(withLog)
      .patch(`/api/staff/${targetId}`)
      .set("x-test-user", userId);

  it("management cannot assign the executive role", async () => {
    const res = await patch("u_mgmt", "u_agentA").send({
      role: "executive",
      agentName: null,
    });
    expect(res.status).toBe(403);
  });

  it("management cannot modify an existing executive", async () => {
    const res = await patch("u_mgmt", "u_exec").send({
      role: "management",
      agentName: null,
    });
    expect(res.status).toBe(403);
  });

  it("an executive can change a staff member's role", async () => {
    const res = await patch("u_exec", "u_agentA").send({
      role: "management",
      agentName: null,
    });
    expect(res.status).toBe(200);
    expect(res.body.role).toBe("management");
  });

  it("an agent cannot reach the role-management endpoint at all", async () => {
    const res = await patch("u_agentA", "u_agentB").send({
      role: "agent",
      agentName: AGENT_B,
    });
    expect(res.status).toBe(403);
  });
});

describe("unauthenticated requests are rejected", () => {
  it("returns 401 when no session is present", async () => {
    const res = await request(withLog).get("/api/policies");
    expect(res.status).toBe(401);
  });
});
