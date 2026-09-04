import { useState, useEffect } from "react";
import { Link, useLocation } from "wouter";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { 
  useCreateCampaign, 
  useSendCampaign,
  usePreviewCampaignAudience,
  useRequestCampaignFlyerUpload,
  getListCampaignsQueryKey,
  CampaignAudience,
  CampaignRecipient
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Loader2, Upload, File, Trash2, CalendarClock, Users, Mail, AlertCircle } from "lucide-react";
import { formatISO } from "date-fns";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

const MAX_FILE_SIZE = 3 * 1024 * 1024; // 3MB
const ALLOWED_MIME_TYPES = ["application/pdf", "image/png", "image/jpeg", "image/jpg"];

const formSchema = z.object({
  name: z.string().min(1, "Campaign name is required"),
  subject: z.string().min(1, "Subject is required"),
  body: z.string().min(1, "Message body is required"),
  audience: z.enum(["all_contacts", "active_insureds", "leads", "renewals"]),
  scheduledAt: z.string().optional(),
  flyer: z.any().optional(),
});

type FormValues = z.infer<typeof formSchema>;

export default function CampaignCreate() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  
  const createCampaign = useCreateCampaign();
  const sendCampaign = useSendCampaign();
  const previewAudience = usePreviewCampaignAudience();
  const requestUpload = useRequestCampaignFlyerUpload();

  const [previewData, setPreviewData] = useState<CampaignRecipient[]>([]);
  const [suppressedCount, setSuppressedCount] = useState(0);
  const [selectedEmails, setSelectedEmails] = useState<Set<string>>(new Set());
  const [isUploading, setIsUploading] = useState(false);
  const [flyerFile, setFlyerFile] = useState<File | null>(null);

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: "",
      subject: "",
      body: "",
      audience: "all_contacts",
      scheduledAt: "",
    },
  });

  const selectedAudience = form.watch("audience");

  // Load preview when audience changes
  useEffect(() => {
    async function loadPreview() {
      try {
        const result = await previewAudience.mutateAsync({ data: { audience: selectedAudience as CampaignAudience } });
        setPreviewData(result.recipients);
        setSuppressedCount(result.suppressedCount);
        // Auto-select all valid recipients
        const allEmails = new Set(result.recipients.map(r => r.email));
        setSelectedEmails(allEmails);
      } catch (e: any) {
        toast({
          title: "Failed to load audience",
          description: e.message,
          variant: "destructive"
        });
      }
    }
    loadPreview();
  }, [selectedAudience]);

  const toggleRecipient = (email: string) => {
    const next = new Set(selectedEmails);
    if (next.has(email)) {
      next.delete(email);
    } else {
      next.add(email);
    }
    setSelectedEmails(next);
  };

  const toggleAll = () => {
    if (selectedEmails.size === previewData.length) {
      setSelectedEmails(new Set());
    } else {
      setSelectedEmails(new Set(previewData.map(r => r.email)));
    }
  };

  const handleFlyerChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > MAX_FILE_SIZE) {
      toast({
        title: "File too large",
        description: "Flyer must be less than 3MB.",
        variant: "destructive"
      });
      return;
    }
    if (!ALLOWED_MIME_TYPES.includes(file.type)) {
      toast({
        title: "Invalid file type",
        description: "Only PDF, PNG, and JPEG are allowed.",
        variant: "destructive"
      });
      return;
    }

    setFlyerFile(file);
    form.setValue("flyer", file);
  };

  const uploadFlyer = async (file: File) => {
    setIsUploading(true);
    try {
      const res = await requestUpload.mutateAsync({
        data: { name: file.name, size: file.size, contentType: file.type }
      });
      
      const uploadRes = await fetch(res.uploadURL, {
        method: 'PUT',
        headers: {
          'Content-Type': file.type,
        },
        body: file,
      });

      if (!uploadRes.ok) throw new Error("Failed to upload file to storage");
      return res.flyerId;
    } finally {
      setIsUploading(false);
    }
  };

  const submitCampaign = async (values: FormValues, sendNow: boolean) => {
    if (selectedEmails.size === 0) {
      toast({
        title: "No recipients selected",
        description: "Please select at least one recipient.",
        variant: "destructive"
      });
      return;
    }

    try {
      let flyerId;
      if (flyerFile) {
        flyerId = await uploadFlyer(flyerFile);
      }

      let formattedScheduledAt = undefined;
      if (!sendNow && values.scheduledAt) {
        // datetime-local is e.g. "2024-05-15T14:30"
        // we convert it to ISO format for the API
        const dt = new Date(values.scheduledAt);
        formattedScheduledAt = formatISO(dt);
      }

      const campaignInput = {
        name: values.name,
        subject: values.subject,
        body: values.body,
        audience: values.audience as CampaignAudience,
        recipientEmails: Array.from(selectedEmails),
        flyerId,
        scheduledAt: sendNow ? undefined : formattedScheduledAt
      };

      const created = await createCampaign.mutateAsync({ data: campaignInput });
      
      if (sendNow) {
        await sendCampaign.mutateAsync({ id: created.id });
        toast({
          title: "Campaign Sent",
          description: "Your campaign has been successfully queued for immediate delivery."
        });
      } else if (formattedScheduledAt) {
        toast({
          title: "Campaign Scheduled",
          description: "Your campaign is scheduled for delivery."
        });
      } else {
        toast({
          title: "Draft Saved",
          description: "Campaign saved as a draft."
        });
      }

      queryClient.invalidateQueries({ queryKey: getListCampaignsQueryKey() });
      setLocation("/campaigns");
    } catch (e: any) {
      toast({
        title: "Error creating campaign",
        description: e.message || "An unexpected error occurred.",
        variant: "destructive"
      });
    }
  };

  const isWorking = createCampaign.isPending || sendCampaign.isPending || isUploading;

  return (
    <div className="flex-1 p-8 max-w-7xl mx-auto w-full flex flex-col h-full bg-muted/20 overflow-y-auto">
      <div className="mb-6 shrink-0 flex items-center gap-4">
        <Link href="/campaigns">
          <Button variant="ghost" size="icon" className="rounded-full">
            <ArrowLeft className="w-5 h-5" />
          </Button>
        </Link>
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">New Campaign</h1>
          <p className="text-muted-foreground mt-1">Configure and launch a new email outreach.</p>
        </div>
      </div>

      <Alert className="mb-6 border-blue-500/50 bg-blue-500/10 text-blue-900 dark:text-blue-200">
          <AlertCircle className="h-4 w-4 text-blue-600 dark:text-blue-400" />
          <AlertTitle>Protected Resend delivery</AlertTitle>
          <AlertDescription>
            Campaigns send through Resend in batches of no more than 500 per UTC day.
            Unsubscribed, bounced, and complaint addresses are excluded automatically.
            New sending domains warm up at 100 messages on day one and 250 on day two before reaching 500 per day.
            {suppressedCount > 0 ? ` ${suppressedCount} suppressed address${suppressedCount === 1 ? " was" : "es were"} removed from this audience.` : ""}
          </AlertDescription>
        </Alert>

      <Form {...form}>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-7 space-y-6">
            <Card className="shadow-sm border-slate-200/60 dark:border-slate-800">
              <CardHeader>
                <CardTitle>Campaign Details</CardTitle>
                <CardDescription>Setup the core details of your message.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Internal Campaign Name</FormLabel>
                      <FormControl>
                        <Input placeholder="e.g. Q3 Commercial Renewals" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="audience"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Target Audience</FormLabel>
                        <Select onValueChange={field.onChange} defaultValue={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Select an audience" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="all_contacts">All Contacts</SelectItem>
                            <SelectItem value="active_insureds">Active Insureds</SelectItem>
                            <SelectItem value="leads">Pipeline Leads</SelectItem>
                            <SelectItem value="renewals">Upcoming Renewals</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormDescription>
                          Determines who receives this campaign.
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="scheduledAt"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Schedule Date & Time (Optional)</FormLabel>
                        <FormControl>
                          <Input type="datetime-local" {...field} />
                        </FormControl>
                        <FormDescription>
                          Leave blank to send immediately or save as draft.
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </CardContent>
            </Card>

            <Card className="shadow-sm border-slate-200/60 dark:border-slate-800">
              <CardHeader>
                <CardTitle>Email Content</CardTitle>
                <CardDescription>What will the recipients see in their inbox?</CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <FormField
                  control={form.control}
                  name="subject"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Email Subject</FormLabel>
                      <FormControl>
                        <Input placeholder="Important update regarding your policy" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="body"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Email Body</FormLabel>
                      <FormControl>
                        <Textarea 
                          placeholder="Write your message here..." 
                          className="min-h-[250px] resize-y" 
                          {...field} 
                        />
                      </FormControl>
                      <FormDescription>
                        The same message will be sent to every selected recipient.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div>
                  <label className="mb-2 block text-sm font-medium leading-none">
                    Optional Flyer Attachment
                  </label>
                  <div className="flex items-center gap-4">
                    {flyerFile ? (
                      <div className="flex items-center gap-3 p-3 border rounded-md bg-slate-50 dark:bg-slate-900 w-full justify-between">
                        <div className="flex items-center gap-3 overflow-hidden">
                          <File className="w-5 h-5 text-primary shrink-0" />
                          <div className="text-sm truncate">
                            <p className="font-medium truncate">{flyerFile.name}</p>
                            <p className="text-xs text-muted-foreground">{(flyerFile.size / 1024 / 1024).toFixed(2)} MB</p>
                          </div>
                        </div>
                        <Button variant="ghost" size="icon" onClick={() => { setFlyerFile(null); form.setValue("flyer", undefined); }}>
                          <Trash2 className="w-4 h-4 text-destructive" />
                        </Button>
                      </div>
                    ) : (
                      <div className="w-full relative">
                        <Input 
                          type="file" 
                          accept=".pdf,image/png,image/jpeg,image/jpg" 
                          onChange={handleFlyerChange}
                          className="pl-10 cursor-pointer"
                        />
                        <Upload className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      </div>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground mt-2">Max 3MB. PDF, PNG, or JPEG only.</p>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="lg:col-span-5 space-y-6">
            <Card className="shadow-sm border-slate-200/60 dark:border-slate-800 flex flex-col h-[650px] sticky top-6">
              <CardHeader className="pb-3 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      <Users className="w-5 h-5 text-primary" />
                      Recipients Preview
                    </CardTitle>
                    <CardDescription className="mt-1">
                      {selectedEmails.size} of {previewData.length} selected
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-0 flex-1 overflow-hidden flex flex-col">
                <div className="p-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    <Checkbox 
                      id="select-all" 
                      checked={previewData.length > 0 && selectedEmails.size === previewData.length}
                      onCheckedChange={toggleAll}
                    />
                    <label htmlFor="select-all" className="text-sm font-medium leading-none cursor-pointer">
                      Select All
                    </label>
                  </div>
                </div>
                
                <ScrollArea className="flex-1">
                  {previewAudience.isPending ? (
                    <div className="flex flex-col items-center justify-center p-8 h-full text-muted-foreground">
                      <Loader2 className="w-6 h-6 animate-spin mb-2" />
                      Loading audience...
                    </div>
                  ) : previewData.length === 0 ? (
                    <div className="flex flex-col items-center justify-center p-8 h-full text-center text-muted-foreground">
                      <Mail className="w-8 h-8 mb-3 opacity-20" />
                      <p>No recipients found for this audience.</p>
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {previewData.map((recipient) => (
                        <div key={recipient.email} className="flex items-center space-x-3 p-3 hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors">
                          <Checkbox 
                            id={`rec-${recipient.email.replace(/[^a-z0-9]/gi, "-")}`} 
                            checked={selectedEmails.has(recipient.email)}
                            onCheckedChange={() => toggleRecipient(recipient.email)}
                          />
                          <label htmlFor={`rec-${recipient.email.replace(/[^a-z0-9]/gi, "-")}`} className="flex-1 cursor-pointer grid gap-0.5">
                            <span className="text-sm font-medium leading-none">{recipient.name || "Unknown"}</span>
                            <span className="text-xs text-muted-foreground">{recipient.email}</span>
                          </label>
                          <Badge variant="outline" className="text-[10px] capitalize font-normal opacity-70">
                            {recipient.source}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  )}
                </ScrollArea>
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Action Bar */}
        <div className="mt-8 flex items-center justify-end gap-3 pb-8 border-t border-slate-200 dark:border-slate-800 pt-6">
          <Link href="/campaigns">
            <Button variant="ghost">Cancel</Button>
          </Link>
          
          {form.watch("scheduledAt") ? (
            <Button 
              type="button" 
              onClick={form.handleSubmit(v => submitCampaign(v, false))}
              disabled={isWorking}
              className="bg-amber-600 hover:bg-amber-700 text-white min-w-[140px]"
            >
              {isWorking ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <CalendarClock className="w-4 h-4 mr-2" />}
              Schedule Campaign
            </Button>
          ) : (
            <>
              <Button 
                type="button" 
                variant="outline"
                onClick={form.handleSubmit(v => submitCampaign(v, false))}
                disabled={isWorking}
              >
                Save Draft
              </Button>
              <Button 
                type="button" 
                onClick={form.handleSubmit(v => submitCampaign(v, true))}
                disabled={isWorking}
                className="bg-primary min-w-[140px]"
              >
                {isWorking ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Mail className="w-4 h-4 mr-2" />}
                Send Now
              </Button>
            </>
          )}
        </div>
      </Form>
    </div>
  );
}