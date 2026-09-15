import { useState, useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useGetRevenueDashboard,
  useListBrokers,
  useGetRevenueSource,
  useRunRevenueSync,
  useUpdateRevenueSync,
  RevenueBusinessSideFilter,
  getGetRevenueDashboardQueryKey,
  getGetRevenueSourceQueryKey,
  getListBrokersQueryKey
} from "@workspace/api-client-react";
import { CSVLink } from "react-csv";
import {
  AreaChart, Area, BarChart, Bar,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer
} from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  RefreshCw, ChevronDown, Check, Sun, Moon, Download, Printer, AlertCircle, Database
} from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import { RecordTransactionDialog } from "@/components/revenue/record-transaction-dialog";
import { BrokerDirectory } from "@/components/revenue/broker-directory";
import { LedgerEntries } from "@/components/revenue/ledger-entries";
import { ImportRevenueDialog } from "@/components/revenue/import-revenue-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";

const CHART_COLORS = {
  blue: "#0079F2",
  purple: "#795EFF",
  green: "#009118",
  red: "#A60808",
  pink: "#ec4899",
};
const INTERVAL_OPTIONS = [
  { label: "Every 5 min", ms: 5 * 60 * 1000 },
  { label: "Every 15 min", ms: 15 * 60 * 1000 },
  { label: "Every 1 hour", ms: 60 * 60 * 1000 },
  { label: "Every 24 hours", ms: 24 * 60 * 60 * 1000 },
];

function CustomTooltip({ active, payload, label }: any) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div
      style={{
        backgroundColor: "#fff",
        borderRadius: "6px",
        padding: "10px 14px",
        border: "1px solid #e0e0e0",
        color: "#1a1a1a",
        fontSize: "13px",
      }}
    >
      <div style={{ marginBottom: "6px", fontWeight: 500, display: "flex", alignItems: "center", gap: "6px" }}>
        {payload.length === 1 && payload[0].color && payload[0].color !== "#ffffff" && (
          <span style={{ display: "inline-block", width: "10px", height: "10px", borderRadius: "2px", backgroundColor: payload[0].color, flexShrink: 0 }} />
        )}
        {label}
      </div>
      {payload.map((entry: any, index: number) => (
        <div key={index} style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "3px" }}>
          {payload.length > 1 && entry.color && entry.color !== "#ffffff" && (
            <span style={{ display: "inline-block", width: "10px", height: "10px", borderRadius: "2px", backgroundColor: entry.color, flexShrink: 0 }} />
          )}
          <span style={{ color: "#444" }}>{entry.name}</span>
          <span style={{ marginLeft: "auto", fontWeight: 600 }}>
            {typeof entry.value === "number" ? formatCurrency(entry.value) : entry.value}
          </span>
        </div>
      ))}
    </div>
  );
}

function CustomLegend({ payload }: any) {
  if (!payload || payload.length === 0) return null;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: "8px 16px", fontSize: "13px", marginTop: "16px" }}>
      {payload.map((entry: any, index: number) => (
        <div key={index} style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <span style={{ display: "inline-block", width: "10px", height: "10px", borderRadius: "2px", backgroundColor: entry.color, flexShrink: 0 }} />
          <span className="text-muted-foreground font-medium">{entry.value}</span>
        </div>
      ))}
    </div>
  );
}

