import { describe, it, expect, vi } from "vitest";
import type { Request, Response, NextFunction } from "express";
import { normalizeClientNameKey } from "@workspace/db";
import {
  type Identity,
  type Role,
  scopePolicies,
  scopeLeads,
  scopeSuspenses,
  canAccessPolicy,
  requireStaff,
  requireManagement,
  isStaff,
  isManagement,
  isExecutive,
  isAgent,
  isCustomer,
  effectiveStaffRole,
} from "./access";

/** Build a minimal Identity for a given role with optional bindings. */
function identity(
  role: Role,
  opts: { agentName?: string | null; clients?: string[] } = {},
): Identity {
  return {
    role,
    demoMode: false,
    userId: role === "machine" ? null : `user_${role}`,
    email: null,
    agentName: opts.agentName ?? null,
    clients: (opts.clients ?? []).map((clientName) => ({
      clientName,
      clientKey: normalizeClientNameKey(clientName),
    })),
  };
}

const POLICIES = [
  { id: 1, clientName: "Acme Trucking", agent: "Alice" },
  { id: 2, clientName: "Beta Logistics", agent: "Bob" },
  { id: 3, clientName: "acme  trucking", agent: "Alice" }, // same insured, messy name
];

const LEADS = [
  { id: 1, agentName: "Alice" },
  { id: 2, agentName: "Bob" },
  { id: 3, agentName: null },
];

const SUSPENSES = [
  { id: 1, agentName: "Alice" },
  { id: 2, agentName: "Bob" },
];

describe("role helpers", () => {
  it("classifies each role", () => {
    expect(isExecutive(identity("executive"))).toBe(true);
    expect(isManagement(identity("executive"))).toBe(true);
    expect(isManagement(identity("management"))).toBe(true);
    expect(isManagement(identity("agent"))).toBe(false);
    expect(isAgent(identity("agent"))).toBe(true);
    expect(isCustomer(identity("customer"))).toBe(true);
    expect(isStaff(identity("agent"))).toBe(true);
    expect(isStaff(identity("customer"))).toBe(false);
    expect(isStaff(identity("machine"))).toBe(true);
  });

  it("treats undefined identity as no access", () => {
    expect(isStaff(undefined)).toBe(false);
    expect(isManagement(undefined)).toBe(false);
    expect(isCustomer(undefined)).toBe(false);
  });
});

describe("effectiveStaffRole", () => {
  const bootstrapEmails = new Set(["owner@affinityrisk.com"]);

  it("keeps a bootstrap executive as executive despite stale lower-role metadata", () => {
    expect(
      effectiveStaffRole(
        "owner@affinityrisk.com",
        "agent",
        bootstrapEmails,
      ),
    ).toBe("executive");
    expect(
      effectiveStaffRole(
        "owner@affinityrisk.com",
        "management",
        bootstrapEmails,
      ),
    ).toBe("executive");
  });

  it("uses valid metadata for non-bootstrap staff", () => {
    expect(
      effectiveStaffRole(
        "manager@affinityrisk.com",
        "management",
        bootstrapEmails,
      ),
    ).toBe("management");
  });

  it("defaults non-bootstrap staff without valid metadata to agent", () => {
    expect(
      effectiveStaffRole(
        "staff@affinityrisk.com",
        "invalid",
        bootstrapEmails,
      ),
    ).toBe("agent");
  });
});

describe("scopePolicies", () => {
  it("management and executive see every policy", () => {
    expect(scopePolicies(identity("management"), POLICIES)).toHaveLength(3);
    expect(scopePolicies(identity("executive"), POLICIES)).toHaveLength(3);
  });

  it("an agent sees only policies for their own agentName", () => {
    const rows = scopePolicies(
      identity("agent", { agentName: "Alice" }),
      POLICIES,
    );
    expect(rows.map((r) => r.id)).toEqual([1, 3]);
    expect(rows.every((r) => r.agent === "Alice")).toBe(true);
  });

  it("an agent never sees another agent's policies", () => {
    const rows = scopePolicies(
      identity("agent", { agentName: "Bob" }),
      POLICIES,
    );
    expect(rows.map((r) => r.id)).toEqual([2]);
  });

  it("an agent with no agentName sees nothing (NO_MATCH behavior)", () => {
    expect(scopePolicies(identity("agent"), POLICIES)).toEqual([]);
  });

  it("a customer sees only policies for their linked clients (normalized)", () => {
    const rows = scopePolicies(
      identity("customer", { clients: ["Acme Trucking"] }),
      POLICIES,
    );
    // matches both the clean and the messy spelling of the same insured
    expect(rows.map((r) => r.id)).toEqual([1, 3]);
  });

  it("a customer never sees an unlinked client's policies", () => {
    const rows = scopePolicies(
      identity("customer", { clients: ["Acme Trucking"] }),
      POLICIES,
    );
    expect(rows.some((r) => r.clientName === "Beta Logistics")).toBe(false);
  });

  it("an unknown/undefined identity sees nothing", () => {
    expect(scopePolicies(undefined, POLICIES)).toEqual([]);
  });
});

