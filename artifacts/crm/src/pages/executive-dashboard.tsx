import { useState } from "react";
import {
  useGetExecutiveDashboard,
  type RevenueBusinessSideFilter,
} from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { formatCurrency, formatPercent, formatNumber } from "@/lib/utils";
import { Loader2, TrendingUp, ShieldAlert, DollarSign, Activity, Users } from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from "recharts";
import { CHANNEL_LABELS, CLIENT_TYPE_LABELS, coverageLineLabel } from "@/lib/constants";
import { Link } from "wouter";

export default function ExecutiveDashboard() {
  const [side, setSide] = useState<RevenueBusinessSideFilter>("all");
  const { data, isLoading, error } = useGetExecutiveDashboard({ side });

  if (isLoading) {
    return (
      <div className="flex-1 p-8 flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex-1 p-8">
        <div className="bg-destructive/10 text-destructive p-4 rounded-md">
          Failed to load dashboard data.
        </div>
      </div>
    );
  }

  const segmentData = data.segments.map(s => ({
    name: `${CHANNEL_LABELS[s.channel] || s.channel} - ${CLIENT_TYPE_LABELS[s.clientType] || s.clientType}`,
    premium: s.premium,
    commission: s.commission,
    policies: s.activePolicies
  }));

  const avgPoliciesPerInsured = data.avgPoliciesPerInsured ?? 0;
  const insuredSegments = data.segments.filter(s => (s.insuredCount ?? 0) > 0);

  return (
    <div className="flex-1 overflow-auto bg-muted/20">
      <div className="p-8 space-y-8 max-w-7xl mx-auto">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Executive Dashboard</h1>
          <p className="text-muted-foreground mt-2">Agency-wide rollups and segment breakdown.</p>
        </div>

        <div className="rounded-lg border-2 border-primary/25 bg-card p-3">
          <p className="mb-2 text-sm font-semibold">Choose dashboard view</p>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["all", "All — Corporate View"],
                ["wholesale", "Broker — Affinity Wholesale"],
                ["retail", "Retail — Apex"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setSide(value)}
                className={`rounded-md px-4 py-2 text-sm font-medium transition-colors ${
                  side === value
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "bg-muted text-muted-foreground hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Total Premium</CardTitle>
              <DollarSign className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{formatCurrency(data.totalPremium)}</div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Total Commission</CardTitle>
              <Activity className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{formatCurrency(data.totalCommission)}</div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Active Policies</CardTitle>
              <TrendingUp className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{formatNumber(data.totalActivePolicies)}</div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium text-destructive">At Risk</CardTitle>
              <ShieldAlert className="h-4 w-4 text-destructive" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-destructive">{formatNumber(data.policiesAtRisk)}</div>
            </CardContent>
          </Card>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Financial Health</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex justify-between items-center border-b pb-2">
                <span className="text-muted-foreground">Outstanding Balance</span>
                <span className="font-medium">{formatCurrency(data.outstandingBalance)}</span>
              </div>
              <div className="flex justify-between items-center border-b pb-2">
                <span className="text-muted-foreground text-destructive">Past Due</span>
                <span className="font-medium text-destructive">{formatCurrency(data.pastDueBalance)}</span>
              </div>
              <div className="flex justify-between items-center border-b pb-2">
                <span className="text-muted-foreground">Collection Rate</span>
                <span className="font-medium">{formatPercent(data.collectionRate)}</span>
              </div>
              {data.renewalRate !== undefined && (
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground">Renewal Rate</span>
                  <span className="font-medium">{formatPercent(data.renewalRate)}</span>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Premium by Segment</CardTitle>
              <CardDescription>Broker vs Retail across Transport and Traditional</CardDescription>
            </CardHeader>
            <CardContent className="h-[300px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={segmentData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="name" tick={{fontSize: 12}} width={150} />
                  <YAxis tickFormatter={(val) => `$${val/1000}k`} />
                  <Tooltip formatter={(val: number) => formatCurrency(val)} />
                  <Legend />
                  <Bar dataKey="premium" name="Premium" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>Insureds</CardTitle>
              <CardDescription>
                {formatNumber(data.insuredCount ?? 0)} distinct insureds · {avgPoliciesPerInsured.toFixed(1)} policies per insured — top by total premium
              </CardDescription>
            </div>
            <Users className="h-5 w-5 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            {!data.topInsuredsByPremium || data.topInsuredsByPremium.length === 0 ? (
              <div className="text-muted-foreground text-sm py-4 text-center">No insureds yet.</div>
            ) : (
              <div className="divide-y">
                {data.topInsuredsByPremium.map((insured) => (
                  <div key={insured.clientName} className="flex items-center justify-between gap-4 py-3">
                    <div className="min-w-0">
                      <Link
                        href={`/insureds/${encodeURIComponent(insured.clientName)}`}
                        className="font-medium hover:underline text-primary truncate block"
                      >
                        {insured.clientName}
                      </Link>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {insured.coverageLines.map((line) => (
                          <span
                            key={line}
                            className="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium bg-secondary text-secondary-foreground"
                          >
                            {coverageLineLabel(line)}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-semibold">{formatCurrency(insured.totalPremium)}</div>
                      <div className="text-xs text-muted-foreground">
                        {formatNumber(insured.policyCount)} {insured.policyCount === 1 ? "policy" : "policies"}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Insureds by Segment</CardTitle>
            <CardDescription>
              Distinct insureds across channel and client type — concentration and cross-sell view
            </CardDescription>
          </CardHeader>
          <CardContent>
            {insuredSegments.length === 0 ? (
              <div className="text-muted-foreground text-sm py-4 text-center">No insureds yet.</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {insuredSegments.map((s) => {
                  const avg = (s.insuredCount ?? 0) > 0 ? s.activePolicies / (s.insuredCount ?? 1) : 0;
                  return (
                    <div key={`${s.channel}-${s.clientType}`} className="rounded-md border p-4">
                      <div className="text-sm text-muted-foreground">
                        {CHANNEL_LABELS[s.channel] || s.channel} · {CLIENT_TYPE_LABELS[s.clientType] || s.clientType}
                      </div>
                      <div className="text-2xl font-bold mt-1">{formatNumber(s.insuredCount ?? 0)}</div>
                      <div className="text-xs text-muted-foreground mt-1">
                        {avg.toFixed(1)} active policies per insured
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
