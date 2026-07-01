import { useState } from "react";
import { useListPolicies, useCreatePolicy, getListPoliciesQueryKey } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { formatCurrency } from "@/lib/utils";
import { Loader2, Plus, Search } from "lucide-react";
import { CHANNEL_LABELS, CLIENT_TYPE_LABELS, POLICY_STATUS_LABELS } from "@/lib/constants";
import { Link } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";

const formSchema = z.object({
  policyNumber: z.string().min(1, "Required"),
  clientName: z.string().min(1, "Required"),
  type: z.string().min(1, "Required"),
  channel: z.enum(["broker", "retail", "last_mile_embedded"]),
  clientType: z.enum(["transportation", "traditional_commercial"]),
});

export default function PoliciesList() {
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

  const { data: policies, isLoading, error } = useListPolicies(queryParams);
  const createPolicy = useCreatePolicy();

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      policyNumber: "",
      clientName: "",
      type: "WC",
      channel: "retail",
      clientType: "traditional_commercial",
    },
  });

  const onSubmit = (values: z.infer<typeof formSchema>) => {
    createPolicy.mutate({ data: { ...values, status: "active" } }, {
      onSuccess: () => {
        setIsDialogOpen(false);
        form.reset();
        queryClient.invalidateQueries({ queryKey: getListPoliciesQueryKey() });
        toast({ title: "Policy created successfully" });
      },
      onError: () => toast({ title: "Failed to create policy", variant: "destructive" })
    });
  };

  return (
    <div className="flex-1 p-8 max-w-7xl mx-auto w-full flex flex-col h-full bg-muted/20">
      <div className="flex justify-between items-center mb-8 shrink-0">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Policies</h1>
          <p className="text-muted-foreground mt-2">Manage active and historical policies.</p>
        </div>
        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogTrigger asChild>
            <Button><Plus className="w-4 h-4 mr-2" /> New Policy</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Create New Policy</DialogTitle>
            </DialogHeader>
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                <FormField
                  control={form.control}
                  name="policyNumber"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Policy Number</FormLabel>
                      <FormControl><Input {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="clientName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Client Name</FormLabel>
                      <FormControl><Input {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="type"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Type</FormLabel>
                      <FormControl><Input placeholder="WC, GL, Auto..." {...field} /></FormControl>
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
                          <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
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
                          <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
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
                  <Button type="submit" disabled={createPolicy.isPending}>
                    {createPolicy.isPending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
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
            placeholder="Search policies..." 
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
          <div className="p-8 text-destructive text-center">Failed to load policies.</div>
        ) : !policies?.length ? (
          <div className="p-8 text-muted-foreground text-center">No policies found.</div>
        ) : (
          <Table>
            <TableHeader className="sticky top-0 bg-card z-10">
              <TableRow>
                <TableHead>Policy Number</TableHead>
                <TableHead>Client</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Premium</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {policies.map(policy => (
                <TableRow key={policy.id}>
                  <TableCell className="font-medium">
                    <Link href={`/policies/${policy.id}`} className="hover:underline text-primary">
                      {policy.policyNumber}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <div className="text-sm">{policy.clientName}</div>
                    <div className="text-xs text-muted-foreground">{CHANNEL_LABELS[policy.channel]}</div>
                  </TableCell>
                  <TableCell>{policy.type}</TableCell>
                  <TableCell>
                    <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium bg-secondary text-secondary-foreground">
                      {POLICY_STATUS_LABELS[policy.status]}
                    </span>
                  </TableCell>
                  <TableCell className="text-right">
                    {formatCurrency(policy.annualPremium)}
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
