import { useMemo, useState } from "react";
import {
  useListSuspenses,
  useUpdateSuspense,
  useRegenerateSuspenses,
  useGetColorSettings,
  getListSuspensesQueryKey,
  getGetRenewalReportQueryKey,
} from "@workspace/api-client-react";
import type { Suspense } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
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
  DialogFooter,
} from "@/components/ui/dialog";
import { Loader2, RefreshCcw, Check, Undo2, StickyNote, Mail } from "lucide-react";
import { Link } from "wouter";
import { format } from "date-fns";
import { useToast } from "@/hooks/use-toast";
import {
  SUSPENSE_MILESTONE_LABELS,
  SUSPENSE_STATUS_LABELS,
} from "@/lib/constants";
import { suspenseTone, TONE_STYLES, dueLabel } from "@/lib/suspense";
import { ComposeEmailDialog } from "@/components/compose-email-dialog";

function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
      {(["red", "yellow", "green"] as const).map((tone) => (
        <div key={tone} className="flex items-center gap-1.5">
          <span className={`h-2.5 w-2.5 rounded-full ${TONE_STYLES[tone].dot}`} />
          {TONE_STYLES[tone].label}
        </div>
      ))}
    </div>
  );
}

export default function Suspenses() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [agent, setAgent] = useState("all");
  const [status, setStatus] = useState("open");
  const [noteTarget, setNoteTarget] = useState<Suspense | null>(null);
  const [noteText, setNoteText] = useState("");

  const { data: settings } = useGetColorSettings();
  const { data: all } = useListSuspenses();
  const { data: suspenses, isLoading, error } = useListSuspenses({
    ...(agent !== "all" && { agentName: agent }),
    ...(status !== "all" && { status: status as "open" | "complete" }),
  });

  const updateSuspense = useUpdateSuspense();
  const regenerate = useRegenerateSuspenses();

  const agents = useMemo(() => {
    const set = new Set<string>();
    (all ?? []).forEach((s) => s.agentName && set.add(s.agentName));
    return Array.from(set).sort();
  }, [all]);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: getListSuspensesQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetRenewalReportQueryKey() });
  };

  const handleRegenerate = () => {
    regenerate.mutate(undefined, {
      onSuccess: (res) => {
        invalidate();
        toast({
          title: "Suspenses regenerated",
          description: `${res.created} created, ${res.updated} updated, ${res.removed} removed (${res.total} total).`,
        });
      },
      onError: () =>
        toast({ title: "Failed to regenerate", variant: "destructive" }),
    });
  };

  const toggleComplete = (s: Suspense) => {
    const next = s.status === "complete" ? "open" : "complete";
    updateSuspense.mutate(
      { id: s.id, data: { status: next } },
      {
        onSuccess: () => {
          invalidate();
          toast({
            title: next === "complete" ? "Marked complete" : "Reopened",
          });
        },
        onError: () =>
          toast({ title: "Update failed", variant: "destructive" }),
      },
    );
  };

  const openNote = (s: Suspense) => {
    setNoteTarget(s);
    setNoteText(s.note ?? "");
  };

  const saveNote = () => {
    if (!noteTarget) return;
    updateSuspense.mutate(
      { id: noteTarget.id, data: { note: noteText } },
      {
        onSuccess: () => {
          invalidate();
          setNoteTarget(null);
          toast({ title: "Note saved" });
        },
        onError: () =>
          toast({ title: "Failed to save note", variant: "destructive" }),
      },
    );
  };

  const sorted = useMemo(
    () => [...(suspenses ?? [])].sort((a, b) => (a.dueDate < b.dueDate ? -1 : 1)),
    [suspenses],
  );

  return (
    <div className="flex-1 p-8 max-w-6xl mx-auto w-full flex flex-col h-full bg-muted/20">
      <div className="flex justify-between items-start mb-6 shrink-0 gap-4 flex-wrap">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Suspenses</h1>
          <p className="text-muted-foreground mt-2">
            Renewal action items at the 90/60/30-day marks, by responsible agent.
          </p>
        </div>
        <Button onClick={handleRegenerate} disabled={regenerate.isPending}>
          {regenerate.isPending ? (
            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
          ) : (
            <RefreshCcw className="w-4 h-4 mr-2" />
          )}
          Regenerate
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-3 mb-4 shrink-0">
        <Select value={agent} onValueChange={setAgent}>
          <SelectTrigger className="w-56">
            <SelectValue placeholder="Agent" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All agents</SelectItem>
            {agents.map((a) => (
              <SelectItem key={a} value={a}>
                {a}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-40">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="open">Open</SelectItem>
            <SelectItem value="complete">Complete</SelectItem>
          </SelectContent>
        </Select>
        <div className="ml-auto">
          <Legend />
        </div>
      </div>

      <div className="flex-1 overflow-auto">
        {isLoading ? (
          <div className="flex justify-center p-12">
            <Loader2 className="w-8 h-8 animate-spin text-primary" />
          </div>
        ) : error ? (
          <div className="text-destructive p-8">Failed to load suspenses.</div>
        ) : sorted.length === 0 ? (
          <div className="p-12 text-center text-muted-foreground bg-card rounded-md border">
            No suspenses found. Try regenerating from current policies.
          </div>
        ) : (
          <div className="space-y-2">
            {sorted.map((s) => {
              const tone = suspenseTone(s.dueDate, s.status, settings);
              const styles = TONE_STYLES[tone];
              return (
                <div
                  key={s.id}
                  className={`bg-card rounded-md border shadow-sm p-4 flex items-center gap-4 ${styles.row}`}
                >
                  <span className={`h-3 w-3 rounded-full shrink-0 ${styles.dot}`} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium">
                        {s.milestone === "manual"
                          ? s.title
                          : SUSPENSE_MILESTONE_LABELS[s.milestone]}
                      </span>
                      {s.leadId != null ? (
                        <Link
                          href={`/leads/${s.leadId}`}
                          className="text-sm text-primary hover:underline"
                        >
                          {s.clientName}
                        </Link>
                      ) : (
                        <>
                          <Link
                            href={`/policies/${s.policyId}`}
                            className="text-sm text-primary hover:underline"
                          >
                            {s.policyNumber}
                          </Link>
                          <span className="text-sm text-muted-foreground truncate">
                            {s.clientName}
                          </span>
                        </>
                      )}
                    </div>
                    <div className="flex items-center gap-3 mt-1 text-xs text-muted-foreground flex-wrap">
                      <span>Due {format(new Date(s.dueDate), "MMM d, yyyy")}</span>
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 font-medium ${styles.badge}`}
                      >
                        {dueLabel(s.dueDate, s.status)}
                      </span>
                      <span>{s.agentName ?? "Unassigned"}</span>
                      {s.status === "complete" && (
                        <span className="inline-flex items-center rounded-full px-2 py-0.5 font-medium bg-muted text-muted-foreground border">
                          {SUSPENSE_STATUS_LABELS.complete}
                        </span>
                      )}
                    </div>
                    {s.note && (
                      <p className="mt-2 text-sm text-foreground/80 bg-muted/50 rounded px-2 py-1">
                        {s.note}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <ComposeEmailDialog
                      policyId={s.policyId ?? undefined}
                      suspenseId={s.id}
                      milestone={s.milestone}
                      policyNumber={s.policyNumber}
                      clientName={s.clientName}
                      agentName={s.agentName ?? undefined}
                      expirationDate={s.expirationDate ?? undefined}
                      trigger={
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Compose email"
                        >
                          <Mail className="w-4 h-4" />
                        </Button>
                      }
                    />
                    <Button
                      variant="ghost"
                      size="icon"
                      title="Edit note"
                      onClick={() => openNote(s)}
                    >
                      <StickyNote className="w-4 h-4" />
                    </Button>
                    <Button
                      variant={s.status === "complete" ? "ghost" : "default"}
                      size="sm"
                      onClick={() => toggleComplete(s)}
                      disabled={updateSuspense.isPending}
                    >
                      {s.status === "complete" ? (
                        <>
                          <Undo2 className="w-4 h-4 mr-1" /> Reopen
                        </>
                      ) : (
                        <>
                          <Check className="w-4 h-4 mr-1" /> Complete
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <Dialog open={!!noteTarget} onOpenChange={(o) => !o && setNoteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Suspense note</DialogTitle>
          </DialogHeader>
          <Textarea
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            placeholder="Add a note for this action item..."
            rows={4}
          />
          <DialogFooter>
            <Button onClick={saveNote} disabled={updateSuspense.isPending}>
              {updateSuspense.isPending && (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              )}
              Save note
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