describe("scopeLeads", () => {
  it("management sees all leads; machine sees all leads", () => {
    expect(scopeLeads(identity("management"), LEADS)).toHaveLength(3);
    expect(scopeLeads(identity("machine"), LEADS)).toHaveLength(3);
  });

  it("an agent sees only their own leads and never another agent's", () => {
    const rows = scopeLeads(identity("agent", { agentName: "Alice" }), LEADS);
    expect(rows.map((r) => r.id)).toEqual([1]);
  });

  it("an agent with no agentName sees no leads", () => {
    expect(scopeLeads(identity("agent"), LEADS)).toEqual([]);
  });

  it("a customer sees no leads", () => {
    expect(scopeLeads(identity("customer"), LEADS)).toEqual([]);
  });
});

describe("scopeSuspenses", () => {
  it("management sees all suspenses", () => {
    expect(scopeSuspenses(identity("management"), SUSPENSES)).toHaveLength(2);
  });

  it("an agent sees only their own suspenses", () => {
    const rows = scopeSuspenses(
      identity("agent", { agentName: "Bob" }),
      SUSPENSES,
    );
    expect(rows.map((r) => r.id)).toEqual([2]);
  });

  it("an agent with no agentName sees no suspenses", () => {
    expect(scopeSuspenses(identity("agent"), SUSPENSES)).toEqual([]);
  });

  it("a customer sees no suspenses", () => {
    expect(scopeSuspenses(identity("customer"), SUSPENSES)).toEqual([]);
  });
});

describe("canAccessPolicy", () => {
  const acme = { clientName: "Acme Trucking", agent: "Alice" };
  const beta = { clientName: "Beta Logistics", agent: "Bob" };

  it("management and machine can access any policy", () => {
    expect(canAccessPolicy(identity("management"), beta)).toBe(true);
    expect(canAccessPolicy(identity("machine"), beta)).toBe(true);
  });

  it("an agent can access only their own policy", () => {
    expect(
      canAccessPolicy(identity("agent", { agentName: "Alice" }), acme),
    ).toBe(true);
    expect(
      canAccessPolicy(identity("agent", { agentName: "Alice" }), beta),
    ).toBe(false);
  });

  it("an agent with no agentName cannot access any policy", () => {
    expect(canAccessPolicy(identity("agent"), acme)).toBe(false);
  });

  it("a customer can access only a linked client's policy", () => {
    const cust = identity("customer", { clients: ["Acme Trucking"] });
    expect(canAccessPolicy(cust, acme)).toBe(true);
    expect(canAccessPolicy(cust, beta)).toBe(false);
  });

  it("undefined identity cannot access any policy", () => {
    expect(canAccessPolicy(undefined, acme)).toBe(false);
  });
});

/** Minimal Express req/res/next stubs for middleware guards. */
function guardHarness(id: Identity | undefined) {
  const req = { identity: id } as unknown as Request;
  const json = vi.fn();
  const status = vi.fn().mockReturnValue({ json });
  const res = { status, json } as unknown as Response;
  const next = vi.fn() as unknown as NextFunction;
  return { req, res, next, status, json };
}

describe("requireStaff guard", () => {
  it("allows staff roles through", () => {
    for (const role of ["executive", "management", "agent"] as const) {
      const { req, res, next, status } = guardHarness(identity(role));
      requireStaff(req, res, next);
      expect(next).toHaveBeenCalledOnce();
      expect(status).not.toHaveBeenCalled();
    }
  });

  it("rejects customers with 403", () => {
    const { req, res, next, status, json } = guardHarness(identity("customer"));
    requireStaff(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(403);
    expect(json).toHaveBeenCalledWith({ error: "Forbidden" });
  });

  it("rejects an unauthenticated request with 403", () => {
    const { req, res, next, status } = guardHarness(undefined);
    requireStaff(req, res, next);
    expect(status).toHaveBeenCalledWith(403);
  });
});

describe("requireManagement guard", () => {
  it("allows executive and management through", () => {
    for (const role of ["executive", "management"] as const) {
      const { req, res, next, status } = guardHarness(identity(role));
      requireManagement(req, res, next);
      expect(next).toHaveBeenCalledOnce();
      expect(status).not.toHaveBeenCalled();
    }
  });

  it("rejects agents and customers with 403", () => {
    for (const role of ["agent", "customer"] as const) {
      const { req, res, next, status } = guardHarness(identity(role));
      requireManagement(req, res, next);
      expect(next).not.toHaveBeenCalled();
      expect(status).toHaveBeenCalledWith(403);
    }
  });
});
