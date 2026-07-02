import { useGetRenewalsSummary } from "@workspace/api-client-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatCurrency, formatPercent } from "@/lib/utils";
import { Loader2, Mail } from "lucide-react";
import { RENEWAL_STATUS_LABELS, coverageLineLabel } from "@/lib/constants";
import { ComposeEmailDialog } from "@/components/compose-email-dialog";
import { Link } from "wouter";
import { format } from "date-fns";
import { useMemo, useState } from "react";

export default function Renewals() {
  const { data, isLoading, error } = useGetRenewalsSummary();
  const [coverageLine, setCoverageLine] = useState<string>("all");

  const coverageLineOptions = useMemo(() => {
    if (!data) return [] as string[];
    const set = new Set<string>();
    for (const item of data.items) {
      if (item.type) set.add(item.type);
    }
    return Array.from(set).sort((a, b) => coverageLineLabel(a).localeCompare(coverageLineLabel(b)));
  }, [data]);

  const filteredItems = useMemo(() => {
    if (!data) return [];
    if (coverageLine === "all") return data.items;
    return data.items.filter(item => item.type === coverageLine);
  }, [data, coverageLine]);

  if (isLoading) {
    return (
      <div className="flex-1 p-8 flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (error || !data) {
    return <div className="flex-1 p-8 text-destructive">Failed to load renewals.</div>;
  }

  return (
    <div className="flex-1 p-8 max-w-7xl mx-auto w-full flex flex-col h-full bg-muted/20">
      <div className="mb-8 shrink-0">
        <h1 className="text-3xl font-bold tracking-tight">Renewals</h1>
        <p className="text-muted-foreground mt-2">Upcoming expirations in the next 3 months.</p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8 shrink-0">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium">Expiring Count</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold">{data.expiringCount}</div></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium">Expiring Premium</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold">{formatCurrency(data.expiringPremium)}</div></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium">Renewed</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold text-primary">{data.renewedCount || 0}</div></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium">Marketing</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold text-amber-500">{data.marketingCount || 0}</div></CardContent>
        </Card>
      </div>

      <div className="flex items-center gap-4 mb-4 shrink-0">
        <Select value={coverageLine} onValueChange={setCoverageLine}>
          <SelectTrigger className="w-[220px]">
            <SelectValue placeholder="All Coverage Lines" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Coverage Lines</SelectItem>
            {coverageLineOptions.map(val => (
              <SelectItem key={val} value={val}>{coverageLineLabel(val)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex-1 overflow-auto bg-card rounded-md border shadow-sm">
        {filteredItems.length === 0 ? (
          <div className="p-8 text-muted-foreground text-center">No upcoming renewals found.</div>
        ) : (
          <Table>
            <TableHeader className="sticky top-0 bg-card z-10">
              <TableRow>
                <TableHead>Policy</TableHead>
                <TableHead>Client</TableHead>
                <TableHead>Coverage Line</TableHead>
                <TableHead>Expiration</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Expiring Prem</TableHead>
                <TableHead className="text-right">% Increase</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredItems.map(item => (
                <TableRow key={item.id}>
                  <TableCell className="font-medium">
                    <Link href={`/policies/${item.id}`} className="hover:underline text-primary">
                      {item.policyNumber}
                    </Link>
                  </TableCell>
                  <TableCell>{item.clientName}</TableCell>
                  <TableCell>{coverageLineLabel(item.type)}</TableCell>
                  <TableCell>{format(new Date(item.expirationDate), 'MMM d, yyyy')}</TableCell>
                  <TableCell>
                    <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium bg-secondary text-secondary-foreground">
                      {RENEWAL_STATUS_LABELS[item.renewalStatus]}
                    </span>
                  </TableCell>
                  <TableCell className="text-right">{formatCurrency(item.expiringPremium)}</TableCell>
                  <TableCell className="text-right">{item.renewalIncreasePercent != null ? formatPercent(item.renewalIncreasePercent) : '-'}</TableCell>
                  <TableCell className="text-right">
                    <ComposeEmailDialog
                      policyId={item.id}
                      policyNumber={item.policyNumber}
                      clientName={item.clientName}
                      carrierName={item.carrier ?? undefined}
                      expirationDate={item.expirationDate}
                      trigger={
                        <Button variant="ghost" size="icon" title="Compose email">
                          <Mail className="w-4 h-4" />
                        </Button>
                      }
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
    </div>
  );
}
