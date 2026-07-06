import { Router, type IRouter } from "express";
import { asc, eq } from "drizzle-orm";
import { db, carriersTable } from "@workspace/db";
import {
  ListCarriersResponse,
  CreateCarrierBody,
  CreateCarrierResponse,
} from "@workspace/api-zod";
import { requireStaff, dataScope } from "../lib/access";

const router: IRouter = Router();

// The carrier directory is staff-only.
router.use(requireStaff);

router.get("/carriers", async (req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(carriersTable)
    .where(eq(carriersTable.scope, dataScope(req.identity)))
    .orderBy(asc(carriersTable.name));
  res.json(ListCarriersResponse.parse(rows));
});

router.post("/carriers", async (req, res): Promise<void> => {
  const parsed = CreateCarrierBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [carrier] = await db
    .insert(carriersTable)
    .values({ ...parsed.data, scope: dataScope(req.identity) })
    .returning();
  res.status(201).json(CreateCarrierResponse.parse(carrier));
});

export default router;
