import { useState } from "react";
import { useListCarriers, useCreateCarrier, getListCarriersQueryKey } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Loader2, Plus, Search } from "lucide-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";

const formSchema = z.object({
  name: z.string().min(1, "Name is required"),
  underwriter: z.string().optional(),
  underwriterEmail: z.string().email("Invalid email").optional().or(z.literal("")),
  agencyCode: z.string().optional(),
});

export default function Carriers() {
  const [search, setSearch] = useState("");
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: carriers, isLoading, error } = useListCarriers();
  const createCarrier = useCreateCarrier();

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: { name: "", underwriter: "", underwriterEmail: "", agencyCode: "" },
  });

  const onSubmit = (values: z.infer<typeof formSchema>) => {
    createCarrier.mutate({ data: values }, {
      onSuccess: () => {
        setIsDialogOpen(false);
        form.reset();
        queryClient.invalidateQueries({ queryKey: getListCarriersQueryKey() });
        toast({ title: "Carrier added successfully" });
      },
      onError: () => toast({ title: "Failed to add carrier", variant: "destructive" })
    });
  };

  const filteredCarriers = carriers?.filter(c => 
    c.name.toLowerCase().includes(search.toLowerCase()) || 
    (c.underwriter || "").toLowerCase().includes(search.toLowerCase())
  ) || [];

  return (
    <div className="flex-1 p-8 max-w-5xl mx-auto w-full flex flex-col h-full bg-muted/20">
      <div className="flex justify-between items-center mb-8 shrink-0">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Carriers</h1>
          <p className="text-muted-foreground mt-2">Manage carrier relationships and underwriter contacts.</p>
        </div>
        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogTrigger asChild>
            <Button><Plus className="w-4 h-4 mr-2" /> Add Carrier</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Add New Carrier</DialogTitle>
            </DialogHeader>
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Carrier Name</FormLabel>
                      <FormControl><Input {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="underwriter"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Underwriter Name</FormLabel>
                      <FormControl><Input {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="underwriterEmail"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Underwriter Email</FormLabel>
                      <FormControl><Input type="email" {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="agencyCode"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Agency Code</FormLabel>
                      <FormControl><Input {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <DialogFooter>
                  <Button type="submit" disabled={createCarrier.isPending}>
                    {createCarrier.isPending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
                    Save
                  </Button>
                </DialogFooter>
              </form>
            </Form>
          </DialogContent>
        </Dialog>
      </div>

      <div className="flex mb-6 shrink-0">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input 
            placeholder="Search carriers..." 
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      <div className="flex-1 overflow-auto bg-card rounded-md border shadow-sm">
        {isLoading ? (
          <div className="p-8 flex items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
          </div>
        ) : error ? (
          <div className="p-8 text-destructive text-center">Failed to load carriers.</div>
        ) : !filteredCarriers.length ? (
          <div className="p-8 text-muted-foreground text-center">No carriers found.</div>
        ) : (
          <Table>
            <TableHeader className="sticky top-0 bg-card z-10">
              <TableRow>
                <TableHead>Carrier Name</TableHead>
                <TableHead>Agency Code</TableHead>
                <TableHead>Underwriter</TableHead>
                <TableHead>Email</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredCarriers.map(carrier => (
                <TableRow key={carrier.id}>
                  <TableCell className="font-medium">{carrier.name}</TableCell>
                  <TableCell>{carrier.agencyCode || '-'}</TableCell>
                  <TableCell>{carrier.underwriter || '-'}</TableCell>
                  <TableCell>
                    {carrier.underwriterEmail ? (
                      <a href={`mailto:${carrier.underwriterEmail}`} className="text-primary hover:underline">
                        {carrier.underwriterEmail}
                      </a>
                    ) : '-'}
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
