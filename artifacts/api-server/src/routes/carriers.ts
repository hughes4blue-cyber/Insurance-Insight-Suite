import { Router, type IRouter } from "express";
import { asc } from "drizzle-orm";
import { db, carriersTable } from "@workspace/db";
import {
  ListCarriersResponse,
  CreateCarrierBody,
  CreateCarrierResponse,
} from "@workspace/api-zod";

const router: IRouter = Router();

router.get("/carriers", async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(carriersTable)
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
    .values(parsed.data)
    .returning();
  res.status(201).json(CreateCarrierResponse.parse(carrier));
});

export default router;
