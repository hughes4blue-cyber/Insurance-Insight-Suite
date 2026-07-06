import { Router, type IRouter, type Request, type Response } from "express";
import { Readable } from "stream";
import { eq, desc, and } from "drizzle-orm";
import {
  db,
  documentsTable,
  policiesTable,
  canonicalizeDocumentType,
} from "@workspace/db";
import {
  ListPolicyDocumentsParams,
  ListPolicyDocumentsResponse,
  CreatePolicyDocumentParams,
  CreatePolicyDocumentBody,
  CreatePolicyDocumentResponse,
  DeleteDocumentParams,
} from "@workspace/api-zod";
import { canAccessPolicy, isCustomer, dataScope } from "../lib/access";
import { ObjectStorageService, ObjectNotFoundError } from "../lib/objectStorage";
import { buildCoiPdf } from "../lib/coi";

const router: IRouter = Router();
const objectStorage = new ObjectStorageService();

type DocumentRow = typeof documentsTable.$inferSelect;
const serialize = (r: DocumentRow) => ({
  ...r,
  createdAt: r.createdAt.toISOString(),
});

type PolicyRow = typeof policiesTable.$inferSelect;

/** Load a policy and enforce that the caller may access it, else 404. */
async function loadAccessiblePolicy(
  req: Request,
  res: Response,
  policyId: number,
): Promise<PolicyRow | null> {
  const [policy] = await db
    .select()
    .from(policiesTable)
    .where(
      and(
        eq(policiesTable.scope, dataScope(req.identity)),
        eq(policiesTable.id, policyId),
      ),
    );
  if (!policy || !canAccessPolicy(req.identity, policy)) {
    res.status(404).json({ error: "Policy not found" });
    return null;
  }
  return policy;
}

router.get("/policies/:id/documents", async (req, res): Promise<void> => {
  const params = ListPolicyDocumentsParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const policy = await loadAccessiblePolicy(req, res, params.data.id);
  if (!policy) return;

  const rows = await db
    .select()
    .from(documentsTable)
    .where(
      and(
        eq(documentsTable.scope, dataScope(req.identity)),
        eq(documentsTable.policyId, params.data.id),
      ),
    )
    .orderBy(desc(documentsTable.createdAt));

  res.json(ListPolicyDocumentsResponse.parse(rows.map(serialize)));
});

router.post("/policies/:id/documents", async (req, res): Promise<void> => {
  const params = CreatePolicyDocumentParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const parsed = CreatePolicyDocumentBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  // Only staff may attach documents; customers have read-only access.
  if (isCustomer(req.identity)) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  const policy = await loadAccessiblePolicy(req, res, params.data.id);
  if (!policy) return;

  const [doc] = await db
    .insert(documentsTable)
    .values({
      ...parsed.data,
      scope: policy.scope,
      type: canonicalizeDocumentType(parsed.data.type)!,
      policyId: params.data.id,
    })
    .returning();

  res.status(201).json(CreatePolicyDocumentResponse.parse(serialize(doc)));
});

/**
 * Stream an uploaded document file. Access is scoped through the owning policy
 * so customers can only download files attached to their own policies.
 */
router.get(
  "/policies/:id/documents/:docId/download",
  async (req: Request, res: Response): Promise<void> => {
    const policyId = Number(req.params.id);
    const docId = Number(req.params.docId);
    if (!Number.isInteger(policyId) || !Number.isInteger(docId)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }

    const policy = await loadAccessiblePolicy(req, res, policyId);
    if (!policy) return;

    const [doc] = await db
      .select()
      .from(documentsTable)
      .where(
        and(
          eq(documentsTable.scope, dataScope(req.identity)),
          eq(documentsTable.id, docId),
        ),
      );
    if (!doc || doc.policyId !== policyId || !doc.objectPath) {
      res.status(404).json({ error: "Document not found" });
      return;
    }

    try {
      const file = await objectStorage.getObjectEntityFile(doc.objectPath);
      const response = await objectStorage.downloadObject(file);
      res.status(response.status);
      response.headers.forEach((value, key) => res.setHeader(key, value));
      if (doc.name) {
        res.setHeader(
          "Content-Disposition",
          `inline; filename="${doc.name.replace(/"/g, "")}"`,
        );
      }
      if (response.body) {
        Readable.fromWeb(response.body as ReadableStream<Uint8Array>).pipe(res);
      } else {
        res.end();
      }
    } catch (error) {
      if (error instanceof ObjectNotFoundError) {
        res.status(404).json({ error: "File not found" });
        return;
      }
      req.log.error({ err: error }, "Error serving document");
      res.status(500).json({ error: "Failed to serve document" });
    }
  },
);

