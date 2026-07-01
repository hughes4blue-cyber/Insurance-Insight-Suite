import { useGetEmployeeDashboard } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { formatCurrency, formatNumber } from "@/lib/utils";
import { Loader2, Users, Calendar, FileText, CheckCircle2, XCircle } from "lucide-react";
import { PIPELINE_STAGE_LABELS } from "@/lib/constants";
import { Link } from "wouter";
import { format } from "date-fns";

export default function EmployeeDashboard() {
  const { data, isLoading, error } = useGetEmployeeDashboard();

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
        Failed to load employee dashboard.
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-auto bg-muted/20">
      <div className="p-8 space-y-8 max-w-7xl mx-auto">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Workspace</h1>
          <p className="text-muted-foreground mt-2">Your operational view for the day.</p>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Open Leads</CardTitle>
              <Users className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{formatNumber(data.openLeads)}</div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Follow-ups Due</CardTitle>
              <Calendar className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{formatNumber(data.followUpsDue)}</div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Quotes Out</CardTitle>
              <FileText className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{formatNumber(data.quotesOut)}</div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Won This Month</CardTitle>
              <CheckCircle2 className="h-4 w-4 text-primary" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-primary">{formatNumber(data.wonThisMonth)}</div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Lost This Month</CardTitle>
              <XCircle className="h-4 w-4 text-destructive" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-destructive">{formatNumber(data.lostThisMonth)}</div>
            </CardContent>
          </Card>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <Card>
            <CardHeader>
              <CardTitle>Upcoming Follow-ups</CardTitle>
              <CardDescription>Leads requiring attention soon.</CardDescription>
            </CardHeader>
            <CardContent>
              {data.upcomingFollowUps.length === 0 ? (
                <div className="text-center text-muted-foreground py-8">
                  No upcoming follow-ups!
                </div>
              ) : (
                <div className="space-y-4">
                  {data.upcomingFollowUps.map(lead => (
                    <div key={lead.id} className="flex justify-between items-center border-b last:border-0 pb-4 last:pb-0">
                      <div>
                        <Link href={`/leads/${lead.id}`} className="font-medium hover:underline text-primary">
                          {lead.companyName}
                        </Link>
                        <div className="text-sm text-muted-foreground">
                          {PIPELINE_STAGE_LABELS[lead.stage] || lead.stage} • {lead.contactName}
                        </div>
                      </div>
                      <div className="text-sm">
                        {lead.followUpDate ? format(new Date(lead.followUpDate), 'MMM d, yyyy') : 'No date'}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Recent Activity</CardTitle>
              <CardDescription>Updates across your book of business.</CardDescription>
            </CardHeader>
            <CardContent>
               {data.recentActivity.length === 0 ? (
                <div className="text-center text-muted-foreground py-8">
                  No recent activity.
                </div>
              ) : (
                <div className="space-y-4">
                  {data.recentActivity.map(activity => (
                    <div key={activity.id} className="flex gap-4 border-b last:border-0 pb-4 last:pb-0">
                      <div className="mt-1">
                        <div className="w-2 h-2 rounded-full bg-primary" />
                      </div>
                      <div className="flex-1">
                        <div className="font-medium">{activity.title}</div>
                        <div className="text-sm text-muted-foreground">{activity.subtitle}</div>
                      </div>
                      <div className="text-sm text-muted-foreground">
                        {format(new Date(activity.date), 'MMM d')}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
