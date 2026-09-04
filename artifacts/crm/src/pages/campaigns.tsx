import { useState } from "react";
import { Link, useLocation } from "wouter";
import { format } from "date-fns";
import { 
  useListCampaigns, 
  useSendCampaign, 
  useCancelCampaign,
  getListCampaignsQueryKey 
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { 
  Loader2, 
  Plus, 
  Send, 
  XCircle, 
  Eye,
  Mail,
  CalendarClock
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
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
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

export default function CampaignsList() {
  const { data: campaigns, isLoading, error } = useListCampaigns();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  
  const sendCampaign = useSendCampaign();
  const cancelCampaign = useCancelCampaign();

  const handleSend = async (id: number) => {
    try {
      await sendCampaign.mutateAsync({ id });
      toast({
        title: "Campaign Sending",
        description: "The campaign has been placed in the queue.",
      });
      queryClient.invalidateQueries({ queryKey: getListCampaignsQueryKey() });
    } catch (e: any) {
      toast({
        title: "Error Sending Campaign",
        description: e.message || "An error occurred.",
        variant: "destructive",
      });
    }
  };

  const handleCancel = async (id: number) => {
    try {
      await cancelCampaign.mutateAsync({ id });
      toast({
        title: "Campaign Cancelled",
        description: "The scheduled campaign has been cancelled.",
      });
      queryClient.invalidateQueries({ queryKey: getListCampaignsQueryKey() });
    } catch (e: any) {
      toast({
        title: "Error Cancelling Campaign",
        description: e.message || "An error occurred.",
        variant: "destructive",
      });
    }
  };

  if (isLoading) {
    return (
      <div className="flex-1 p-8 flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (error || !campaigns) {
    return <div className="flex-1 p-8 text-destructive">Failed to load campaigns.</div>;
  }

  const getStatusBadge = (status: string) => {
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

  return (
    <div className="flex-1 p-8 max-w-7xl mx-auto w-full flex flex-col h-full bg-muted/20">
      <div className="mb-8 shrink-0 flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Campaigns</h1>
          <p className="text-muted-foreground mt-2">Manage targeted outreach, marketing emails, and bulk communications.</p>
        </div>
        <Link href="/campaigns/new">
          <Button>
            <Plus className="w-4 h-4 mr-2" />
            New Campaign
          </Button>
        </Link>
      </div>

      <div className="flex-1 overflow-auto bg-card rounded-md border shadow-sm">
        {campaigns.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 text-center">
            <div className="h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center mb-4">
              <Mail className="h-6 w-6 text-primary" />
            </div>
            <h3 className="text-lg font-medium">No campaigns yet</h3>
            <p className="text-sm text-muted-foreground mt-2 max-w-sm mb-6">
              Create your first campaign to reach out to leads, active insureds, or renewals in bulk.
            </p>
            <Link href="/campaigns/new">
              <Button variant="outline">Create Campaign</Button>
            </Link>
          </div>
        ) : (
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead>Campaign Name</TableHead>
                <TableHead>Audience</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Recipients</TableHead>
                <TableHead>Scheduled / Sent</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {campaigns.map(camp => (
                <TableRow key={camp.id} className="group">
                  <TableCell className="font-medium">
                    <Link href={`/campaigns/${camp.id}`} className="hover:underline text-primary transition-colors">
                      {camp.name}
                    </Link>
                    <div className="text-xs text-muted-foreground font-normal mt-0.5 truncate max-w-[250px]">
                      {camp.subject}
                    </div>
                  </TableCell>
                  <TableCell>
                    <span className="capitalize">{camp.audience.replace('_', ' ')}</span>
                  </TableCell>
                  <TableCell>
                    {getStatusBadge(camp.status)}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col gap-0.5 text-sm">
                      <span className="font-medium">{camp.recipientCount} Total</span>
                      {camp.status === 'sent' || camp.status === 'sending' || camp.status === 'partial' ? (
                        <div className="text-xs text-muted-foreground">
                          <span className="text-green-600 dark:text-green-500">{camp.sentCount} sent</span>
                          {camp.failedCount > 0 && <span className="ml-2 text-destructive">{camp.failedCount} failed</span>}
                        </div>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground whitespace-nowrap">
                    {camp.sentAt ? (
                      <span title={format(new Date(camp.sentAt), 'PPpp')}>
                        {format(new Date(camp.sentAt), 'MMM d, yyyy')}
                      </span>
                    ) : camp.scheduledAt ? (
                      <span className="flex items-center gap-1.5" title={format(new Date(camp.scheduledAt), 'PPpp')}>
                        <CalendarClock className="w-3.5 h-3.5" />
                        {format(new Date(camp.scheduledAt), 'MMM d, h:mm a')}
                      </span>
                    ) : (
                      "-"
                    )}
                  </TableCell>
                  <TableCell className="text-right space-x-2">
                    {/* View Details */}
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button variant="ghost" size="icon" onClick={() => setLocation(`/campaigns/${camp.id}`)}>
                          <Eye className="w-4 h-4 text-slate-500 group-hover:text-primary transition-colors" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>View Details</TooltipContent>
                    </Tooltip>

                    {/* Send Now (if draft or scheduled) */}
                    {(camp.status === 'draft' || camp.status === 'scheduled') && (
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button variant="ghost" size="icon">
                            <Send className="w-4 h-4 text-blue-600 hover:text-blue-700" />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Send Campaign Now?</AlertDialogTitle>
                            <AlertDialogDescription>
                              This will immediately dispatch the campaign to {camp.recipientCount} recipients. This action cannot be undone.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction onClick={() => handleSend(camp.id)}>Send Now</AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    )}

                    {/* Cancel (if scheduled) */}
                    {camp.status === 'scheduled' && (
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button variant="ghost" size="icon">
                            <XCircle className="w-4 h-4 text-destructive hover:text-destructive/80" />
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
                            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => handleCancel(camp.id)}>Cancel Campaign</AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    )}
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
