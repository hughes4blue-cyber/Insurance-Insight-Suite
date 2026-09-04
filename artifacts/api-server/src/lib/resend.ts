import { ReplitConnectors } from "@replit/connectors-sdk";

const connectors = new ReplitConnectors();

export class ResendSendError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "ResendSendError";
  }
}

interface ResendAttachment {
  name: string;
  contentType: string;
  contentBytes: string;
}

interface SendCampaignEmailParams {
  to: string;
  subject: string;
  text: string;
  html: string;
  unsubscribeUrl: string;
  idempotencyKey: string;
  attachment?: ResendAttachment;
}

interface ResendEmail {
  id: string;
  last_event?: string;
}

async function proxy(
  path: string,
  init: { method: string; headers?: Record<string, string>; body?: string },
) {
  return connectors.proxy("resend", path, init);
}

export async function sendCampaignEmail(params: SendCampaignEmailParams) {
  const response = await proxy("/emails", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": params.idempotencyKey,
    },
    body: JSON.stringify({
      from: "Apex Risk Insurance <office@apexriskins.com>",
      to: [params.to],
      subject: params.subject,
      text: params.text,
      html: params.html,
      headers: {
        "List-Unsubscribe": `<${params.unsubscribeUrl}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
      attachments: params.attachment
        ? [
            {
              filename: params.attachment.name,
              content: params.attachment.contentBytes,
              content_type: params.attachment.contentType,
            },
          ]
        : undefined,
    }),
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new ResendSendError(
      `Resend send failed (${response.status}): ${detail.slice(0, 500)}`,
      response.status,
    );
  }
  const body = (await response.json()) as { id?: string };
  if (!body.id) throw new ResendSendError("Resend did not return a message ID");
  return { id: body.id };
}

export async function getResendEmail(id: string): Promise<ResendEmail> {
  const response = await proxy(`/emails/${encodeURIComponent(id)}`, { method: "GET" });
  if (!response.ok) {
    const detail = await response.text();
    throw new ResendSendError(
      `Resend status lookup failed (${response.status}): ${detail.slice(0, 500)}`,
      response.status,
    );
  }
  return (await response.json()) as ResendEmail;
}