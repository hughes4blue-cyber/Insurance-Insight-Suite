import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, settingsTable } from "@workspace/db";
import {
  GetColorSettingsResponse,
  UpdateColorSettingsBody,
  UpdateColorSettingsResponse,
} from "@workspace/api-zod";
import { requireStaff, requireManagement } from "../lib/access";

const router: IRouter = Router();

// All staff can read color thresholds; only management can change them.
router.use(requireStaff);

const SETTINGS_ID = 1;

const getOrCreateSettings = async () => {
  await db
    .insert(settingsTable)
    .values({ id: SETTINGS_ID })
    .onConflictDoNothing();
  const [existing] = await db
    .select()
    .from(settingsTable)
    .where(eq(settingsTable.id, SETTINGS_ID))
    .limit(1);
  return existing;
};

router.get("/settings/colors", async (_req, res): Promise<void> => {
  const settings = await getOrCreateSettings();
  res.json(
    GetColorSettingsResponse.parse({
      redDays: settings.redDays,
      yellowDays: settings.yellowDays,
    }),
  );
});

router.put("/settings/colors", requireManagement, async (req, res): Promise<void> => {
  const parsed = UpdateColorSettingsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const settings = await getOrCreateSettings();
  const [updated] = await db
    .update(settingsTable)
    .set({
      redDays: parsed.data.redDays,
      yellowDays: parsed.data.yellowDays,
    })
    .where(eq(settingsTable.id, settings.id))
    .returning();

  res.json(
    UpdateColorSettingsResponse.parse({
      redDays: updated.redDays,
      yellowDays: updated.yellowDays,
    }),
  );
});

export default router;
