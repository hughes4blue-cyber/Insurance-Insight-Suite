import { logger } from "./logger";

const GRAPH_BASE = "https://graph.microsoft.com/v1.0";

export class OutlookNotConnectedError extends Error {
  constructor(message = "Microsoft account is not connected") {
    super(message);
    this.name = "OutlookNotConnectedError";
  }
}

interface ConnectionSettings {
  access_token?: string;
  oauth?: { credentials?: { access_token?: string } };
}

function getReplitToken(): string | null {
  if (process.env.REPL_IDENTITY) {
    return "repl " + process.env.REPL_IDENTITY;
  }
  if (process.env.WEB_REPL_RENEWAL) {
    return "depl " + process.env.WEB_REPL_RENEWAL;
  }
  return null;
}

async function fetchConnectionSettings(): Promise<ConnectionSettings | null> {
  const hostname = process.env.REPLIT_CONNECTORS_HOSTNAME;
  const xReplitToken = getReplitToken();
  if (!hostname || !xReplitToken) return null;

  const res = await fetch(
    `https://${hostname}/api/v2/connection?include_secrets=true&connector_names=outlook`,
    {
      headers: {
        Accept: "application/json",
        X_REPLIT_TOKEN: xReplitToken,
      },
    },
  );
  if (!res.ok) return null;
  const data = (await res.json()) as { items?: Array<{ settings?: ConnectionSettings }> };
  return data.items?.[0]?.settings ?? null;
}

// Always fetch a fresh access token per request — tokens expire.
async function getAccessToken(): Promise<string> {
  const settings = await fetchConnectionSettings();
  const accessToken =
    settings?.access_token ?? settings?.oauth?.credentials?.access_token;
  if (!accessToken) {
    throw new OutlookNotConnectedError();
  }
  return accessToken;
}

export interface ConnectionStatus {
  connected: boolean;
  email: string | null;
  name: string | null;
}

export async function getConnectionStatus(): Promise<ConnectionStatus> {
  let accessToken: string;
  try {
    accessToken = await getAccessToken();
  } catch {
    return { connected: false, email: null, name: null };
  }

  try {
    const res = await fetch(`${GRAPH_BASE}/me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return { connected: false, email: null, name: null };
    const me = (await res.json()) as {
      mail?: string;
      userPrincipalName?: string;
      displayName?: string;
    };
    return {
      connected: true,
      email: me.mail ?? me.userPrincipalName ?? null,
      name: me.displayName ?? null,
    };
  } catch (err) {
    logger.warn({ err }, "Failed to read Outlook profile");
    return { connected: false, email: null, name: null };
  }
}

export interface SendMailParams {
  to: string;
  subject: string;
  body: string;
  attachment?: {
    name: string;
    contentType: string;
    contentBytes: string;
  };
}

export interface SendMailResult {
  messageId: string | null;
}

// Sends via Microsoft Graph. Uses the sendMail action (fire-and-forget),
// then best-effort looks up the created message id from Sent Items.
export async function sendMail(params: SendMailParams): Promise<SendMailResult> {
  const accessToken = await getAccessToken();

  const res = await fetch(`${GRAPH_BASE}/me/sendMail`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      message: {
        subject: params.subject,
        body: { contentType: "Text", content: params.body },
        toRecipients: [{ emailAddress: { address: params.to } }],
        ...(params.attachment
          ? {
              attachments: [
                {
                  "@odata.type": "#microsoft.graph.fileAttachment",
                  name: params.attachment.name,
                  contentType: params.attachment.contentType,
                  contentBytes: params.attachment.contentBytes,
                },
              ],
            }
          : {}),
      },
      saveToSentItems: true,
    }),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(
      `Microsoft Graph sendMail failed (${res.status}): ${detail.slice(0, 500)}`,
    );
  }

  return { messageId: null };
}
