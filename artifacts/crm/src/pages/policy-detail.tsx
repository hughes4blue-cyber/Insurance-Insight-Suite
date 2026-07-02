import { useRoute } from "wouter";
import { 
  useGetPolicy, 
  useUpdatePolicy, 
  useDeletePolicy, 
  useListPolicyDocuments, 
  useCreatePolicyDocument, 
  useDeleteDocument,
  useRequestUploadUrl,
  useListSuspenses,
  useGetColorSettings,
  useUpdateSuspense,
  useListEmails,
  getGetPolicyQueryKey, 
  getListPoliciesQueryKey,
  getListPolicyDocumentsQueryKey,
  getListSuspensesQueryKey,
  getListEmailsQueryKey
} from "@workspace/api-client-react";
import { SUSPENSE_MILESTONE_LABELS, RECIPIENT_TYPE_LABELS } from "@/lib/constants";
import { suspenseTone, TONE_STYLES, dueLabel } from "@/lib/suspense";
import { ComposeEmailDialog } from "@/components/compose-email-dialog";
import { ClassCodePicker } from "@/components/class-code-picker";
import { Check, Undo2, Mail } from "lucide-react";
import { format } from "date-fns";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader2, ArrowLeft, Trash2, Save, File, Plus, Upload, Download, ShieldCheck } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { POLICY_STATUS_LABELS, COVERAGE_LINE_LABELS, DOCUMENT_TYPE_LABELS, coverageLineLabel, documentTypeLabel } from "@/lib/constants";
import { useToast } from "@/hooks/use-toast";
import { useEffect, useState, useRef } from "react";
import type { PolicyUpdate } from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");
const apiUrl = (path: string) => `${basePath}/api${path}`;

const docFormSchema = z.object({
  name: z.string().min(1, "Name is required"),
  type: z.string().min(1, "Type is required"),
  description: z.string().optional(),
});

