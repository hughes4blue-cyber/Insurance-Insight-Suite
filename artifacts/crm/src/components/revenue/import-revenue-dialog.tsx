import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetRevenueDashboardQueryKey,
  getGetRevenueSourceQueryKey,
  getListRevenueTransactionsQueryKey,
  type RevenueImportRecord,
  useImportRevenueData,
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

function recordsFromCsv(text: string): RevenueImportRecord[] {
  const [headerRow, ...dataRows] = parseCsv(text);
  if (!headerRow) throw new Error("The CSV file is empty");
  const headers = headerRow.map((header) => header.trim());
  for (const required of ["recordKind", "sourceRecordId"]) {
    if (!headers.includes(required)) throw new Error(`Missing required column: ${required}`);
  }
  return dataRows.map((values, rowIndex) => {
    const record: Record<string, string | number> = {};
    headers.forEach((header, columnIndex) => {
      const value = values[columnIndex]?.trim();
      if (!value) return;
      if (numericFields.has(header)) {
        const number = Number(value.replace(/[$,]/g, ""));
        if (!Number.isFinite(number)) {
          throw new Error(`Row ${rowIndex + 2}: ${header} must be a number`);
        }
        record[header] = number;
      } else {
        record[header] = value;
      }
    });
    return record as unknown as RevenueImportRecord;
  });
}

interface ImportRevenueDialogProps {
  configuredSource: string | null;
}

export function ImportRevenueDialog({ configuredSource }: ImportRevenueDialogProps) {
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState(configuredSource ?? "");
  const [file, setFile] = useState<File | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const importData = useImportRevenueData();
  const busy = importData.isPending;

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

  const handleImport = async () => {
    const confirmedSource = source.trim();
    if (!confirmedSource || !file) {
      toast({ title: "Enter a source name and choose a CSV file", variant: "destructive" });
      return;
    }
    try {
      const records = recordsFromCsv(await file.text());
      if (records.length === 0) throw new Error("The CSV file has no data rows");
      const result = await importData.mutateAsync({
        data: { source: confirmedSource, records },
      });
      await invalidateRevenue();
      toast({
        title: "Financial data imported",
        description: `${result.policiesCreated} policies added, ${result.policiesUpdated} policies updated, ${result.transactionsCreated} transactions added, ${result.transactionsUpdated} transactions updated.`,
      });
      setOpen(false);
      setFile(null);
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
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Upload className="mr-2 h-4 w-4" />
          Import Financials
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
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
              disabled={configuredSource != null}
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
            />
            <p className="text-xs text-muted-foreground">
              Required columns: recordKind and sourceRecordId. Policy rows also require
              policyNumber, clientName, policyType, channel, and clientType. Transaction rows
              require amount, transactionDate, and policySourceRecordId to reconcile them.
            </p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={handleImport} disabled={busy}>
            {busy ? "Importing..." : "Confirm & Import"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}