/**
 * Serve the policy's Certificate of Insurance. If an actual COI file has been
 * uploaded (a document of type `certificate_of_insurance` with a stored object),
 * stream that file; otherwise generate a COI PDF from the policy's own data.
 * Always available to the insured for their own policies.
 */
router.get(
  "/policies/:id/coi.pdf",
  async (req: Request, res: Response): Promise<void> => {
    const policyId = Number(req.params.id);
    if (!Number.isInteger(policyId)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }

    const policy = await loadAccessiblePolicy(req, res, policyId);
    if (!policy) return;

    // Prefer an uploaded COI file (most recent) when present.
    const [uploaded] = await db
      .select()
      .from(documentsTable)
      .where(
        and(
          eq(documentsTable.scope, dataScope(req.identity)),
          eq(documentsTable.policyId, policyId),
          eq(documentsTable.type, "certificate_of_insurance"),
        ),
      )
      .orderBy(desc(documentsTable.createdAt));

    if (uploaded?.objectPath) {
      try {
        const file = await objectStorage.getObjectEntityFile(
          uploaded.objectPath,
        );
        const response = await objectStorage.downloadObject(file);
        res.status(response.status);
        response.headers.forEach((value, key) => res.setHeader(key, value));
        res.setHeader(
          "Content-Disposition",
          `inline; filename="COI-${(policy.policyNumber || policy.id).toString().replace(/"/g, "")}.pdf"`,
        );
        if (response.body) {
          Readable.fromWeb(
            response.body as ReadableStream<Uint8Array>,
          ).pipe(res);
        } else {
          res.end();
        }
        return;
      } catch (error) {
        if (!(error instanceof ObjectNotFoundError)) {
          req.log.error({ err: error }, "Error serving uploaded COI");
          res.status(500).json({ error: "Failed to serve COI" });
          return;
        }
        // Uploaded record points at a missing object — fall through to generated PDF.
        req.log.warn(
          { policyId, docId: uploaded.id },
          "Uploaded COI object missing, falling back to generated PDF",
        );
      }
    }

    try {
      const pdf = await buildCoiPdf(policy);
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `inline; filename="COI-${(policy.policyNumber || policy.id).toString().replace(/"/g, "")}.pdf"`,
      );
      res.send(Buffer.from(pdf));
    } catch (error) {
      req.log.error({ err: error }, "Error generating COI");
      res.status(500).json({ error: "Failed to generate COI" });
    }
  },
);

router.delete("/documents/:id", async (req, res): Promise<void> => {
  const params = DeleteDocumentParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  // Only staff may delete documents.
  if (isCustomer(req.identity)) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  const [doc] = await db
    .select()
    .from(documentsTable)
    .where(
      and(
        eq(documentsTable.scope, dataScope(req.identity)),
        eq(documentsTable.id, params.data.id),
      ),
    );
  if (!doc) {
    res.status(404).json({ error: "Document not found" });
    return;
  }
  const policy = await loadAccessiblePolicy(req, res, doc.policyId);
  if (!policy) return;

  await db
    .delete(documentsTable)
    .where(
      and(
        eq(documentsTable.scope, dataScope(req.identity)),
        eq(documentsTable.id, params.data.id),
      ),
    );

  res.sendStatus(204);
});

export default router;
