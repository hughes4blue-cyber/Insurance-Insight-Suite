import {
  useGetRenewalReport,
  useGetColorSettings,
} from "@workspace/api-client-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Loader2 } from "lucide-react";
import { Link } from "wouter";
import { format } from "date-fns";
import { useState } from "react";
import { SUSPENSE_MILESTONE_LABELS, coverageLineLabel } from "@/lib/constants";
import { suspenseTone, TONE_STYLES, dueLabel } from "@/lib/suspense";
import type { Suspense } from "@workspace/api-client-react";

export default function Reports() {
  const [coverageLine, setCoverageLine] = useState<string>("all");
  const { data, isLoading, error } = useGetRenewalReport(
    coverageLine === "all" ? undefined : { coverageLine },
  );
  const { data: settings } = useGetColorSettings();

  if (isLoading) {
    return (
      <div className="flex-1 p-8 flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex-1 p-8 text-destructive">
        Failed to load renewal report.
      </div>
    );
  }

  const itemRow = (s: Suspense) => {
    const tone = suspenseTone(s.dueDate, s.status, settings);
    return (
      <TableRow key={s.id} className={TONE_STYLES[tone].row}>
        <TableCell className="font-medium">
          <Link
            href={`/policies/${s.policyId}`}
            className="text-primary hover:underline"
          >
            {s.policyNumber}
          </Link>
        </TableCell>
        <TableCell>{s.clientName}</TableCell>
        <TableCell>{coverageLineLabel(s.type)}</TableCell>
        <TableCell>{SUSPENSE_MILESTONE_LABELS[s.milestone]}</TableCell>
        <TableCell>{s.agentName ?? "Unassigned"}</TableCell>
        <TableCell>{format(new Date(s.dueDate), "MMM d, yyyy")}</TableCell>
        <TableCell>
          <span
            className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${TONE_STYLES[tone].badge}`}
          >
            {dueLabel(s.dueDate, s.status)}
          </span>
        </TableCell>
      </TableRow>
    );
  };

  return (
    <div className="flex-1 p-8 max-w-7xl mx-auto w-full bg-muted/20 overflow-auto space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Renewal Report</h1>
          <p className="text-muted-foreground mt-2">
            Renewal suspense progress by milestone and agent.
          </p>
        </div>
        <Select value={coverageLine} onValueChange={setCoverageLine}>
          <SelectTrigger className="w-[220px]">
            <SelectValue placeholder="All Coverage Lines" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Coverage Lines</SelectItem>
            {data.availableCoverageLines.map((val) => (
              <SelectItem key={val} value={val}>
                {coverageLineLabel(val)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Open</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{data.totalOpen}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Overdue</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-red-600">
              {data.totalOverdue}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Due Soon</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-amber-500">
              {data.totalDueSoon}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Complete</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-600">
              {data.totalComplete}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">At-Risk Policies</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{data.atRiskPolicies}</div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-card rounded-md border shadow-sm">
          <div className="px-4 py-3 border-b font-semibold">By Agent</div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Agent</TableHead>
                <TableHead className="text-right">Open</TableHead>
                <TableHead className="text-right">Overdue</TableHead>
                <TableHead className="text-right">Due Soon</TableHead>
                <TableHead className="text-right">Upcoming</TableHead>
                <TableHead className="text-right">Complete</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.byAgent.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-muted-foreground">
                    No data
                  </TableCell>
                </TableRow>
              ) : (
                data.byAgent.map((a) => (
                  <TableRow key={a.agentName}>
                    <TableCell className="font-medium">{a.agentName}</TableCell>
                    <TableCell className="text-right">{a.open}</TableCell>
                    <TableCell className="text-right text-red-600">
                      {a.overdue}
                    </TableCell>
                    <TableCell className="text-right text-amber-500">
                      {a.dueSoon}
                    </TableCell>
                    <TableCell className="text-right">{a.upcoming}</TableCell>
                    <TableCell className="text-right">{a.complete}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>

        <div className="bg-card rounded-md border shadow-sm">
          <div className="px-4 py-3 border-b font-semibold">By Milestone</div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Milestone</TableHead>
                <TableHead className="text-right">Open</TableHead>
                <TableHead className="text-right">Overdue</TableHead>
                <TableHead className="text-right">Complete</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.byMilestone.map((m) => (
                <TableRow key={m.milestone}>
                  <TableCell className="font-medium">
                    {SUSPENSE_MILESTONE_LABELS[m.milestone]}
                  </TableCell>
                  <TableCell className="text-right">{m.open}</TableCell>
                  <TableCell className="text-right text-red-600">
                    {m.overdue}
                  </TableCell>
                  <TableCell className="text-right">{m.complete}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        <div className="bg-card rounded-md border shadow-sm">
          <div className="px-4 py-3 border-b font-semibold">
            By Coverage Line
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Coverage</TableHead>
                <TableHead className="text-right">Open</TableHead>
                <TableHead className="text-right">Overdue</TableHead>
                <TableHead className="text-right">Complete</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.byCoverageLine.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={4}
                    className="text-center text-muted-foreground"
                  >
                    No data
                  </TableCell>
                </TableRow>
              ) : (
                data.byCoverageLine.map((c) => (
                  <TableRow key={c.type ?? "none"}>
                    <TableCell className="font-medium">
                      {coverageLineLabel(c.type)}
                    </TableCell>
                    <TableCell className="text-right">{c.open}</TableCell>
                    <TableCell className="text-right text-red-600">
                      {c.overdue}
                    </TableCell>
                    <TableCell className="text-right">{c.complete}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      <div className="bg-card rounded-md border shadow-sm">
        <div className="px-4 py-3 border-b font-semibold">
          Overdue Suspenses ({data.overdueItems.length})
        </div>
        {data.overdueItems.length === 0 ? (
          <div className="p-6 text-center text-muted-foreground">
            No overdue suspenses.
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Policy</TableHead>
                <TableHead>Client</TableHead>
                <TableHead>Coverage</TableHead>
                <TableHead>Milestone</TableHead>
                <TableHead>Agent</TableHead>
                <TableHead>Due</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>{data.overdueItems.map(itemRow)}</TableBody>
          </Table>
        )}
      </div>

      <div className="bg-card rounded-md border shadow-sm">
        <div className="px-4 py-3 border-b font-semibold">
          Upcoming Suspenses ({data.upcomingItems.length})
        </div>
        {data.upcomingItems.length === 0 ? (
          <div className="p-6 text-center text-muted-foreground">
            No upcoming suspenses.
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Policy</TableHead>
                <TableHead>Client</TableHead>
                <TableHead>Coverage</TableHead>
                <TableHead>Milestone</TableHead>
                <TableHead>Agent</TableHead>
                <TableHead>Due</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>{data.upcomingItems.map(itemRow)}</TableBody>
          </Table>
        )}
      </div>
    </div>
  );
}
