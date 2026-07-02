import { Router, type IRouter } from "express";
import { FinneasChatBody } from "@workspace/api-zod";
import { openai } from "@workspace/integrations-openai-ai-server";
import { requireStaff } from "../lib/access";
import { buildFinneasContext } from "../lib/finneas-context";

const router: IRouter = Router();

const SYSTEM_PROMPT = `You are Finneas, the built-in AI assistant for AgencyCRM, the CRM used by the Affinity Risk insurance agency.

You help agency staff (executives, management, and agents) with three things:
1. Answering questions about the agency's own data (policies, insureds, leads/pipeline, renewals, suspenses/action items, carriers, premium, commission, collections). Use the AGENCY SNAPSHOT provided below as your source of truth for anything about this agency.
2. Drafting professional communications on request: emails, follow-up messages, renewal reminders, quote requests to underwriters, client-facing notes, and internal summaries.
3. Acting as a general-purpose assistant for insurance and business questions (commercial P&C concepts, workers comp, transportation insurance, general how-to and productivity help).

Rules:
- Ground every claim about this agency in the AGENCY SNAPSHOT. If the snapshot does not contain the answer, say so plainly rather than guessing or inventing numbers, names, or policies.
- The snapshot is already scoped to what the current user is allowed to see. Never claim there is hidden data; just answer from what is provided.
- Be concise and specific. Prefer short paragraphs and tight bullet lists. Lead with the answer, then supporting detail.
- When drafting a message, return a ready-to-send draft. Keep a professional, warm tone suitable for an insurance agency.
- Do not use emojis.
- Format responses in Markdown.
- Today's date is included in the snapshot; use it for any date/renewal reasoning.`;

// Bounds to keep this token-expensive streaming endpoint from being abused.
const MAX_MESSAGES = 40;
const MAX_MESSAGE_CHARS = 8000;

router.post("/finneas/chat", requireStaff, async (req, res): Promise<void> => {
  const parsed = FinneasChatBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  if (parsed.data.messages.length > MAX_MESSAGES) {
    res.status(400).json({ error: "Conversation is too long." });
    return;
  }
  if (parsed.data.messages.some((m) => m.content.length > MAX_MESSAGE_CHARS)) {
    res.status(400).json({ error: "A message is too long." });
    return;
  }

  const identity = req.identity;
  if (!identity) {
    res.status(401).json({ error: "Not authenticated." });
    return;
  }

  let context: string;
  try {
    context = await buildFinneasContext(identity);
  } catch (err) {
    req.log.error({ err }, "Finneas context build failed");
    res.status(500).json({ error: "Could not load agency data for Finneas." });
    return;
  }

  const messages = [
    {
      role: "system" as const,
      content: `${SYSTEM_PROMPT}\n\n---\n${context}`,
    },
    ...parsed.data.messages.map((m) => ({
      role: m.role,
      content: m.content,
    })),
  ];

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  // Stop generating (and stop paying for tokens) if the client disconnects.
  const abort = new AbortController();
  res.on("close", () => abort.abort());

  try {
    const stream = await openai.chat.completions.create(
      {
        model: "gpt-5.4",
        max_completion_tokens: 8192,
        stream: true,
        messages,
      },
      { signal: abort.signal },
    );

    for await (const chunk of stream) {
      if (abort.signal.aborted) break;
      const content = chunk.choices[0]?.delta?.content;
      if (content) {
        res.write(`data: ${JSON.stringify({ content })}\n\n`);
      }
    }
    if (abort.signal.aborted) return;
    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    res.end();
  } catch (err) {
    // Client hung up: the OpenAI stream throws an abort error. Not an error.
    if (abort.signal.aborted) return;
    req.log.error({ err }, "Finneas chat stream failed");
    if (res.headersSent) {
      res.write(
        `data: ${JSON.stringify({
          error: "Finneas ran into a problem generating a response.",
        })}\n\n`,
      );
      res.end();
    } else {
      res.status(500).json({ error: "Finneas is unavailable right now." });
    }
  }
});

export default router;
