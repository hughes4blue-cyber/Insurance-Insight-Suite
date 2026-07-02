import { useEffect, useState } from "react";
import { useRoute, useLocation, Link } from "wouter";
import {
  useListPolicies,
  useListPolicyDocuments,
  getListPolicyDocumentsQueryKey,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatCurrency } from "@/lib/utils";
import { format } from "date-fns";
import { Loader2, ArrowLeft, ExternalLink, File } from "lucide-react";
import {
  CHANNEL_LABELS,
  CLIENT_TYPE_LABELS,
  POLICY_STATUS_LABELS,
  RENEWAL_STATUS_LABELS,
  coverageLineLabel,
  documentTypeLabel,
} from "@/lib/constants";
import { normalizeInsuredKey, summarizeSegment } from "@/lib/insured";

export default function InsuredDetail() {
  const [, params] = useRoute("/insureds/:name");
  const [, setLocation] = useLocation();
  const name = params?.name ? decodeURIComponent(params.name) : "";

  const { data: policies, isLoading, error } = useListPolicies({});
  const nameKey = normalizeInsuredKey(name);
  const clientPolicies = (policies ?? []).filter(
    (p) => normalizeInsuredKey(p.clientName) === nameKey,
  );

  const [selectedId, setSelectedId] = useState<number | null>(null);
  useEffect(() => {
    if (clientPolicies.length && selectedId === null) {
      setSelectedId(clientPolicies[0].id);
    }
  }, [clientPolicies, selectedId]);

  const selected = clientPolicies.find((p) => p.id === selectedId) ?? null;

  const { data: documents } = useListPolicyDocuments(selected?.id ?? 0, {
    query: {
      enabled: !!selected?.id,
      queryKey: getListPolicyDocumentsQueryKey(selected?.id ?? 0),
    },
  });

  if (isLoading)
    return (
      <div className="p-8 flex justify-center">
        <Loader2 className="animate-spin w-8 h-8 text-primary" />
      </div>
    );
  if (error) return <div className="p-8 text-destructive">Failed to load insured.</div>;
  if (!clientPolicies.length)
    return (
      <div className="flex-1 p-8 max-w-5xl mx-auto w-full">
        <Button variant="ghost" onClick={() => setLocation("/insureds")} className="mb-4">
          <ArrowLeft className="w-4 h-4 mr-2" /> Back to Insureds
        </Button>
        <div className="text-muted-foreground">No policies found for {name}.</div>
      </div>
    );


  return (
    <div className="flex-1 p-8 max-w-5xl mx-auto w-full bg-background overflow-auto space-y-8">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" onClick={() => setLocation("/insureds")}>
          <ArrowLeft className="w-4 h-4" />
        </Button>
        <div className="flex-1">
          <h1 className="text-3xl font-bold tracking-tight">{name}</h1>
          <p className="text-muted-foreground">
            {summarizeSegment(clientPolicies.map((p) => p.channel), CHANNEL_LABELS)} •{" "}
            {summarizeSegment(clientPolicies.map((p) => p.clientType), CLIENT_TYPE_LABELS)} •{" "}
            {clientPolicies.length}{" "}
            {clientPolicies.length === 1 ? "policy" : "policies"}
          </p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-end gap-4">
        <div className="flex-1 max-w-md">
          <label className="text-sm font-medium">Policy</label>
          <Select
            value={selectedId != null ? String(selectedId) : ""}
            onValueChange={(v) => setSelectedId(parseInt(v, 10))}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {clientPolicies.map((p) => (
                <SelectItem key={p.id} value={String(p.id)}>
                  {coverageLineLabel(p.type)} — {p.policyNumber}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {selected && (
          <Link href={`/policies/${selected.id}`}>
            <Button variant="outline">
              <ExternalLink className="w-4 h-4 mr-2" /> Open full policy
            </Button>
          </Link>
        )}
      </div>

      {selected && (
        <>
          <div className="bg-card rounded-md border p-6">
            <h2 className="text-lg font-semibold mb-4">Policy Summary</h2>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
              <SummaryField label="Policy Number" value={selected.policyNumber} />
              <SummaryField label="Coverage Line" value={coverageLineLabel(selected.type)} />
              <SummaryField
                label="Status"
                value={POLICY_STATUS_LABELS[selected.status] ?? selected.status}
              />
              <SummaryField label="Carrier" value={selected.carrier ?? "—"} />
              <SummaryField
                label="Effective"
                value={selected.effectiveDate ? format(new Date(selected.effectiveDate), "MMM d, yyyy") : "—"}
              />
              <SummaryField
                label="Expiration"
                value={selected.expirationDate ? format(new Date(selected.expirationDate), "MMM d, yyyy") : "—"}
              />
              <SummaryField label="Annual Premium" value={formatCurrency(selected.annualPremium ?? 0)} />
              <SummaryField label="Balance" value={formatCurrency(selected.balance ?? 0)} />
              <SummaryField
                label="Renewal Status"
                value={
                  selected.renewalStatus
                    ? RENEWAL_STATUS_LABELS[selected.renewalStatus] ?? selected.renewalStatus
                    : "—"
                }
              />
            </div>
          </div>

          <div>
            <h2 className="text-lg font-semibold mb-4">Document Repository</h2>
            <div className="bg-card rounded-md border">
              {!documents || documents.length === 0 ? (
                <div className="p-4 text-center text-sm text-muted-foreground">
                  No documents attached.
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Description</TableHead>
                      <TableHead>Date Added</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {documents.map((doc) => (
                      <TableRow key={doc.id}>
                        <TableCell className="font-medium flex items-center gap-2">
                          <File className="w-4 h-4 text-muted-foreground" />
                          {doc.name}
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {documentTypeLabel(doc.type)}
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {doc.description || "—"}
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {format(new Date(doc.createdAt), "MMM d, yyyy")}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function SummaryField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-sm font-medium mt-0.5">{value}</div>
    </div>
  );
}
