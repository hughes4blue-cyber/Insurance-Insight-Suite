import { useGetPipelineSummary, useListLeads } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { formatCurrency, formatNumber } from "@/lib/utils";
import { Loader2 } from "lucide-react";
import { PIPELINE_STAGE_LABELS, CHANNEL_LABELS } from "@/lib/constants";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useState } from "react";
import { Link } from "wouter";

export default function Pipeline() {
  const [channel, setChannel] = useState<string>("all");
  const [clientType, setClientType] = useState<string>("all");

  const queryParams = {
    ...(channel !== "all" && { channel: channel as any }),
    ...(clientType !== "all" && { clientType: clientType as any }),
  };

  const { data: summary, isLoading: loadingSummary, error: summaryError } = useGetPipelineSummary(queryParams);
  const { data: leads, isLoading: loadingLeads } = useListLeads(queryParams);

  if (loadingSummary || loadingLeads) {
    return (
      <div className="flex-1 p-8 flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (summaryError || !summary) {
    return (
      <div className="flex-1 p-8 text-destructive">
        Failed to load pipeline data.
      </div>
    );
  }

  const stagesInOrder = [
    "new_lead", "contact_attempted", "qualified", "data_gathered", 
    "quote", "proposal", "negotiation", "bound", "lost"
  ];

  return (
    <div className="flex-1 flex flex-col h-full bg-muted/20">
      <div className="p-8 pb-4 shrink-0 flex justify-between items-end">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Sales Pipeline</h1>
          <p className="text-muted-foreground mt-2">Manage your deals across stages.</p>
        </div>
        <div className="flex gap-4">
          <Select value={channel} onValueChange={setChannel}>
            <SelectTrigger className="w-[180px]">
              <SelectValue placeholder="All Channels" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Channels</SelectItem>
              {Object.entries(CHANNEL_LABELS).map(([val, label]) => (
                <SelectItem key={val} value={val}>{label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={clientType} onValueChange={setClientType}>
            <SelectTrigger className="w-[200px]">
              <SelectValue placeholder="All Client Types" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Client Types</SelectItem>
              <SelectItem value="transportation">Transportation</SelectItem>
              <SelectItem value="traditional_commercial">Traditional Commercial</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="flex-1 overflow-x-auto p-8 pt-4">
        <div className="flex gap-4 min-w-max h-full pb-4">
          {stagesInOrder.map(stage => {
            const stageData = summary.stages.find(s => s.stage === stage) || { count: 0, value: 0 };
            const stageLeads = leads?.filter(l => l.stage === stage) || [];
            
            return (
              <div key={stage} className="w-80 shrink-0 flex flex-col">
                <div className="mb-3">
                  <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                    {PIPELINE_STAGE_LABELS[stage] || stage}
                  </h3>
                  <div className="flex items-center gap-2 mt-1">
                    <span className="text-sm font-medium">{formatNumber(stageData.count)}</span>
                    <span className="text-xs text-muted-foreground">•</span>
                    <span className="text-sm font-medium text-primary">{formatCurrency(stageData.value)}</span>
                  </div>
                </div>
                
                <div className="flex-1 flex flex-col gap-3 overflow-y-auto pr-2 pb-4">
                  {stageLeads.map(lead => (
                    <Link key={lead.id} href={`/leads/${lead.id}`}>
                      <Card className="hover:border-primary/50 transition-colors cursor-pointer shadow-sm">
                        <CardContent className="p-4">
                          <div className="font-medium truncate">{lead.companyName}</div>
                          <div className="text-sm text-muted-foreground mt-1 truncate">
                            {lead.contactName || lead.email || "No contact info"}
                          </div>
                          <div className="mt-3 flex justify-between items-center text-xs">
                            <span className="bg-primary/10 text-primary px-2 py-0.5 rounded-sm font-medium">
                              {formatCurrency(lead.estimatedPremium)}
                            </span>
                            {lead.closeProbability != null && (
                              <span className="text-muted-foreground">{lead.closeProbability}%</span>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    </Link>
                  ))}
                  {stageLeads.length === 0 && (
                    <div className="text-center p-4 border border-dashed border-border rounded-md text-muted-foreground text-sm">
                      Empty
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
