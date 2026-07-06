import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, settingsTable } from "@workspace/db";
import {
  GetColorSettingsResponse,
  UpdateColorSettingsBody,
  UpdateColorSettingsResponse,
} from "@workspace/api-zod";
import { requireStaff, requireManagement, dataScope } from "../lib/access";

const router: IRouter = Router();

// All staff can read color thresholds; only management can change them.
router.use(requireStaff);

const getOrCreateSettings = async (scope: string) => {
  // Atomic get-or-create: relies on the unique index on settings.scope so
  // concurrent first-loads can't create duplicate rows for the same scope.
  await db
    .insert(settingsTable)
    .values({ scope })
    .onConflictDoNothing({ target: settingsTable.scope });
  const [existing] = await db
    .select()
    .from(settingsTable)
    .where(eq(settingsTable.scope, scope))
    .limit(1);
  return existing;
};

router.get("/settings/colors", async (req, res): Promise<void> => {
  const settings = await getOrCreateSettings(dataScope(req.identity));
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

  const settings = await getOrCreateSettings(dataScope(req.identity));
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
