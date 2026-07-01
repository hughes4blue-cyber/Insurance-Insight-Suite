import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  useSendEmail,
  useGetEmailConnectionStatus,
  useGetPolicy,
  getListEmailsQueryKey,
  getGetEmailConnectionStatusQueryKey,
  getGetPolicyQueryKey,
} from "@workspace/api-client-react";
import type { RecipientType } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Loader2, Mail, Send, AlertTriangle } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { RECIPIENT_TYPE_LABELS } from "@/lib/constants";

export type ComposeEmailContext = {
  policyId?: number;
  suspenseId?: number;
  milestone?: string;
  policyNumber?: string;
  clientName?: string;
  carrierName?: string;
  carrierEmail?: string;
  insuredEmail?: string;
  agentName?: string;
  expirationDate?: string;
};

type Props = ComposeEmailContext & {
  trigger?: ReactNode;
};

const MILESTONE_INTENT: Record<
  string,
  { recipientType: RecipientType; label: string }
> = {
  info_90: { recipientType: "insured", label: "Work on information" },
  carrier_60: { recipientType: "carrier", label: "Information to carrier" },
  quote_30: { recipientType: "carrier", label: "Where is my quote" },
};

function formatDate(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function buildDefaults(ctx: ComposeEmailContext): {
  recipientType: RecipientType;
  recipient: string;
  subject: string;
  body: string;
} {
  const intent = ctx.milestone ? MILESTONE_INTENT[ctx.milestone] : undefined;
  const recipientType: RecipientType = intent?.recipientType ?? "insured";
  const recipient =
    recipientType === "carrier"
      ? (ctx.carrierEmail ?? "")
      : (ctx.insuredEmail ?? "");

  const policyRef = ctx.policyNumber ? `policy ${ctx.policyNumber}` : "your policy";
  const expiry = formatDate(ctx.expirationDate);
  const expiryClause = expiry ? ` expiring ${expiry}` : "";
  const signoff = ctx.agentName ? `\n\nBest regards,\n${ctx.agentName}` : "";

  let subject = "";
  let body = "";

  if (recipientType === "carrier") {
    const who = ctx.clientName ?? "our insured";
    if (ctx.milestone === "quote_30") {
      subject = `Quote status - ${who} (${ctx.policyNumber ?? "renewal"})`;
      body = `Hello${ctx.carrierName ? ` ${ctx.carrierName}` : ""},\n\nWe are following up on the renewal quote for ${who}${
        ctx.policyNumber ? `, ${policyRef},` : ""
      }${expiryClause}. Could you please provide the status of the quote at your earliest convenience?\n\nThank you.${signoff}`;
    } else {
      subject = `Renewal information - ${who} (${ctx.policyNumber ?? "renewal"})`;
      body = `Hello${ctx.carrierName ? ` ${ctx.carrierName}` : ""},\n\nPlease find attached the renewal information for ${who}${
        ctx.policyNumber ? `, ${policyRef},` : ""
      }${expiryClause}. Let us know if you need anything further to prepare the renewal quote.\n\nThank you.${signoff}`;
    }
  } else {
    const who = ctx.clientName ? ` ${ctx.clientName}` : "";
    subject = `Renewal of ${ctx.policyNumber ?? "your policy"}${
      expiry ? ` - expires ${expiry}` : ""
    }`;
    body = `Hello${who},\n\nYour ${policyRef} is coming up for renewal${expiryClause}. To prepare your renewal, please review and confirm your current information, and let us know of any changes so we can secure the best terms for you.\n\nPlease reply at your earliest convenience.${signoff}`;
  }

  return { recipientType, recipient, subject, body };
}

export function ComposeEmailDialog(props: Props) {
  const { trigger, ...ctx } = props;
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);

  const { data: status, isLoading: statusLoading } =
    useGetEmailConnectionStatus({
      query: {
        enabled: open,
        queryKey: getGetEmailConnectionStatusQueryKey(),
      },
    });
  const sendEmail = useSendEmail();

  const { data: policy, isFetching: policyFetching } = useGetPolicy(
    ctx.policyId ?? 0,
    {
      query: {
        enabled: open && !!ctx.policyId,
        queryKey: getGetPolicyQueryKey(ctx.policyId ?? 0),
      },
    },
  );

  // Merge caller-provided context with the fetched policy so recipient/subject
  // prefill is reliable even when the caller lacks carrier/agent details
  // (e.g. suspenses and renewals rows).
  const effectiveCtx: ComposeEmailContext = {
    ...ctx,
    clientName: ctx.clientName ?? policy?.clientName ?? undefined,
    policyNumber: ctx.policyNumber ?? policy?.policyNumber ?? undefined,
    carrierName: ctx.carrierName ?? policy?.carrier ?? undefined,
    carrierEmail: ctx.carrierEmail ?? policy?.underwriterEmail ?? undefined,
    agentName: ctx.agentName ?? policy?.agent ?? undefined,
    expirationDate: ctx.expirationDate ?? policy?.expirationDate ?? undefined,
  };

  const [recipientType, setRecipientType] = useState<RecipientType>("insured");
  const [recipient, setRecipient] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");

  const initializedRef = useRef(false);

  useEffect(() => {
    if (!open) {
      initializedRef.current = false;
      return;
    }
    if (policyFetching || initializedRef.current) return;
    initializedRef.current = true;
    const d = buildDefaults(effectiveCtx);
    setRecipientType(d.recipientType);
    setRecipient(d.recipient);
    setSubject(d.subject);
    setBody(d.body);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, policyFetching]);

  const onRecipientTypeChange = (value: string) => {
    const next = value as RecipientType;
    setRecipientType(next);
    if (next === "carrier" && effectiveCtx.carrierEmail)
      setRecipient(effectiveCtx.carrierEmail);
    else if (next === "insured" && effectiveCtx.insuredEmail)
      setRecipient(effectiveCtx.insuredEmail);
  };

  const connected = status?.connected === true;
  const canSend =
    connected &&
    recipient.trim().length > 0 &&
    subject.trim().length > 0 &&
    body.trim().length > 0;

  const handleSend = () => {
    if (!canSend) return;
    sendEmail.mutate(
      {
        data: {
          policyId: ctx.policyId,
          suspenseId: ctx.suspenseId,
          recipient: recipient.trim(),
          recipientType,
          subject: subject.trim(),
          body,
          sentBy: effectiveCtx.agentName ?? undefined,
        },
      },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListEmailsQueryKey() });
          toast({
            title: "Email sent",
            description: `Sent to ${recipient.trim()}.`,
          });
          setOpen(false);
        },
        onError: (err: unknown) => {
          const message =
            err instanceof Error ? err.message : "Failed to send email.";
          toast({
            title: "Failed to send",
            description: message,
            variant: "destructive",
          });
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="outline" size="sm">
            <Mail className="w-4 h-4 mr-1" /> Email
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Compose email</DialogTitle>
          <DialogDescription>
            {ctx.policyNumber
              ? `Renewal correspondence for policy ${ctx.policyNumber}.`
              : "Send renewal correspondence from your connected Microsoft account."}
          </DialogDescription>
        </DialogHeader>

        {statusLoading ? (
          <div className="flex justify-center py-8">
            <Loader2 className="w-6 h-6 animate-spin text-primary" />
          </div>
        ) : !connected ? (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>Microsoft account not connected</AlertTitle>
            <AlertDescription>
              Connect an Outlook / Microsoft 365 account to send email from the
              CRM. Once connected, reopen this dialog to compose and send.
            </AlertDescription>
          </Alert>
        ) : (
          <div className="space-y-4">
            {status?.email && (
              <p className="text-xs text-muted-foreground">
                Sending from {status.name ? `${status.name} ` : ""}
                &lt;{status.email}&gt;
              </p>
            )}
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label>Recipient type</Label>
                <Select
                  value={recipientType}
                  onValueChange={onRecipientTypeChange}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(RECIPIENT_TYPE_LABELS).map(([v, label]) => (
                      <SelectItem key={v} value={v}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="col-span-2 space-y-1.5">
                <Label htmlFor="compose-recipient">To</Label>
                <Input
                  id="compose-recipient"
                  type="email"
                  value={recipient}
                  onChange={(e) => setRecipient(e.target.value)}
                  placeholder="name@example.com"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="compose-subject">Subject</Label>
              <Input
                id="compose-subject"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="compose-body">Message</Label>
              <Textarea
                id="compose-body"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                rows={10}
              />
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={handleSend} disabled={!canSend || sendEmail.isPending}>
            {sendEmail.isPending ? (
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            ) : (
              <Send className="w-4 h-4 mr-2" />
            )}
            Send email
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
