import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetRevenueDashboardQueryKey,
  getGetRevenueSourceQueryKey,
  getListRevenueTransactionsQueryKey,
  type RevenueImportIssue,
  type RevenueImportPreview,
  type RevenueImportRecord,
  useImportRevenueData,
  usePreviewRevenueImport,
} from "@workspace/api-client-react";
import { Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";

const numericFields = new Set([
  "annualPremium",
  "agencyCommissionAmount",
  "agencyCommissionPercent",
  "premiumCollected",
  "balance",
  "pastDueBalance",
  "amount",
]);

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field.trim());
      field = "";
    } else if (char === "\n") {
      row.push(field.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      field = "";
    } else if (char !== "\r") {
      field += char;
    }
  }
  row.push(field.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

function recordsFromCsv(text: string): {
  records: RevenueImportRecord[];
  issues: RevenueImportIssue[];
} {
  const [headerRow, ...dataRows] = parseCsv(text);
  if (!headerRow) throw new Error("The CSV file is empty");
  const headers = headerRow.map((header) => header.trim());
  for (const required of ["recordKind", "sourceRecordId"]) {
    if (!headers.includes(required)) throw new Error(`Missing required column: ${required}`);
  }
  const issues: RevenueImportIssue[] = [];
  const records: RevenueImportRecord[] = [];
  dataRows.forEach((values, rowIndex) => {
    const csvRow = rowIndex + 2;
    const record: Record<string, string | number> = {};
    headers.forEach((header, columnIndex) => {
      const value = values[columnIndex]?.trim();
      if (!value) return;
      if (numericFields.has(header)) {
        const number = Number(value.replace(/[$,]/g, ""));
        if (!Number.isFinite(number)) {
          issues.push({ csvRow, field: header, message: "Must be a number" });
          return;
        }
        record[header] = number;
      } else {
        record[header] = value;
      }
    });
    record.csvRow = csvRow;
    const kind = record.recordKind;
    const required =
      kind === "policy"
        ? ["sourceRecordId", "policyNumber", "clientName", "policyType", "channel", "clientType"]
        : ["sourceRecordId", "policySourceRecordId", "amount", "transactionDate"];
    if (
      kind !== "policy" &&
      kind !== "premium_payment" &&
      kind !== "agency_revenue_received" &&
      kind !== "broker_commission_paid"
    ) {
      issues.push({
        csvRow,
        field: "recordKind",
        message: "Use policy, premium_payment, agency_revenue_received, or broker_commission_paid",
      });
      return;
    }
    for (const field of required) {
      if (record[field] == null || record[field] === "") {
        issues.push({ csvRow, field, message: "Required value is missing" });
      }
    }
    if (!issues.some((item) => item.csvRow === csvRow)) {
      records.push(record as unknown as RevenueImportRecord);
    }
  });
  return { records, issues };
}

interface ImportRevenueDialogProps {
  configuredSource: string | null;
}

export function ImportRevenueDialog({ configuredSource }: ImportRevenueDialogProps) {
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState(configuredSource ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [records, setRecords] = useState<RevenueImportRecord[]>([]);
  const [preview, setPreview] = useState<RevenueImportPreview | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const importData = useImportRevenueData();
  const previewImport = usePreviewRevenueImport();
  const busy = importData.isPending || previewImport.isPending;

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen && !busy) {
      setFile(null);
      setRecords([]);
      setPreview(null);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  useEffect(() => {
    if (configuredSource) setSource(configuredSource);
  }, [configuredSource]);

  const invalidateRevenue = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: getGetRevenueSourceQueryKey() }),
      queryClient.invalidateQueries({ queryKey: getGetRevenueDashboardQueryKey({ side: "all" }) }),
      queryClient.invalidateQueries({ queryKey: getGetRevenueDashboardQueryKey({ side: "wholesale" }) }),
      queryClient.invalidateQueries({ queryKey: getGetRevenueDashboardQueryKey({ side: "retail" }) }),
      queryClient.invalidateQueries({ queryKey: getListRevenueTransactionsQueryKey({ side: "all" }) }),
    ]);
  };

  const handlePreview = async () => {
    const confirmedSource = source.trim();
    if (!confirmedSource || !file) {
      toast({ title: "Enter a source name and choose a CSV file", variant: "destructive" });
      return;
    }
    try {
      const parsed = recordsFromCsv(await file.text());
      if (parsed.records.length === 0 && parsed.issues.length === 0) {
        throw new Error("The CSV file has no data rows");
      }
      const serverPreview =
        parsed.records.length > 0
          ? await previewImport.mutateAsync({
              data: { source: confirmedSource, records: parsed.records },
            })
          : {
              source: confirmedSource,
              policiesCreated: 0,
              policiesUpdated: 0,
              transactionsCreated: 0,
              transactionsUpdated: 0,
              totalAnnualPremium: 0,
              totalTransactionAmount: 0,
              issues: [],
              canApply: false,
              confirmationToken: "",
            };
      setRecords(parsed.records);
      setPreview({
        ...serverPreview,
        issues: [...parsed.issues, ...serverPreview.issues],
        canApply: parsed.issues.length === 0 && serverPreview.canApply,
      });
    } catch (error) {
      toast({
        title: "Preview failed",
        description: error instanceof Error ? error.message : "Check the CSV and try again.",
        variant: "destructive",
      });
    }
  };

  const handleImport = async () => {
    if (!preview?.canApply) return;
    try {
      const result = await importData.mutateAsync({
        data: {
          source: preview.source,
          records,
          confirmationToken: preview.confirmationToken,
        },
      });
      await invalidateRevenue();
      toast({
        title: "Financial data imported",
        description: `${result.policiesCreated} policies added, ${result.policiesUpdated} policies updated, ${result.transactionsCreated} transactions added, ${result.transactionsUpdated} transactions updated.`,
      });
      setOpen(false);
      setFile(null);
      setRecords([]);
      setPreview(null);
      if (inputRef.current) inputRef.current.value = "";
    } catch (error) {
      toast({
        title: "Import failed",
        description: error instanceof Error ? error.message : "Check the CSV and try again.",
        variant: "destructive",
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Upload className="mr-2 h-4 w-4" />
          Import Financials
        </Button>
      </DialogTrigger>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import financial source</DialogTitle>
          <DialogDescription>
            Confirm the authoritative source, then upload its structured CSV export. Re-importing
            the same source record IDs updates existing records.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label htmlFor="financial-source">Authoritative source</Label>
            <Input
              id="financial-source"
              value={source}
              onChange={(event) => setSource(event.target.value)}
              placeholder="Example: Applied Epic monthly export"
              maxLength={80}
              disabled={configuredSource != null || preview != null}
            />
            {configuredSource && (
              <p className="text-xs text-muted-foreground">
                This source is locked to keep repeated imports idempotent.
              </p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="financial-file">CSV export</Label>
            <Input
              ref={inputRef}
              id="financial-file"
              type="file"
              accept=".csv,text/csv"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              disabled={preview != null}
            />
            <p className="text-xs text-muted-foreground">
              Required columns: recordKind and sourceRecordId. Policy rows also require
              policyNumber, clientName, policyType, channel, and clientType. Transaction rows
              require amount, transactionDate, and policySourceRecordId to reconcile them.
            </p>
          </div>
          {preview && (
            <div className="space-y-3 rounded-lg border bg-muted/30 p-4">
              <div>
                <h3 className="font-medium">Import preview</h3>
                <p className="text-sm text-muted-foreground">
                  No report data has changed. Review this summary before applying.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                <div><span className="text-muted-foreground">Policies added</span><p className="text-lg font-semibold">{preview.policiesCreated}</p></div>
                <div><span className="text-muted-foreground">Policies updated</span><p className="text-lg font-semibold">{preview.policiesUpdated}</p></div>
                <div><span className="text-muted-foreground">Transactions added</span><p className="text-lg font-semibold">{preview.transactionsCreated}</p></div>
                <div><span className="text-muted-foreground">Transactions updated</span><p className="text-lg font-semibold">{preview.transactionsUpdated}</p></div>
              </div>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div><span className="text-muted-foreground">Annual premium in file</span><p className="font-semibold">{preview.totalAnnualPremium.toLocaleString(undefined, { style: "currency", currency: "USD" })}</p></div>
                <div><span className="text-muted-foreground">Transaction total in file</span><p className="font-semibold">{preview.totalTransactionAmount.toLocaleString(undefined, { style: "currency", currency: "USD" })}</p></div>
              </div>
              {preview.issues.length > 0 && (
                <div className="space-y-2">
                  <p className="text-sm font-medium text-destructive">
                    Fix {preview.issues.length} issue{preview.issues.length === 1 ? "" : "s"} before importing
                  </p>
                  <div className="max-h-40 overflow-y-auto rounded border bg-background">
                    {preview.issues.map((item, index) => (
                      <div key={`${item.csvRow}-${item.field}-${index}`} className="border-b px-3 py-2 text-sm last:border-0">
                        <span className="font-medium">Row {item.csvRow}, {item.field}:</span>{" "}
                        {item.message}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
        <DialogFooter>
          {preview ? (
            <>
              <Button variant="outline" onClick={() => { setPreview(null); setRecords([]); }} disabled={busy}>
                Choose another file
              </Button>
              <Button onClick={handleImport} disabled={busy || !preview.canApply}>
                {importData.isPending ? "Importing..." : "Confirm & Apply Import"}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>Cancel</Button>
              <Button onClick={handlePreview} disabled={busy}>
                {previewImport.isPending ? "Previewing..." : "Preview Import"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}