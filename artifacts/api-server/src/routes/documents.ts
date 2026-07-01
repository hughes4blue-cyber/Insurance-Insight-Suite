import { Router, type IRouter } from "express";
import { eq, desc } from "drizzle-orm";
import { db, documentsTable, canonicalizeDocumentType } from "@workspace/db";
import {
  ListPolicyDocumentsParams,
  ListPolicyDocumentsResponse,
  CreatePolicyDocumentParams,
  CreatePolicyDocumentBody,
  CreatePolicyDocumentResponse,
  DeleteDocumentParams,
} from "@workspace/api-zod";

const router: IRouter = Router();

type DocumentRow = typeof documentsTable.$inferSelect;
const serialize = (r: DocumentRow) => ({
  ...r,
  createdAt: r.createdAt.toISOString(),
});

router.get("/policies/:id/documents", async (req, res): Promise<void> => {
  const params = ListPolicyDocumentsParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const rows = await db
    .select()
    .from(documentsTable)
    .where(eq(documentsTable.policyId, params.data.id))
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

  const [doc] = await db
    .insert(documentsTable)
    .values({
      ...parsed.data,
      type: canonicalizeDocumentType(parsed.data.type)!,
      policyId: params.data.id,
    })
    .returning();

  res.status(201).json(CreatePolicyDocumentResponse.parse(serialize(doc)));
});

router.delete("/documents/:id", async (req, res): Promise<void> => {
  const params = DeleteDocumentParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [doc] = await db
    .delete(documentsTable)
    .where(eq(documentsTable.id, params.data.id))
    .returning();

  if (!doc) {
    res.status(404).json({ error: "Document not found" });
    return;
  }

  res.sendStatus(204);
});

export default router;
