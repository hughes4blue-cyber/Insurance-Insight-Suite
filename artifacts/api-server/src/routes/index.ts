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
import finneasRouter from "./finneas";
import demoRouter from "./demo";
import meRouter from "./me";
import portalRouter from "./portal";
import accessRouter from "./access";
import storageRouter from "./storage";
import campaignsRouter from "./campaigns";
import revenueRouter from "./revenue";
import { machineIngestGuard } from "../middlewares/auth";
import { attachIdentity } from "../lib/access";

const router: IRouter = Router();

// Health check stays public for deploy/proxy liveness probes.
router.use(healthRouter);

// Demo endpoints are public: GET /demo/status drives the client demo banner,
// and POST /demo/reset self-guards on demo mode being enabled.
router.use(demoRouter);

// Auth boundary: allow trusted machine ingest (API key, POST /leads only),
// then resolve the caller's identity/role (401 in live mode without a session,
// full-access executive in demo mode).
router.use(machineIngestGuard);
router.use(attachIdentity);

// Available to any authenticated identity (role gating handled per-router).
// documentsRouter enforces per-policy access on every route (customers reach
// their own policy documents/COI here), so it must be mounted BEFORE the
// staff-only routers below — otherwise a router with a blanket requireStaff
// guard (e.g. leads) would 403 customers before they reach the access-checked
// document handlers.
router.use(meRouter);
router.use(portalRouter);
router.use(storageRouter);
router.use(documentsRouter);

// Staff CRM surface (each router enforces its own role/scoping rules).
router.use(leadsRouter);
router.use(policiesRouter);
router.use(carriersRouter);
router.use(dashboardRouter);
router.use(revenueRouter);
router.use(suspensesRouter);
router.use(settingsRouter);
router.use(emailsRouter);
router.use(campaignsRouter);
router.use(finneasRouter);

// Access management (customer links + staff roles); management-only internally.
router.use(accessRouter);

export default router;
