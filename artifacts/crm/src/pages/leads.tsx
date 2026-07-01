import { useState } from "react";
import { useListLeads, useCreateLead, getListLeadsQueryKey } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { formatCurrency, formatNumber } from "@/lib/utils";
import { Loader2, Plus, Search } from "lucide-react";
import { CHANNEL_LABELS, CLIENT_TYPE_LABELS, PIPELINE_STAGE_LABELS } from "@/lib/constants";
import { Link } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";

const formSchema = z.object({
  companyName: z.string().min(1, "Company Name is required"),
  channel: z.enum(["broker", "retail", "last_mile_embedded"]),
  clientType: z.enum(["transportation", "traditional_commercial"]),
  contactName: z.string().optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
});

export default function LeadsList() {
  const [search, setSearch] = useState("");
  const [channel, setChannel] = useState<string>("all");
  const [clientType, setClientType] = useState<string>("all");
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const queryParams = {
    ...(search && { search }),
    ...(channel !== "all" && { channel: channel as any }),
    ...(clientType !== "all" && { clientType: clientType as any }),
  };

  const { data: leads, isLoading, error } = useListLeads(queryParams);
  const createLead = useCreateLead();

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      companyName: "",
      channel: "retail",
      clientType: "traditional_commercial",
      contactName: "",
      email: "",
      phone: "",
    },
  });

  const onSubmit = (values: z.infer<typeof formSchema>) => {
    createLead.mutate({ data: { ...values, stage: "new_lead" } }, {
      onSuccess: () => {
        setIsDialogOpen(false);
        form.reset();
        queryClient.invalidateQueries({ queryKey: getListLeadsQueryKey() });
        toast({ title: "Lead created successfully" });
      },
      onError: (err) => {
        toast({ title: "Failed to create lead", variant: "destructive" });
      }
    });
  };

  return (
    <div className="flex-1 p-8 max-w-7xl mx-auto w-full flex flex-col h-full bg-muted/20">
      <div className="flex justify-between items-center mb-8 shrink-0">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Leads</h1>
          <p className="text-muted-foreground mt-2">Manage and track prospective business.</p>
        </div>
        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogTrigger asChild>
            <Button><Plus className="w-4 h-4 mr-2" /> New Lead</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Create New Lead</DialogTitle>
            </DialogHeader>
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                <FormField
                  control={form.control}
                  name="companyName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Company Name</FormLabel>
                      <FormControl>
                        <Input placeholder="Acme Corp" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="channel"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Channel</FormLabel>
                        <Select onValueChange={field.onChange} defaultValue={field.value}>
                          <FormControl>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {Object.entries(CHANNEL_LABELS).map(([val, label]) => (
                              <SelectItem key={val} value={val}>{label}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="clientType"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Client Type</FormLabel>
                        <Select onValueChange={field.onChange} defaultValue={field.value}>
                          <FormControl>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="transportation">Transportation</SelectItem>
                            <SelectItem value="traditional_commercial">Traditional Commercial</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                <DialogFooter>
                  <Button type="submit" disabled={createLead.isPending}>
                    {createLead.isPending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
                    Create
                  </Button>
                </DialogFooter>
              </form>
            </Form>
          </DialogContent>
        </Dialog>
      </div>

      <div className="flex gap-4 mb-6 shrink-0">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input 
            placeholder="Search leads..." 
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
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

      <div className="flex-1 overflow-auto bg-card rounded-md border shadow-sm">
        {isLoading ? (
          <div className="p-8 flex items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
          </div>
        ) : error ? (
          <div className="p-8 text-destructive text-center">Failed to load leads.</div>
        ) : !leads?.length ? (
          <div className="p-8 text-muted-foreground text-center">No leads found.</div>
        ) : (
          <Table>
            <TableHeader className="sticky top-0 bg-card z-10">
              <TableRow>
                <TableHead>Company</TableHead>
                <TableHead>Contact</TableHead>
                <TableHead>Channel & Type</TableHead>
                <TableHead>Stage</TableHead>
                <TableHead className="text-right">Est. Premium</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {leads.map(lead => (
                <TableRow key={lead.id}>
                  <TableCell className="font-medium">
                    <Link href={`/leads/${lead.id}`} className="hover:underline text-primary">
                      {lead.companyName}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <div className="text-sm">{lead.contactName || '-'}</div>
                    <div className="text-xs text-muted-foreground">{lead.email || lead.phone || ''}</div>
                  </TableCell>
                  <TableCell>
                    <div className="text-sm">{CHANNEL_LABELS[lead.channel]}</div>
                    <div className="text-xs text-muted-foreground">{CLIENT_TYPE_LABELS[lead.clientType]}</div>
                  </TableCell>
                  <TableCell>
                    <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium bg-secondary text-secondary-foreground">
                      {PIPELINE_STAGE_LABELS[lead.stage]}
                    </span>
                  </TableCell>
                  <TableCell className="text-right">
                    {formatCurrency(lead.estimatedPremium)}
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
