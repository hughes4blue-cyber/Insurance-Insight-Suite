import { useRoute } from "wouter";
import {
  useGetLead,
  useUpdateLead,
  useDeleteLead,
  useListSuspenses,
  useCreateSuspense,
  useUpdateSuspense,
  useGetColorSettings,
  getGetLeadQueryKey,
  getListLeadsQueryKey,
  getListSuspensesQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Loader2,
  ArrowLeft,
  Trash2,
  Save,
  CalendarClock,
  Check,
  Undo2,
} from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CHANNEL_LABELS, CLIENT_TYPE_LABELS, PIPELINE_STAGE_LABELS } from "@/lib/constants";
import { suspenseTone, TONE_STYLES, dueLabel } from "@/lib/suspense";
import { ClassCodePicker } from "@/components/class-code-picker";
import { useToast } from "@/hooks/use-toast";
import { useEffect, useState } from "react";
import { format } from "date-fns";
import type { LeadUpdate, Suspense } from "@workspace/api-client-react";

export default function LeadDetail() {
  const [, params] = useRoute("/leads/:id");
  const id = params?.id ? parseInt(params.id, 10) : 0;
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: lead, isLoading, error } = useGetLead(id, { 
    query: { enabled: !!id, queryKey: getGetLeadQueryKey(id) } 
  });
  
  const updateLead = useUpdateLead();
  const deleteLead = useDeleteLead();

  const { data: settings } = useGetColorSettings();
  const { data: suspenses } = useListSuspenses(
    { leadId: id },
    { query: { enabled: !!id, queryKey: getListSuspensesQueryKey({ leadId: id }) } },
  );
  const createSuspense = useCreateSuspense();
  const updateSuspense = useUpdateSuspense();

  const [formData, setFormData] = useState<LeadUpdate>({});
  const [suspenseOpen, setSuspenseOpen] = useState(false);
  const [suspTitle, setSuspTitle] = useState("");
  const [suspDate, setSuspDate] = useState("");
  const [suspNote, setSuspNote] = useState("");
  
  useEffect(() => {
    if (lead) {
      setFormData({
        companyName: lead.companyName,
        contactName: lead.contactName || "",
        phone: lead.phone || "",
        email: lead.email || "",
        stage: lead.stage,
        classCode: lead.classCode || undefined,
        estimatedPremium: lead.estimatedPremium || undefined,
        notes: lead.notes || "",
        closeProbability: lead.closeProbability || undefined,
      });
    }
  }, [lead]);

  const handleSave = () => {
    updateLead.mutate({ id, data: formData }, {
      onSuccess: () => {
        toast({ title: "Lead updated" });
        queryClient.invalidateQueries({ queryKey: getGetLeadQueryKey(id) });
        queryClient.invalidateQueries({ queryKey: getListLeadsQueryKey() });
      },
      onError: () => toast({ title: "Failed to update lead", variant: "destructive" })
    });
  };

  const handleDelete = () => {
    if (!confirm("Are you sure?")) return;
    deleteLead.mutate({ id }, {
      onSuccess: () => {
        toast({ title: "Lead deleted" });
        queryClient.invalidateQueries({ queryKey: getListLeadsQueryKey() });
        setLocation("/leads");
      },
      onError: () => toast({ title: "Failed to delete lead", variant: "destructive" })
    });
  };

  const invalidateSuspenses = () =>
    queryClient.invalidateQueries({ queryKey: getListSuspensesQueryKey() });

  const openSuspenseDialog = () => {
    setSuspTitle("");
    setSuspDate("");
    setSuspNote("");
    setSuspenseOpen(true);
  };

  const handleCreateSuspense = () => {
    if (!suspTitle.trim() || !suspDate) {
      toast({ title: "Add a title and follow-up date", variant: "destructive" });
      return;
    }
    createSuspense.mutate(
      {
        data: {
          leadId: id,
          title: suspTitle.trim(),
          dueDate: suspDate,
          note: suspNote.trim() || undefined,
        },
      },
      {
        onSuccess: () => {
          invalidateSuspenses();
          setSuspenseOpen(false);
          toast({ title: "Follow-up added" });
        },
        onError: () =>
          toast({ title: "Failed to add follow-up", variant: "destructive" }),
      },
    );
  };

  const toggleComplete = (s: Suspense) => {
    const next = s.status === "complete" ? "open" : "complete";
    updateSuspense.mutate(
      { id: s.id, data: { status: next } },
      {
        onSuccess: () => {
          invalidateSuspenses();
          toast({ title: next === "complete" ? "Marked complete" : "Reopened" });
        },
        onError: () =>
          toast({ title: "Update failed", variant: "destructive" }),
      },
    );
  };

  if (isLoading) return <div className="p-8 flex justify-center"><Loader2 className="animate-spin w-8 h-8 text-primary" /></div>;
  if (error || !lead) return <div className="p-8 text-destructive">Failed to load lead</div>;

  const sortedSuspenses = [...(suspenses ?? [])].sort((a, b) =>
    a.dueDate < b.dueDate ? -1 : 1,
  );

  return (
    <div className="flex-1 p-8 max-w-4xl mx-auto w-full bg-background overflow-auto">
      <div className="flex items-center gap-4 mb-8">
        <Button variant="ghost" size="icon" onClick={() => setLocation("/leads")}>
          <ArrowLeft className="w-4 h-4" />
        </Button>
        <div className="flex-1">
          <h1 className="text-3xl font-bold tracking-tight">{lead.companyName}</h1>
          <p className="text-muted-foreground">{CHANNEL_LABELS[lead.channel]} • {CLIENT_TYPE_LABELS[lead.clientType]}</p>
        </div>
        <Button variant="outline" onClick={openSuspenseDialog}>
          <CalendarClock className="w-4 h-4 mr-2" />
          Add Suspense
        </Button>
        <Button variant="destructive" size="icon" onClick={handleDelete} disabled={deleteLead.isPending}>
          {deleteLead.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
        </Button>
        <Button onClick={handleSave} disabled={updateLead.isPending}>
          {updateLead.isPending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
          Save Changes
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-8">
        <div className="space-y-4">
          <div>
            <label className="text-sm font-medium">Company Name</label>
            <Input 
              value={formData.companyName || ""} 
              onChange={e => setFormData(f => ({ ...f, companyName: e.target.value }))}
            />
          </div>
          <div>
            <label className="text-sm font-medium">Contact Name</label>
            <Input 
              value={formData.contactName || ""} 
              onChange={e => setFormData(f => ({ ...f, contactName: e.target.value }))}
            />
          </div>
          <div>
            <label className="text-sm font-medium">Email</label>
            <Input 
              type="email"
              value={formData.email || ""} 
              onChange={e => setFormData(f => ({ ...f, email: e.target.value }))}
            />
          </div>
          <div>
            <label className="text-sm font-medium">Phone</label>
            <Input 
              value={formData.phone || ""} 
              onChange={e => setFormData(f => ({ ...f, phone: e.target.value }))}
            />
          </div>
        </div>
        <div className="space-y-4">
          <div>
            <label className="text-sm font-medium">Stage</label>
            <Select 
              value={formData.stage} 
              onValueChange={v => setFormData(f => ({ ...f, stage: v as any }))}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(PIPELINE_STAGE_LABELS).map(([val, label]) => (
                  <SelectItem key={val} value={val}>{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="text-sm font-medium">Est. Premium ($)</label>
            <Input 
              type="number"
              value={formData.estimatedPremium || ""} 
              onChange={e => setFormData(f => ({ ...f, estimatedPremium: parseFloat(e.target.value) || undefined }))}
            />
          </div>
          <div>
            <label className="text-sm font-medium">Close Probability (%)</label>
            <Input 
              type="number"
              min="0"
              max="100"
              value={formData.closeProbability || ""} 
              onChange={e => setFormData(f => ({ ...f, closeProbability: parseInt(e.target.value, 10) || undefined }))}
            />
          </div>
          <div>
            <label className="text-sm font-medium">Workers Comp Class Code</label>
            <ClassCodePicker
              value={formData.classCode}
              onChange={v => setFormData(f => ({ ...f, classCode: v }))}
            />
          </div>
        </div>
      </div>

      <div className="mt-10">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-semibold">Suspenses / Follow-ups</h2>
          <Button variant="outline" size="sm" onClick={openSuspenseDialog}>
            <CalendarClock className="w-4 h-4 mr-2" />
            Add Suspense
          </Button>
        </div>
        {sortedSuspenses.length === 0 ? (
          <div className="text-sm text-muted-foreground bg-muted/30 border rounded-md px-4 py-6 text-center">
            No follow-ups yet. Add a suspense to track where this lead is in the
            process (e.g. follow up with the carrier on a quote).
          </div>
        ) : (
          <div className="space-y-2">
            {sortedSuspenses.map((s) => {
              const tone = suspenseTone(s.dueDate, s.status, settings);
              const styles = TONE_STYLES[tone];
              return (
                <div
                  key={s.id}
                  className={`bg-card rounded-md border shadow-sm p-4 flex items-center gap-4 ${styles.row}`}
                >
                  <span className={`h-3 w-3 rounded-full shrink-0 ${styles.dot}`} />
                  <div className="flex-1 min-w-0">
                    <div className="font-medium">{s.title}</div>
                    <div className="flex items-center gap-3 mt-1 text-xs text-muted-foreground flex-wrap">
                      <span>Due {format(new Date(s.dueDate), "MMM d, yyyy")}</span>
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 font-medium ${styles.badge}`}
                      >
                        {dueLabel(s.dueDate, s.status)}
                      </span>
                      {s.agentName && <span>{s.agentName}</span>}
                    </div>
                    {s.note && (
                      <p className="mt-2 text-sm text-foreground/80 bg-muted/50 rounded px-2 py-1">
                        {s.note}
                      </p>
                    )}
                  </div>
                  <Button
                    variant={s.status === "complete" ? "ghost" : "default"}
                    size="sm"
                    className="shrink-0"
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
              );
            })}
          </div>
        )}
      </div>

      <Dialog open={suspenseOpen} onOpenChange={setSuspenseOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add suspense</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium">Follow-up</label>
              <Input
                value={suspTitle}
                onChange={(e) => setSuspTitle(e.target.value)}
                placeholder="e.g. Follow up with Amtrust on status of quote"
              />
            </div>
            <div>
              <label className="text-sm font-medium">Follow-up date</label>
              <Input
                type="date"
                value={suspDate}
                onChange={(e) => setSuspDate(e.target.value)}
              />
            </div>
            <div>
              <label className="text-sm font-medium">Note (optional)</label>
              <Textarea
                value={suspNote}
                onChange={(e) => setSuspNote(e.target.value)}
                placeholder="Any details to remember..."
                rows={3}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              onClick={handleCreateSuspense}
              disabled={createSuspense.isPending}
            >
              {createSuspense.isPending && (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              )}
              Add suspense
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
