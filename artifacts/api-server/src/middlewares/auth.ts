import type { Request, Response, NextFunction } from "express";
import { getAuth } from "@clerk/express";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      userId?: string;
      machineClient?: boolean;
    }
  }
}

const INGEST_API_KEY = process.env.INGEST_API_KEY;

/**
 * Allows a trusted machine client (e.g. the Fleetlytics lead feed) to create
 * leads using a shared API key, without a Clerk user session. Deliberately
 * scoped to POST /leads only — the key grants no other access. Fails closed
 * when INGEST_API_KEY is unset.
 */
export function machineIngestGuard(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  if (req.method === "POST" && req.path === "/leads" && INGEST_API_KEY) {
    const provided = req.get("x-api-key");
    if (provided && provided === INGEST_API_KEY) {
      req.machineClient = true;
    }
  }
  next();
}

/**
 * Requires an authenticated Clerk session for every request, unless the
 * request was already authorized as a trusted machine client by
 * machineIngestGuard.
 */
export function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (req.machineClient) {
    next();
    return;
  }

  const auth = getAuth(req);
  const userId =
    (auth?.sessionClaims?.userId as string | undefined) || auth?.userId;

  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  req.userId = userId;
  next();
}
