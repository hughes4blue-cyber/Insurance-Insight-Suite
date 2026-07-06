import { Router, type IRouter } from "express";
import { desc, eq } from "drizzle-orm";
import { db, policiesTable } from "@workspace/db";
import { ListPortalPoliciesResponse } from "@workspace/api-zod";
import { scopePolicies, dataScope } from "../lib/access";

const router: IRouter = Router();

type PolicyRow = typeof policiesTable.$inferSelect;
const serialize = (r: PolicyRow) => ({
  ...r,
  createdAt: r.createdAt.toISOString(),
});

/**
 * Policies visible to the signed-in customer (scoped to their linked client
 * accounts). Staff callers receive their normal scoped view; this endpoint is
 * primarily the data source for the customer portal.
 */
router.get("/portal/policies", async (req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(policiesTable)
    .where(eq(policiesTable.scope, dataScope(req.identity)))
    .orderBy(desc(policiesTable.createdAt));

  res.json(
    ListPortalPoliciesResponse.parse(
      scopePolicies(req.identity, rows).map(serialize),
    ),
  );
});

export default router;