export default function PolicyDetail() {
  const [, params] = useRoute("/policies/:id");
  const id = params?.id ? parseInt(params.id, 10) : 0;
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: policy, isLoading, error } = useGetPolicy(id, { 
    query: { enabled: !!id, queryKey: getGetPolicyQueryKey(id) } 
  });

  const { data: documents } = useListPolicyDocuments(id, {
    query: { enabled: !!id, queryKey: getListPolicyDocumentsQueryKey(id) }
  });
  
  const updatePolicy = useUpdatePolicy();
  const deletePolicy = useDeletePolicy();
  const createDocument = useCreatePolicyDocument();
  const deleteDocument = useDeleteDocument();
  const requestUploadUrl = useRequestUploadUrl();
  const updateSuspense = useUpdateSuspense();

  const { data: colorSettings } = useGetColorSettings();
  const { data: suspenses } = useListSuspenses({ policyId: id });
  const { data: emails } = useListEmails(
    { policyId: id },
    { query: { enabled: !!id, queryKey: getListEmailsQueryKey({ policyId: id }) } },
  );

  const toggleSuspense = (suspenseId: number, status: string) => {
    const next = status === "complete" ? "open" : "complete";
    updateSuspense.mutate(
      { id: suspenseId, data: { status: next } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({
            queryKey: getListSuspensesQueryKey(),
          });
          toast({ title: next === "complete" ? "Marked complete" : "Reopened" });
        },
        onError: () =>
          toast({ title: "Update failed", variant: "destructive" }),
      },
    );
  };

  const [formData, setFormData] = useState<PolicyUpdate>({});
  const [isDocDialogOpen, setIsDocDialogOpen] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadType, setUploadType] = useState("certificate_of_insurance");
  const fileInputRef = useRef<HTMLInputElement>(null);
  
  useEffect(() => {
    if (policy) {
      setFormData({
        clientName: policy.clientName,
        policyNumber: policy.policyNumber,
        type: policy.type || undefined,
        status: policy.status,
        classCode: policy.classCode || undefined,
        annualPremium: policy.annualPremium || undefined,
        carrier: policy.carrier || undefined,
        underwriter: policy.underwriter || undefined,
        underwriterEmail: policy.underwriterEmail || undefined,
        renewalNotes: policy.renewalNotes || undefined,
      });
    }
  }, [policy]);

  const docForm = useForm<z.infer<typeof docFormSchema>>({
    resolver: zodResolver(docFormSchema),
    defaultValues: { name: "", type: "dec_page", description: "" },
  });

  const handleSave = () => {
    updatePolicy.mutate({ id, data: formData }, {
      onSuccess: () => {
        toast({ title: "Policy updated" });
        queryClient.invalidateQueries({ queryKey: getGetPolicyQueryKey(id) });
        queryClient.invalidateQueries({ queryKey: getListPoliciesQueryKey() });
      },
      onError: () => toast({ title: "Failed to update policy", variant: "destructive" })
    });
  };

  const handleDelete = () => {
    if (!confirm("Are you sure?")) return;
    deletePolicy.mutate({ id }, {
      onSuccess: () => {
        toast({ title: "Policy deleted" });
        queryClient.invalidateQueries({ queryKey: getListPoliciesQueryKey() });
        setLocation("/insureds");
      },
      onError: () => toast({ title: "Failed to delete policy", variant: "destructive" })
    });
  };

  const onAddDoc = (values: z.infer<typeof docFormSchema>) => {
    createDocument.mutate({ id, data: values }, {
      onSuccess: () => {
        setIsDocDialogOpen(false);
        docForm.reset();
        queryClient.invalidateQueries({ queryKey: getListPolicyDocumentsQueryKey(id) });
        toast({ title: "Document added" });
      },
      onError: () => toast({ title: "Failed to add document", variant: "destructive" })
    });
  };

  const onUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setIsUploading(true);
    try {
      const contentType = file.type || "application/octet-stream";
      const { uploadURL, objectPath } = await requestUploadUrl.mutateAsync({
        data: {
          name: file.name,
          contentType,
          size: file.size,
        },
      });
      const put = await fetch(uploadURL, {
        method: "PUT",
        headers: { "Content-Type": contentType },
        body: file,
      });
      if (!put.ok) throw new Error(`Upload failed (${put.status})`);
      await createDocument.mutateAsync({
        id,
        data: {
          name: file.name,
          type: uploadType,
          objectPath,
          contentType,
          sizeBytes: file.size,
        },
      });
      queryClient.invalidateQueries({ queryKey: getListPolicyDocumentsQueryKey(id) });
      toast({ title: "File uploaded" });
    } catch {
      toast({ title: "Failed to upload file", variant: "destructive" });
    } finally {
      setIsUploading(false);
    }
  };

  const onRemoveDoc = (docId: number) => {
    if (!confirm("Remove document?")) return;
    deleteDocument.mutate({ id: docId }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListPolicyDocumentsQueryKey(id) });
        toast({ title: "Document removed" });
      },
      onError: () => toast({ title: "Failed to remove document", variant: "destructive" })
    });
  };

  if (isLoading) return <div className="p-8 flex justify-center"><Loader2 className="animate-spin w-8 h-8 text-primary" /></div>;
  if (error || !policy) return <div className="p-8 text-destructive">Failed to load policy</div>;

  return (
    <div className="flex-1 p-8 max-w-5xl mx-auto w-full bg-background overflow-auto space-y-12">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" onClick={() => setLocation("/insureds")}>
          <ArrowLeft className="w-4 h-4" />
        </Button>
        <div className="flex-1">
          <h1 className="text-3xl font-bold tracking-tight">{policy.policyNumber}</h1>
          <p className="text-muted-foreground">{policy.clientName} • {coverageLineLabel(policy.type)}</p>
        </div>
        <ComposeEmailDialog
          policyId={policy.id}
          policyNumber={policy.policyNumber}
          clientName={policy.clientName}
          carrierName={policy.carrier ?? undefined}
          carrierEmail={policy.underwriterEmail ?? undefined}
          agentName={policy.agent ?? undefined}
          expirationDate={policy.expirationDate ?? undefined}
          trigger={
            <Button variant="outline">
              <Mail className="w-4 h-4 mr-2" /> Compose Email
            </Button>
          }
        />
        <Button variant="destructive" size="icon" onClick={handleDelete} disabled={deletePolicy.isPending}>
          {deletePolicy.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
        </Button>
        <Button onClick={handleSave} disabled={updatePolicy.isPending}>
          {updatePolicy.isPending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
          Save Changes
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        <div className="space-y-6">
          <h2 className="text-lg font-semibold">Policy Details</h2>
          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium">Policy Number</label>
              <Input 
                value={formData.policyNumber || ""} 
                onChange={e => setFormData(f => ({ ...f, policyNumber: e.target.value }))}
              />
            </div>
            <div>
              <label className="text-sm font-medium">Client Name</label>
              <Input 
                value={formData.clientName || ""} 
                onChange={e => setFormData(f => ({ ...f, clientName: e.target.value }))}
              />
            </div>
            <div>
              <label className="text-sm font-medium">Carrier</label>
              <Input 
                value={formData.carrier || ""} 
                onChange={e => setFormData(f => ({ ...f, carrier: e.target.value }))}
              />
            </div>
            <div>
              <label className="text-sm font-medium">Coverage Line</label>
              <Select
                value={formData.type ?? ""}
                onValueChange={v => setFormData(f => ({ ...f, type: v }))}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(COVERAGE_LINE_LABELS).map(([val, label]) => (
                    <SelectItem key={val} value={val}>{label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-sm font-medium">Status</label>
              <Select 
                value={formData.status ?? ""} 
                onValueChange={v => setFormData(f => ({ ...f, status: v as any }))}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(POLICY_STATUS_LABELS).map(([val, label]) => (
                    <SelectItem key={val} value={val}>{label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-sm font-medium">Annual Premium ($)</label>
              <Input 
                type="number"
                value={formData.annualPremium || ""} 
                onChange={e => setFormData(f => ({ ...f, annualPremium: parseFloat(e.target.value) || undefined }))}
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

        <div className="space-y-6">
          <h2 className="text-lg font-semibold">Underwriting & Renewal</h2>
          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium">Underwriter Name</label>
              <Input 
                value={formData.underwriter || ""} 
                onChange={e => setFormData(f => ({ ...f, underwriter: e.target.value }))}
              />
            </div>
            <div>
              <label className="text-sm font-medium">Underwriter Email</label>
              <Input 
                type="email"
                value={formData.underwriterEmail || ""} 
                onChange={e => setFormData(f => ({ ...f, underwriterEmail: e.target.value }))}
              />
            </div>
            <div>
              <label className="text-sm font-medium">Renewal Notes</label>
              <Input 
                value={formData.renewalNotes || ""} 
                onChange={e => setFormData(f => ({ ...f, renewalNotes: e.target.value }))}
              />
            </div>
          </div>

          <div className="pt-8">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-lg font-semibold">Documents</h2>
              <div className="flex items-center gap-2">
                <a href={apiUrl(`/policies/${id}/coi.pdf`)} target="_blank" rel="noreferrer">
                  <Button variant="outline" size="sm">
                    <ShieldCheck className="w-4 h-4 mr-1" /> COI
                  </Button>
                </a>
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  onChange={onUploadFile}
                />
                <Select value={uploadType} onValueChange={setUploadType}>
                  <SelectTrigger className="w-52 h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(DOCUMENT_TYPE_LABELS).map(([val, label]) => (
                      <SelectItem key={val} value={val}>{label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isUploading}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {isUploading ? (
                    <Loader2 className="w-4 h-4 mr-1 animate-spin" />
                  ) : (
                    <Upload className="w-4 h-4 mr-1" />
                  )}
                  Upload File
                </Button>
                <Dialog open={isDocDialogOpen} onOpenChange={setIsDocDialogOpen}>
                <DialogTrigger asChild>
                  <Button variant="outline" size="sm"><Plus className="w-4 h-4 mr-1" /> Add</Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader><DialogTitle>Add Document</DialogTitle></DialogHeader>
                  <Form {...docForm}>
                    <form onSubmit={docForm.handleSubmit(onAddDoc)} className="space-y-4">
                      <FormField
                        control={docForm.control}
                        name="name"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Document Name</FormLabel>
                            <FormControl><Input {...field} /></FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={docForm.control}
                        name="type"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Type</FormLabel>
                            <Select onValueChange={field.onChange} value={field.value}>
                              <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                              <SelectContent>
                                {Object.entries(DOCUMENT_TYPE_LABELS).map(([val, label]) => (
                                  <SelectItem key={val} value={val}>{label}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={docForm.control}
                        name="description"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Description (optional)</FormLabel>
                            <FormControl><Input {...field} /></FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <DialogFooter>
                        <Button type="submit" disabled={createDocument.isPending}>
                          {createDocument.isPending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
                          Save
                        </Button>
                      </DialogFooter>
                    </form>
                  </Form>
                </DialogContent>
              </Dialog>
              </div>
            </div>
            
            <div className="bg-card rounded-md border">
              {!documents || documents.length === 0 ? (
                <div className="p-4 text-center text-sm text-muted-foreground">No documents attached.</div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Description</TableHead>
                      <TableHead>Date Added</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {documents.map(doc => (
                      <TableRow key={doc.id}>
                        <TableCell className="font-medium flex items-center gap-2">
                          <File className="w-4 h-4 text-muted-foreground" />
                          {doc.name}
                        </TableCell>
                        <TableCell className="text-muted-foreground">{documentTypeLabel(doc.type)}</TableCell>
                        <TableCell className="text-muted-foreground">{doc.description || "—"}</TableCell>
                        <TableCell className="text-muted-foreground">{format(new Date(doc.createdAt), "MMM d, yyyy")}</TableCell>
                        <TableCell className="text-right">
                          {doc.objectPath ? (
                            <a
                              href={apiUrl(`/policies/${id}/documents/${doc.id}/download`)}
                              target="_blank"
                              rel="noreferrer"
                            >
                              <Button variant="ghost" size="icon" className="h-8 w-8">
                                <Download className="w-4 h-4" />
                              </Button>
                            </a>
                          ) : null}
                          <Button variant="ghost" size="icon" onClick={() => onRemoveDoc(doc.id)} className="h-8 w-8 text-destructive hover:text-destructive">
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>
          </div>
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">Renewal Timeline</h2>
          {policy.expirationDate && (
            <span className="text-sm text-muted-foreground">
              Expires {format(new Date(policy.expirationDate), "MMM d, yyyy")}
            </span>
          )}
        </div>
        <div className="bg-card rounded-md border">
          {!suspenses || suspenses.length === 0 ? (
            <div className="p-4 text-center text-sm text-muted-foreground">
              No renewal suspenses yet. They are generated automatically once the
              policy is active with an expiration date.
            </div>
          ) : (
            <div className="divide-y">
              {suspenses.map((s) => {
                const tone = suspenseTone(s.dueDate, s.status, colorSettings);
                const styles = TONE_STYLES[tone];
                return (
                  <div
                    key={s.id}
                    className={`flex items-center gap-4 p-4 ${styles.row}`}
                  >
                    <span
                      className={`h-3 w-3 rounded-full shrink-0 ${styles.dot}`}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="font-medium">
                        {SUSPENSE_MILESTONE_LABELS[s.milestone]}
                      </div>
                      <div className="flex items-center gap-3 mt-1 text-xs text-muted-foreground flex-wrap">
                        <span>
                          Due {format(new Date(s.dueDate), "MMM d, yyyy")}
                        </span>
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 font-medium ${styles.badge}`}
                        >
                          {dueLabel(s.dueDate, s.status)}
                        </span>
                        <span>{s.agentName ?? "Unassigned"}</span>
                      </div>
                      {s.note && (
                        <p className="mt-2 text-sm text-foreground/80 bg-muted/50 rounded px-2 py-1">
                          {s.note}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <ComposeEmailDialog
                        policyId={policy.id}
                        suspenseId={s.id}
                        milestone={s.milestone}
                        policyNumber={policy.policyNumber}
                        clientName={policy.clientName}
                        carrierName={policy.carrier ?? undefined}
                        carrierEmail={policy.underwriterEmail ?? undefined}
                        agentName={s.agentName ?? policy.agent ?? undefined}
                        expirationDate={policy.expirationDate ?? undefined}
                        trigger={
                          <Button variant="ghost" size="icon" title="Compose email">
                            <Mail className="w-4 h-4" />
                          </Button>
                        }
                      />
                      <Button
                        variant={s.status === "complete" ? "ghost" : "default"}
                        size="sm"
                        onClick={() => toggleSuspense(s.id, s.status)}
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
      </div>

      <div>
        <h2 className="text-lg font-semibold mb-4">Sent Emails</h2>
        <div className="bg-card rounded-md border">
          {!emails || emails.length === 0 ? (
            <div className="p-4 text-center text-sm text-muted-foreground">
              No emails sent for this policy yet.
            </div>
          ) : (
            <div className="divide-y">
              {emails.map((e) => (
                <div key={e.id} className="p-4">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="font-medium">{e.subject}</div>
                    <span className="text-xs text-muted-foreground">
                      {format(new Date(e.createdAt), "MMM d, yyyy h:mm a")}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 mt-1 text-xs text-muted-foreground flex-wrap">
                    <span>To {e.recipient}</span>
                    <span className="inline-flex items-center rounded-full px-2 py-0.5 font-medium bg-secondary text-secondary-foreground">
                      {RECIPIENT_TYPE_LABELS[e.recipientType] ?? e.recipientType}
                    </span>
                    {e.sentBy && <span>Sent by {e.sentBy}</span>}
                  </div>
                  <p className="mt-2 text-sm text-foreground/80 whitespace-pre-wrap line-clamp-4">
                    {e.body}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
