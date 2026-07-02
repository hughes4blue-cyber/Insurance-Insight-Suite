import { Router, type IRouter } from "express";
import healthRouter from "./health";
import leadsRouter from "./leads";
import policiesRouter from "./policies";
import documentsRouter from "./documents";
import carriersRouter from "./carriers";
import dashboardRouter from "./dashboard";
import suspensesRouter from "./suspenses";
import settingsRouter from "./settings";
import emailsRouter from "./emails";
import demoRouter from "./demo";
import { machineIngestGuard, requireAuth } from "../middlewares/auth";

const router: IRouter = Router();

// Health check stays public for deploy/proxy liveness probes.
router.use(healthRouter);

// Auth boundary: allow the trusted machine ingest (API key, POST /leads only),
// then require a Clerk session for everything else.
router.use(machineIngestGuard);
router.use(requireAuth);

router.use(leadsRouter);
router.use(policiesRouter);
router.use(documentsRouter);
router.use(carriersRouter);
router.use(dashboardRouter);
router.use(suspensesRouter);
router.use(settingsRouter);
router.use(emailsRouter);
router.use(demoRouter);

export default router;
