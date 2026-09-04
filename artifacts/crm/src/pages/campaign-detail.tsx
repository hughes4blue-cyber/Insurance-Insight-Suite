import { useRoute, Link } from "wouter";
import { format } from "date-fns";
import { 
  useGetCampaign,
  CampaignStatus,
  CampaignRecipientStatus,
  useSendCampaign,
  useCancelCampaign,
  getGetCampaignQueryKey
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Loader2, Mail, CalendarClock, Send, XCircle, File as FileIcon, CheckCircle2, AlertCircle, Clock } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { ScrollArea } from "@/components/ui/scroll-area";

export default function CampaignDetail() {
  const [, params] = useRoute("/campaigns/:id");
  const id = parseInt(params?.id || "0", 10);
  
  const { data: campaign, isLoading, error } = useGetCampaign(id);
  
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const sendCampaign = useSendCampaign();
  const cancelCampaign = useCancelCampaign();

  if (isLoading) {
    return (
      <div className="flex-1 p-8 flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (error || !campaign) {
    return <div className="flex-1 p-8 text-destructive">Failed to load campaign.</div>;
  }

  const handleSend = async () => {
    try {
      await sendCampaign.mutateAsync({ id });
      toast({
        title: "Campaign Sending",
        description: "The campaign has been placed in the queue.",
      });
      queryClient.invalidateQueries({ queryKey: getGetCampaignQueryKey(id) });
    } catch (e: any) {
      toast({
        title: "Error Sending Campaign",
        description: e.message || "An error occurred.",
        variant: "destructive",
      });
    }
  };

  const handleCancel = async () => {
    try {
      await cancelCampaign.mutateAsync({ id });
      toast({
        title: "Campaign Cancelled",
        description: "The scheduled campaign has been cancelled.",
      });
      queryClient.invalidateQueries({ queryKey: getGetCampaignQueryKey(id) });
    } catch (e: any) {
      toast({
        title: "Error Cancelling Campaign",
        description: e.message || "An error occurred.",
        variant: "destructive",
      });
    }
  };

  const getStatusBadge = (status: CampaignStatus) => {
    switch (status) {
      case 'draft': return <Badge variant="secondary">Draft</Badge>;
      case 'scheduled': return <Badge variant="outline" className="text-amber-600 border-amber-600">Scheduled</Badge>;
      case 'sending': return <Badge variant="default" className="bg-blue-500 hover:bg-blue-600">Sending</Badge>;
      case 'sent': return <Badge variant="default" className="bg-green-600 hover:bg-green-700">Sent</Badge>;
      case 'partial': return <Badge variant="outline" className="text-amber-500 border-amber-500">Partial</Badge>;
      case 'failed': return <Badge variant="destructive">Failed</Badge>;
      case 'cancelled': return <Badge variant="secondary" className="opacity-50">Cancelled</Badge>;
      default: return <Badge variant="outline">{status}</Badge>;
    }
  };

  const getRecipientStatusIcon = (status: CampaignRecipientStatus) => {
    switch (status) {
      case 'sent': return <CheckCircle2 className="w-4 h-4 text-green-500" />;
      case 'failed': return <AlertCircle className="w-4 h-4 text-destructive" />;
      case 'pending': return <Clock className="w-4 h-4 text-amber-500" />;
      case 'skipped': return <XCircle className="w-4 h-4 text-slate-400" />;
      default: return null;
    }
  };

  return (
    <div className="flex-1 p-8 max-w-7xl mx-auto w-full flex flex-col h-full bg-muted/20">
      <div className="mb-6 shrink-0 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Link href="/campaigns">
            <Button variant="ghost" size="icon" className="rounded-full">
              <ArrowLeft className="w-5 h-5" />
            </Button>
          </Link>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-3">
              {campaign.name}
              {getStatusBadge(campaign.status)}
            </h1>
            <p className="text-muted-foreground mt-1">{campaign.subject}</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {(campaign.status === 'draft' || campaign.status === 'scheduled') && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button className="bg-primary hover:bg-primary/90">
                  <Send className="w-4 h-4 mr-2" />
                  Send Now
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Send Campaign Now?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This will immediately dispatch the campaign to {campaign.recipientCount} recipients. This action cannot be undone.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={handleSend}>Send Now</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}

          {campaign.status === 'scheduled' && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="outline" className="text-destructive border-destructive/30 hover:bg-destructive/10">
                  <XCircle className="w-4 h-4 mr-2" />
                  Cancel Schedule
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Cancel Scheduled Campaign?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This will prevent the campaign from sending and mark it as cancelled.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Keep Scheduled</AlertDialogCancel>
                  <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={handleCancel}>Cancel Campaign</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6 shrink-0">
        <Card className="shadow-sm">
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Total Recipients</CardTitle></CardHeader>
          <CardContent><div className="text-3xl font-bold">{campaign.recipientCount}</div></CardContent>
        </Card>
        <Card className="shadow-sm">
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Sent</CardTitle></CardHeader>
          <CardContent><div className="text-3xl font-bold text-green-600 dark:text-green-500">{campaign.sentCount}</div></CardContent>
        </Card>
        <Card className="shadow-sm">
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Pending</CardTitle></CardHeader>
          <CardContent><div className="text-3xl font-bold text-amber-500">{campaign.pendingCount}</div></CardContent>
        </Card>
        <Card className="shadow-sm">
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Failed</CardTitle></CardHeader>
          <CardContent><div className="text-3xl font-bold text-destructive">{campaign.failedCount}</div></CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6 shrink-0">
        <Card className="col-span-2 shadow-sm border-slate-200/60 dark:border-slate-800">
          <CardHeader className="pb-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50">
            <CardTitle className="text-base font-semibold">Message Preview</CardTitle>
          </CardHeader>
          <CardContent className="pt-4 space-y-4">
            <div>
              <p className="text-xs font-medium text-muted-foreground mb-1">Subject</p>
              <p className="text-sm font-medium bg-white dark:bg-slate-950 p-2 rounded border">{campaign.subject}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground mb-1">Body</p>
              <ScrollArea className="h-[200px] w-full rounded border bg-white dark:bg-slate-950 p-4">
                <pre className="text-sm font-sans whitespace-pre-wrap">{campaign.body}</pre>
              </ScrollArea>
            </div>
          </CardContent>
        </Card>

        <Card className="shadow-sm border-slate-200/60 dark:border-slate-800">
          <CardHeader className="pb-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50">
            <CardTitle className="text-base font-semibold">Campaign Setup</CardTitle>
          </CardHeader>
          <CardContent className="pt-4 space-y-4">
            <div className="grid grid-cols-2 gap-y-4 text-sm">
              <div className="text-muted-foreground">Audience</div>
              <div className="font-medium capitalize">{campaign.audience.replace('_', ' ')}</div>
              
              <div className="text-muted-foreground">Created</div>
              <div className="font-medium">{format(new Date(campaign.createdAt), 'MMM d, yyyy')}</div>
              
              <div className="text-muted-foreground">Scheduled</div>
              <div className="font-medium">
                {campaign.scheduledAt ? (
                  <span className="flex items-center gap-1.5 text-amber-600">
                    <CalendarClock className="w-3.5 h-3.5" />
                    {format(new Date(campaign.scheduledAt), 'MMM d, h:mm a')}
                  </span>
                ) : "—"}
              </div>

              <div className="text-muted-foreground">Delivered</div>
              <div className="font-medium">
                {campaign.sentAt ? (
                  <span className="flex items-center gap-1.5 text-green-600">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {format(new Date(campaign.sentAt), 'MMM d, h:mm a')}
                  </span>
                ) : "—"}
              </div>
            </div>

            {campaign.flyerName && (
              <div className="mt-6 pt-6 border-t border-slate-100 dark:border-slate-800">
                <p className="text-xs font-medium text-muted-foreground mb-2">Attachment</p>
                <div className="flex items-center gap-3 p-3 border rounded-md bg-slate-50 dark:bg-slate-900">
                  <FileIcon className="w-5 h-5 text-primary shrink-0" />
                  <div className="text-sm truncate">
                    <p className="font-medium truncate">{campaign.flyerName}</p>
                    <p className="text-xs text-muted-foreground">{(campaign.flyerSize! / 1024 / 1024).toFixed(2)} MB</p>
                  </div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="flex-1 bg-card rounded-md border shadow-sm flex flex-col overflow-hidden min-h-[400px]">
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 flex items-center justify-between shrink-0">
          <h2 className="text-base font-semibold flex items-center gap-2">
            <Mail className="w-4 h-4 text-primary" />
            Recipient Delivery Log
          </h2>
        </div>
        
        <div className="flex-1 overflow-auto">
          <Table>
            <TableHeader className="sticky top-0 bg-card z-10 shadow-sm">
              <TableRow>
                <TableHead>Recipient</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Time</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {campaign.recipients.map((rec) => (
                <TableRow key={rec.id}>
                  <TableCell className="font-medium">{rec.name || "—"}</TableCell>
                  <TableCell>{rec.email}</TableCell>
                  <TableCell>
                    <Badge variant="outline" className="capitalize font-normal">
                      {rec.source}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      {getRecipientStatusIcon(rec.status)}
                      <span className="capitalize">{rec.status}</span>
                    </div>
                    {rec.error && (
                      <p className="text-xs text-destructive mt-0.5 truncate max-w-[200px]" title={rec.error}>
                        {rec.error}
                      </p>
                    )}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {rec.sentAt ? format(new Date(rec.sentAt), 'h:mm a') : "—"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
    </div>
  );
}