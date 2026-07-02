import { Router, type IRouter } from "express";
import { GetDemoStatusResponse, ResetDemoDataResponse } from "@workspace/api-zod";
import { seedDemoData, isDemoModeEnabled } from "../lib/demo-seed";

const router: IRouter = Router();

router.get("/demo/status", (_req, res): void => {
  res.json(GetDemoStatusResponse.parse({ demoMode: isDemoModeEnabled() }));
});

router.post("/demo/reset", async (req, res): Promise<void> => {
  if (!isDemoModeEnabled()) {
    res.status(403).json({ error: "Demo mode is disabled" });
    return;
  }

  const counts = await seedDemoData();
  req.log.info({ counts }, "Demo data reset");
  res.json(ResetDemoDataResponse.parse(counts));
});

export default router;