export default function RevenueDashboardPage() {
  const [isDark, setIsDark] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [isSpinning, setIsSpinning] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [selectedIntervalMs, setSelectedIntervalMs] = useState(5 * 60 * 1000);
  const [syncUrl, setSyncUrl] = useState("");
  const [syncIntervalMinutes, setSyncIntervalMinutes] = useState(1440);
  const dropdownRef = useRef<HTMLDivElement>(null);
  
  const [sideFilter, setSideFilter] = useState<RevenueBusinessSideFilter>("all");
  const selectedViewLabel =
    sideFilter === "all"
      ? "Complete Corporate View — Affinity Risk + Apex Risk"
      : sideFilter === "wholesale"
        ? "Affinity Risk — Wholesale"
        : "Apex Risk Insurance Solutions — Retail";

  const queryClient = useQueryClient();
  const { toast } = useToast();
  const updateSync = useUpdateRevenueSync();
  const runSync = useRunRevenueSync();

  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark);
  }, [isDark]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const { data: dashboard, isLoading: isDashboardLoading, isFetching: isDashboardFetching, dataUpdatedAt } = useGetRevenueDashboard(
    { side: sideFilter }
  );

  const { data: brokers, isLoading: isBrokersLoading, isFetching: isBrokersFetching } = useListBrokers();
  const { data: revenueSource } = useGetRevenueSource();

  useEffect(() => {
    if (revenueSource?.syncUrl) setSyncUrl(revenueSource.syncUrl);
    if (revenueSource?.syncIntervalMinutes) {
      setSyncIntervalMinutes(revenueSource.syncIntervalMinutes);
    }
  }, [revenueSource?.syncUrl, revenueSource?.syncIntervalMinutes]);

  const invalidateFinancials = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: getGetRevenueSourceQueryKey() }),
      queryClient.invalidateQueries({ queryKey: getGetRevenueDashboardQueryKey({ side: "all" }) }),
      queryClient.invalidateQueries({ queryKey: getGetRevenueDashboardQueryKey({ side: "wholesale" }) }),
      queryClient.invalidateQueries({ queryKey: getGetRevenueDashboardQueryKey({ side: "retail" }) }),
      queryClient.invalidateQueries({ queryKey: getListBrokersQueryKey() }),
    ]);
  };

  const saveSync = async (enabled: boolean) => {
    try {
      await updateSync.mutateAsync({
        data: { url: syncUrl.trim(), intervalMinutes: syncIntervalMinutes, enabled },
      });
      await invalidateFinancials();
      toast({ title: enabled ? "Scheduled financial sync connected" : "Scheduled sync disabled" });
    } catch (error) {
      toast({
        title: "Could not update financial sync",
        description: error instanceof Error ? error.message : "Check the connector settings.",
        variant: "destructive",
      });
    }
  };

  const syncNow = async () => {
    try {
      const result = await runSync.mutateAsync();
      await invalidateFinancials();
      toast({
        title: "Financial sync completed",
        description: `${result.policiesCreated + result.policiesUpdated} policies and ${result.transactionsCreated + result.transactionsUpdated} transactions reconciled.`,
      });
    } catch (error) {
      await queryClient.invalidateQueries({ queryKey: getGetRevenueSourceQueryKey() });
      toast({
        title: "Financial sync failed",
        description: error instanceof Error ? error.message : "Review the sync status for details.",
        variant: "destructive",
      });
    }
  };

  const loading = isDashboardLoading || isDashboardFetching;
  
  useEffect(() => {
    if (loading) {
      setIsSpinning(true);
      return;
    }
    const t = setTimeout(() => setIsSpinning(false), 600);
    return () => clearTimeout(t);
  }, [loading]);

  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(() => {
      queryClient.invalidateQueries({ queryKey: getGetRevenueDashboardQueryKey({ side: sideFilter }) });
      queryClient.invalidateQueries({ queryKey: getListBrokersQueryKey() });
    }, selectedIntervalMs);
    return () => clearInterval(interval);
  }, [autoRefresh, selectedIntervalMs, queryClient, sideFilter]);

  const handleRefresh = () => {
    queryClient.invalidateQueries({ queryKey: getGetRevenueDashboardQueryKey({ side: sideFilter }) });
    queryClient.invalidateQueries({ queryKey: getListBrokersQueryKey() });
  };

  const lastRefreshed = dataUpdatedAt
    ? (() => {
        const d = new Date(dataUpdatedAt);
        const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true }).toLowerCase();
        const date = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
        return `${time} on ${date}`;
      })()
    : null;

  const gridColor = isDark ? "rgba(255,255,255,0.08)" : "#e5e5e5";
  const tickColor = isDark ? "#98999C" : "#71717a";

  const showBrokers = sideFilter === "all" || sideFilter === "wholesale";

  return (
    <div className="flex-1 overflow-auto bg-background p-4 md:p-6 lg:p-8">
      <div className="max-w-[1400px] mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-4">
          <div className="pt-2">
            <h1 className="font-bold text-[32px]">Revenue Dashboard</h1>
            <p className="text-muted-foreground mt-1.5 text-[14px]">Financial performance, commissions, and collections</p>
            {revenueSource?.source && (
              <div className="flex flex-wrap items-center gap-1.5 mt-2">
                <span className="text-[12px] text-muted-foreground shrink-0">Authoritative source:</span>
                <span
                  className="text-[12px] font-bold rounded px-2 py-0.5 truncate print:!bg-[rgb(229,231,235)] print:!text-[rgb(75,85,99)]"
                  title={revenueSource.source}
                  style={{
                    maxWidth: "30ch",
                    backgroundColor: isDark ? "rgba(255,255,255,0.1)" : "rgb(229, 231, 235)",
                    color: isDark ? "#c8c9cc" : "rgb(75, 85, 99)",
                  }}
                >
                  {revenueSource.source}
                </span>
              </div>
            )}
            {revenueSource?.lastImportedAt && (
              <p className="text-[12px] text-muted-foreground mt-2">
                Last source import: {new Date(revenueSource.lastImportedAt).toLocaleString()}
              </p>
            )}
            {lastRefreshed && <p className="text-[12px] text-muted-foreground mt-2">Last refresh: {lastRefreshed}</p>}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2 print:hidden w-full md:w-auto">
            <RecordTransactionDialog>
              <Button>Record Transaction</Button>
            </RecordTransactionDialog>
            <ImportRevenueDialog configuredSource={revenueSource?.source ?? null} />

            <div className="relative" ref={dropdownRef}>
              <div
                className="flex items-center rounded-[6px] overflow-hidden h-[26px] text-[12px]"
                style={{
                  backgroundColor: isDark ? "rgba(255,255,255,0.1)" : "#F0F1F2",
                  color: isDark ? "#c8c9cc" : "#4b5563",
                }}
              >
                <button onClick={handleRefresh} disabled={loading} className="flex items-center gap-1 px-2 h-full hover:bg-black/5 dark:hover:bg-white/10 transition-colors disabled:opacity-50">
                  <RefreshCw className={`w-3.5 h-3.5 ${isSpinning ? "animate-spin" : ""}`} />
                  Refresh
                </button>
                <div className="w-px h-4 shrink-0" style={{ backgroundColor: isDark ? "rgba(255,255,255,0.15)" : "rgba(0,0,0,0.15)" }} />
                <button onClick={() => setDropdownOpen((o) => !o)} className="flex items-center justify-center px-1.5 h-full hover:bg-black/5 dark:hover:bg-white/10 transition-colors">
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
              </div>
              {dropdownOpen && (
                <div className="absolute top-full right-0 mt-1 w-48 bg-popover border border-border rounded-md shadow-md z-50 p-1">
                  <label className="flex items-center justify-between px-2 py-1.5 text-sm hover:bg-muted cursor-pointer rounded-sm">
                    <span>Auto-refresh</span>
                    <input type="checkbox" checked={autoRefresh} onChange={(e) => setAutoRefresh(e.target.checked)} className="rounded border-gray-300" />
                  </label>
                  <div className="h-px bg-border my-1" />
                  {INTERVAL_OPTIONS.map((opt) => (
                    <button
                      key={opt.ms}
                      onClick={() => {
                        setSelectedIntervalMs(opt.ms);
                        setAutoRefresh(true);
                        setDropdownOpen(false);
                      }}
                      className="w-full flex items-center justify-between px-2 py-1.5 text-sm hover:bg-muted rounded-sm"
                    >
                      <span>{opt.label}</span>
                      {selectedIntervalMs === opt.ms && <Check className="w-4 h-4 text-primary" />}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              onClick={() => window.print()}
              disabled={loading}
              className="flex items-center justify-center w-[26px] h-[26px] rounded-[6px] transition-colors disabled:opacity-50"
              style={{
                backgroundColor: isDark ? "rgba(255,255,255,0.1)" : "#F0F1F2",
                color: isDark ? "#c8c9cc" : "#4b5563",
              }}
              aria-label="Export as PDF"
            >
              <Printer className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setIsDark((d) => !d)}
              className="flex items-center justify-center w-[26px] h-[26px] rounded-[6px] transition-colors"
              style={{
                backgroundColor: isDark ? "rgba(255,255,255,0.1)" : "#F0F1F2",
                color: isDark ? "#c8c9cc" : "#4b5563",
              }}
              aria-label="Toggle dark mode"
            >
              {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap md:inline-flex gap-2 bg-muted/50 p-1 rounded-md w-full md:w-auto">
          {(["all", "wholesale", "retail"] as const).map(f => (
            <button
              key={f}
              onClick={() => setSideFilter(f)}
              className={`flex-1 md:flex-none px-4 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                sideFilter === f ? "bg-background shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {f === "all"
                ? "Complete Corporate View"
                : f === "wholesale"
                  ? "Affinity Risk — Wholesale"
                  : "Apex Risk — Retail"}
            </button>
          ))}
        </div>
        <div className="rounded-md border bg-card px-4 py-3">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Currently viewing
          </p>
          <p className="mt-1 text-sm font-semibold">{selectedViewLabel}</p>
        </div>

        <Card className="print:hidden">
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Database className="h-4 w-4" />
                  Scheduled source sync
                </CardTitle>
                <CardDescription>
                  Pull the same structured records from the selected platform on a schedule.
                </CardDescription>
              </div>
              <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                revenueSource?.syncStatus === "failed"
                  ? "bg-destructive/10 text-destructive"
                  : revenueSource?.syncEnabled
                    ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                    : "bg-muted text-muted-foreground"
              }`}>
                {revenueSource?.syncStatus ?? "disconnected"}
              </span>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {!revenueSource?.source ? (
              <p className="text-sm text-muted-foreground">
                Import a file once to confirm the authoritative source before connecting its API.
              </p>
            ) : (
              <>
                <div className="grid gap-4 md:grid-cols-[1fr_180px]">
                  <div className="space-y-2">
                    <Label htmlFor="financial-sync-url">Read-only JSON endpoint</Label>
                    <Input
                      id="financial-sync-url"
                      type="url"
                      value={syncUrl}
                      onChange={(event) => setSyncUrl(event.target.value)}
                      placeholder="https://accounting.example.com/api/financial-export"
                    />
                    <p className="text-xs text-muted-foreground">
                      Must return the import record array and use stable sourceRecordId values.
                    </p>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="financial-sync-interval">Run every</Label>
                    <select
                      id="financial-sync-interval"
                      value={syncIntervalMinutes}
                      onChange={(event) => setSyncIntervalMinutes(Number(event.target.value))}
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    >
                      <option value={60}>Hour</option>
                      <option value={360}>6 hours</option>
                      <option value={1440}>Day</option>
                      <option value={10080}>Week</option>
                    </select>
                  </div>
                </div>
                {!revenueSource.credentialConfigured && (
                  <div className="flex gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                    <span>
                      Add the server secret FINANCIAL_SYNC_BEARER_TOKEN before enabling sync.
                    </span>
                  </div>
                )}
                {revenueSource.syncError && (
                  <div className="flex gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{revenueSource.syncError}</span>
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-muted-foreground">
                    {revenueSource.syncLastSuccessAt
                      ? `Last success: ${new Date(revenueSource.syncLastSuccessAt).toLocaleString()}${revenueSource.syncLastRecordCount != null ? ` · ${revenueSource.syncLastRecordCount} records` : ""}`
                      : revenueSource.syncLastAttemptAt
                        ? `Last attempt: ${new Date(revenueSource.syncLastAttemptAt).toLocaleString()}`
                        : "No sync has run yet"}
                    {revenueSource.syncNextRunAt && (
                      <span> · Next run: {new Date(revenueSource.syncNextRunAt).toLocaleString()}</span>
                    )}
                  </div>
                  <div className="flex gap-2">
                    {revenueSource.syncEnabled && (
                      <Button
                        variant="outline"
                        onClick={() => void syncNow()}
                        disabled={runSync.isPending || revenueSource.syncStatus === "running"}
                      >
                        {runSync.isPending || revenueSource.syncStatus === "running" ? "Syncing..." : "Sync now"}
                      </Button>
                    )}
                    <Button
                      variant={revenueSource.syncEnabled ? "destructive" : "default"}
                      onClick={() => void saveSync(!revenueSource.syncEnabled)}
                      disabled={
                        updateSync.isPending ||
                        !syncUrl.trim() ||
                        (!revenueSource.syncEnabled && !revenueSource.credentialConfigured)
                      }
                    >
                      {revenueSource.syncEnabled ? "Disable sync" : "Connect & enable"}
                    </Button>
                  </div>
                </div>
              </>
            )}
          </CardContent>
        </Card>

        {/* KPIs */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card>
            <CardContent className="p-6">
              {loading ? (
                <>
                  <Skeleton className="h-4 w-24 mb-2" />
                  <Skeleton className="h-8 w-32" />
                </>
              ) : dashboard ? (
                <>
                  <p className="text-sm text-muted-foreground">Total Premium</p>
                  <p className="text-2xl font-bold mt-1" style={{ color: CHART_COLORS.blue }}>
                    {formatCurrency(dashboard.totalPremium)}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">Book value of active policies</p>
                </>
              ) : null}
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-6">
              {loading ? (
                <>
                  <Skeleton className="h-4 w-24 mb-2" />
                  <Skeleton className="h-8 w-32" />
                </>
              ) : dashboard ? (
                <>
                  <p className="text-sm text-muted-foreground">Expected Revenue</p>
                  <p className="text-2xl font-bold mt-1" style={{ color: CHART_COLORS.purple }}>
                    {formatCurrency(dashboard.expectedRevenue)}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">Total projected revenue</p>
                </>
              ) : null}
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-6">
              {loading ? (
                <>
                  <Skeleton className="h-4 w-24 mb-2" />
                  <Skeleton className="h-8 w-32" />
                </>
              ) : dashboard ? (
                <>
                  <p className="text-sm text-muted-foreground">Actual Revenue</p>
                  <p className="text-2xl font-bold mt-1" style={{ color: CHART_COLORS.blue }}>
                    {formatCurrency(dashboard.actualRevenue)}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">Cash received from carriers</p>
                </>
              ) : null}
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-6">
              {loading ? (
                <>
                  <Skeleton className="h-4 w-24 mb-2" />
                  <Skeleton className="h-8 w-32" />
                </>
              ) : dashboard ? (
                <>
                  <p className="text-sm text-muted-foreground">Collected Premium</p>
                  <p className="text-2xl font-bold mt-1" style={{ color: CHART_COLORS.blue }}>
                    {formatCurrency(dashboard.collectedPremium)}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">Cash collected from insureds</p>
                </>
              ) : null}
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-6">
              {loading ? (
                <>
                  <Skeleton className="h-4 w-24 mb-2" />
                  <Skeleton className="h-8 w-32" />
                </>
              ) : dashboard ? (
                <>
                  <p className="text-sm text-muted-foreground">Earned Revenue</p>
                  <p className="text-2xl font-bold mt-1" style={{ color: CHART_COLORS.blue }}>
                    {formatCurrency(dashboard.earnedRevenue)}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">Recognized over policy term</p>
                </>
              ) : null}
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-6">
              {loading ? (
                <>
                  <Skeleton className="h-4 w-24 mb-2" />
                  <Skeleton className="h-8 w-32" />
                </>
              ) : dashboard ? (
                <>
                  <p className="text-sm text-muted-foreground">Unearned Revenue</p>
                  <p className="text-2xl font-bold mt-1" style={{ color: CHART_COLORS.purple }}>
                    {formatCurrency(dashboard.unearnedRevenue)}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">Remaining unrecognized</p>
                </>
              ) : null}
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-6">
              {loading ? (
                <>
                  <Skeleton className="h-4 w-24 mb-2" />
                  <Skeleton className="h-8 w-32" />
                </>
              ) : dashboard ? (
                <>
                  <p className="text-sm text-muted-foreground">Outstanding Premium</p>
                  <p className="text-2xl font-bold mt-1" style={{ color: dashboard.outstandingPremium > 0 ? CHART_COLORS.purple : CHART_COLORS.blue }}>
                    {formatCurrency(dashboard.outstandingPremium)}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">Uncollected active premium</p>
                </>
              ) : null}
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-6">
              {loading ? (
                <>
                  <Skeleton className="h-4 w-24 mb-2" />
                  <Skeleton className="h-8 w-32" />
                </>
              ) : dashboard ? (
                <>
                  <p className="text-sm text-muted-foreground text-destructive">Past Due Premium</p>
                  <p className="text-2xl font-bold mt-1" style={{ color: dashboard.pastDuePremium > 0 ? CHART_COLORS.red : CHART_COLORS.blue }}>
                    {formatCurrency(dashboard.pastDuePremium)}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1 text-destructive">Overdue collections</p>
                </>
              ) : null}
            </CardContent>
          </Card>
        </div>

        {/* Charts */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card>
            <CardHeader className="px-4 pt-4 pb-2 flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle className="text-base">Revenue Recognition</CardTitle>
                <CardDescription>Earned vs Expected Revenue over time</CardDescription>
              </div>
              {!loading && dashboard?.earnedRevenueSeries && dashboard.earnedRevenueSeries.length > 0 && (
                <CSVLink data={dashboard.earnedRevenueSeries} filename="revenue-recognition.csv" className="print:hidden flex items-center justify-center w-[26px] h-[26px] rounded-[6px] transition-colors hover:opacity-80" style={{ backgroundColor: isDark ? "rgba(255,255,255,0.1)" : "#F0F1F2", color: isDark ? "#c8c9cc" : "#4b5563" }} aria-label="Export chart data as CSV">
                  <Download className="w-3.5 h-3.5" />
                </CSVLink>
              )}
            </CardHeader>
            <CardContent>
              {loading ? <Skeleton className="w-full h-[300px]" /> : dashboard?.earnedRevenueSeries ? (
                <ResponsiveContainer width="100%" height={300} debounce={0}>
                  <AreaChart data={dashboard.earnedRevenueSeries}>
                    <defs>
                      <linearGradient id="gradientEarned" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={CHART_COLORS.blue} stopOpacity={0.5} />
                        <stop offset="100%" stopColor={CHART_COLORS.blue} stopOpacity={0.05} />
                      </linearGradient>
                      <linearGradient id="gradientExpected" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={CHART_COLORS.purple} stopOpacity={0.5} />
                        <stop offset="100%" stopColor={CHART_COLORS.purple} stopOpacity={0.05} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                    <XAxis dataKey="month" tick={{ fontSize: 12, fill: tickColor }} stroke={tickColor} />
                    <YAxis tickFormatter={(value) => `$${(value / 1000).toFixed(0)}k`} tick={{ fontSize: 12, fill: tickColor }} stroke={tickColor} />
                    <Tooltip content={<CustomTooltip />} isAnimationActive={false} cursor={{ fill: 'rgba(0,0,0,0.05)', stroke: 'none' }} />
                    <Legend content={<CustomLegend />} />
                    <Area type="monotone" dataKey="expectedRevenue" name="Expected" fill="url(#gradientExpected)" stroke={CHART_COLORS.purple} fillOpacity={1} strokeWidth={2} isAnimationActive={false} />
                    <Area type="monotone" dataKey="earnedRevenue" name="Earned" fill="url(#gradientEarned)" stroke={CHART_COLORS.blue} fillOpacity={1} strokeWidth={2} isAnimationActive={false} />
                  </AreaChart>
                </ResponsiveContainer>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="px-4 pt-4 pb-2 flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle className="text-base">Affinity vs Apex Revenue</CardTitle>
                <CardDescription>
                  Affinity Risk wholesale compared with Apex Risk retail
                </CardDescription>
              </div>
              {!loading && dashboard?.businessSideComparison && dashboard.businessSideComparison.length > 0 && (
                <CSVLink data={dashboard.businessSideComparison} filename="business-side-comparison.csv" className="print:hidden flex items-center justify-center w-[26px] h-[26px] rounded-[6px] transition-colors hover:opacity-80" style={{ backgroundColor: isDark ? "rgba(255,255,255,0.1)" : "#F0F1F2", color: isDark ? "#c8c9cc" : "#4b5563" }} aria-label="Export chart data as CSV">
                  <Download className="w-3.5 h-3.5" />
                </CSVLink>
              )}
            </CardHeader>
            <CardContent>
              {loading ? <Skeleton className="w-full h-[300px]" /> : dashboard?.businessSideComparison ? (
                <ResponsiveContainer width="100%" height={300} debounce={0}>
                  <BarChart data={dashboard.businessSideComparison}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                    <XAxis
                      dataKey="side"
                      tickFormatter={(value) =>
                        value === "wholesale" ? "Affinity Wholesale" : "Apex Retail"
                      }
                      tick={{ fontSize: 12, fill: tickColor }}
                      stroke={tickColor}
                    />
                    <YAxis tickFormatter={(value) => `$${(value / 1000).toFixed(0)}k`} tick={{ fontSize: 12, fill: tickColor }} stroke={tickColor} />
                    <Tooltip content={<CustomTooltip />} isAnimationActive={false} cursor={false} />
                    <Legend content={<CustomLegend />} />
                    <Bar dataKey="expectedRevenue" name="Expected" fill={CHART_COLORS.purple} fillOpacity={0.8} activeBar={{ fillOpacity: 1 }} isAnimationActive={false} radius={[2, 2, 0, 0]} />
                    <Bar dataKey="actualRevenue" name="Actual" fill={CHART_COLORS.blue} fillOpacity={0.8} activeBar={{ fillOpacity: 1 }} isAnimationActive={false} radius={[2, 2, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : null}
            </CardContent>
          </Card>
        </div>

        {/* Detailed Data */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card>
            <CardHeader className="px-4 pt-4 pb-2">
              <CardTitle className="text-base">Broker Commissions</CardTitle>
              <CardDescription>
                Affinity Risk wholesale payouts and outstanding balances
              </CardDescription>
            </CardHeader>
            <CardContent>
              {loading ? (
                <div className="space-y-4">
                  <Skeleton className="h-8 w-full" />
                  <Skeleton className="h-8 w-full" />
                </div>
              ) : dashboard ? (
                <div className="space-y-6">
                  <div className="flex justify-between items-center pb-3 border-b">
                    <span className="text-sm font-medium">Commission Expected</span>
                    <span className="font-bold">{formatCurrency(dashboard.brokerCommissionExpected)}</span>
                  </div>
                  <div className="flex justify-between items-center pb-3 border-b">
                    <span className="text-sm font-medium">Commission Paid</span>
                    <span className="font-bold">{formatCurrency(dashboard.brokerCommissionPaid)}</span>
                  </div>
                  <div className="flex justify-between items-center pb-3 border-b">
                    <span className="text-sm font-medium text-amber-600">Commission Outstanding</span>
                    <span className="font-bold text-amber-600">{formatCurrency(dashboard.brokerCommissionOutstanding)}</span>
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="px-4 pt-4 pb-2">
              <CardTitle className="text-base">Late Payment Policies</CardTitle>
              <CardDescription>Overdue premium collections</CardDescription>
            </CardHeader>
            <CardContent>
              {loading ? (
                <div className="space-y-2">
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-8 w-full" />
                  <Skeleton className="h-8 w-full" />
                </div>
              ) : dashboard?.latePaymentPolicies && dashboard.latePaymentPolicies.length > 0 ? (
                <div className="space-y-3">
                  {dashboard.latePaymentPolicies.slice(0, 5).map(policy => (
                    <div key={policy.id} className="flex justify-between items-center p-3 rounded-md bg-muted/40 border border-border">
                      <div>
                        <div className="font-medium text-sm text-primary">{policy.policyNumber}</div>
                        <div className="text-xs text-muted-foreground">{policy.clientName}</div>
                      </div>
                      <div className="text-right">
                        <div className="text-sm font-bold text-destructive">{formatCurrency(policy.pastDueBalance > 0 ? policy.pastDueBalance : policy.amountDue)}</div>
                        <div className="text-xs text-muted-foreground">Due: {policy.dueDate || "N/A"}</div>
                      </div>
                    </div>
                  ))}
                  {dashboard.latePaymentPolicies.length > 5 && (
                    <div className="text-center text-xs text-muted-foreground pt-2">
                      +{dashboard.latePaymentPolicies.length - 5} more late policies
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-sm text-muted-foreground py-8 text-center bg-muted/20 rounded-md border border-dashed border-border">
                  No late payment policies.
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="mt-8">
          <Card>
            <CardHeader className="px-4 pt-4 pb-2">
              <CardTitle className="text-base">Recent Ledger Entries</CardTitle>
              <CardDescription>Recent revenue transactions across the organization</CardDescription>
            </CardHeader>
            <CardContent>
              {loading ? (
                <div className="space-y-2">
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                </div>
              ) : dashboard?.recentLedgerEntries ? (
                <LedgerEntries transactions={dashboard.recentLedgerEntries} />
              ) : null}
            </CardContent>
          </Card>
        </div>

        {showBrokers && (
          <div className="mt-8">
            <h2 className="text-xl font-bold mb-4">Broker Directory</h2>
            {isBrokersLoading || isBrokersFetching ? (
              <div className="space-y-2">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : brokers ? (
              <BrokerDirectory brokers={brokers} />
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
