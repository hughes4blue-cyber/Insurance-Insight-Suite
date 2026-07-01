import { Router, type IRouter } from "express";
import healthRouter from "./health";
import leadsRouter from "./leads";
import policiesRouter from "./policies";
import documentsRouter from "./documents";
import carriersRouter from "./carriers";
import dashboardRouter from "./dashboard";

const router: IRouter = Router();

router.use(healthRouter);
router.use(leadsRouter);
router.use(policiesRouter);
router.use(documentsRouter);
router.use(carriersRouter);
router.use(dashboardRouter);

export default router;
