import { useRoute } from "wouter";
import { useGetLead, useUpdateLead, useDeleteLead, getGetLeadQueryKey, getListLeadsQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader2, ArrowLeft, Trash2, Save } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CHANNEL_LABELS, CLIENT_TYPE_LABELS, PIPELINE_STAGE_LABELS } from "@/lib/constants";
import { ClassCodePicker } from "@/components/class-code-picker";
import { useToast } from "@/hooks/use-toast";
import { useEffect, useState } from "react";
import type { LeadUpdate } from "@workspace/api-client-react";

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

  const [formData, setFormData] = useState<LeadUpdate>({});
  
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

  if (isLoading) return <div className="p-8 flex justify-center"><Loader2 className="animate-spin w-8 h-8 text-primary" /></div>;
  if (error || !lead) return <div className="p-8 text-destructive">Failed to load lead</div>;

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
    </div>
  );
}
