import { Router, type IRouter } from "express";
import { GetIdentityResponse } from "@workspace/api-zod";

const router: IRouter = Router();

/** The resolved identity + role for the current session, used to gate the UI. */
router.get("/me", (req, res): void => {
  const id = req.identity;
  if (!id) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  res.json(
    GetIdentityResponse.parse({
      role: id.role === "machine" ? "agent" : id.role,
      demoMode: id.demoMode,
      agentName: id.agentName,
      email: id.email,
      clients: id.clients,
    }),
  );
});

export default router;
