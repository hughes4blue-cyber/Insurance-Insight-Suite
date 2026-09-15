import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useCreateRevenueTransaction,
  useListBrokers,
  useListPolicies,
  RevenueBusinessSide,
  RevenueTransactionType,
  RevenueTransactionStatus,
  getGetRevenueDashboardQueryKey,
  getListRevenueTransactionsQueryKey,
  getListBrokersQueryKey,
  getListPoliciesQueryKey
} from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { Loader2 } from "lucide-react";

export function RecordTransactionDialog({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState<RevenueBusinessSide>("wholesale");
  const [type, setType] = useState<RevenueTransactionType>("agency_revenue_received");
  const [status, setStatus] = useState<RevenueTransactionStatus>("received");
  const [amount, setAmount] = useState("");
  const [transactionDate, setTransactionDate] = useState(() => new Date().toISOString().split("T")[0]);
  const [dueDate, setDueDate] = useState("");
  const [policyId, setPolicyId] = useState("");
  const [brokerId, setBrokerId] = useState("");
  const [notes, setNotes] = useState("");

  const { toast } = useToast();
  const queryClient = useQueryClient();
  const createTx = useCreateRevenueTransaction();

  const { data: brokers } = useListBrokers({ query: { enabled: open, queryKey: getListBrokersQueryKey() } });
  const { data: policies } = useListPolicies(undefined, { query: { enabled: open, queryKey: getListPoliciesQueryKey() } });
  const statusOptions: Array<{ value: RevenueTransactionStatus; label: string }> =
    type === "broker_commission_paid"
      ? [
          { value: "scheduled", label: "Scheduled" },
          { value: "paid", label: "Paid" },
          { value: "overdue", label: "Overdue" },
        ]
      : [
          { value: "scheduled", label: "Scheduled" },
          { value: "received", label: "Received" },
          { value: "overdue", label: "Overdue" },
        ];

  const handleTypeChange = (value: RevenueTransactionType) => {
    setType(value);
    setStatus(value === "broker_commission_paid" ? "paid" : "received");
    if (value === "broker_commission_paid") setSide("wholesale");
  };

  const handleSideChange = (value: RevenueBusinessSide) => {
    setSide(value);
    if (value === "retail") {
      setBrokerId("");
      if (type === "broker_commission_paid") {
        setType("agency_revenue_received");
        setStatus("received");
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount || isNaN(Number(amount))) {
      toast({ title: "Invalid amount", variant: "destructive" });
      return;
    }

    createTx.mutate(
      {
        data: {
          businessSide: side,
          type,
          status,
          amount: Number(amount),
          transactionDate,
          dueDate: dueDate || null,
          policyId: policyId ? Number(policyId) : null,
          brokerId: brokerId ? Number(brokerId) : null,
          notes: notes || null,
        }
      },
      {
        onSuccess: () => {
          toast({ title: "Transaction recorded successfully" });
          setOpen(false);
          // Invalidate relevant queries
          queryClient.invalidateQueries({ queryKey: getGetRevenueDashboardQueryKey({ side: "all" }) });
          queryClient.invalidateQueries({ queryKey: getGetRevenueDashboardQueryKey({ side: "wholesale" }) });
          queryClient.invalidateQueries({ queryKey: getGetRevenueDashboardQueryKey({ side: "retail" }) });
          queryClient.invalidateQueries({ queryKey: getListRevenueTransactionsQueryKey({ side: "all" }) });
          queryClient.invalidateQueries({ queryKey: getListRevenueTransactionsQueryKey({ side: "wholesale" }) });
          queryClient.invalidateQueries({ queryKey: getListRevenueTransactionsQueryKey({ side: "retail" }) });
          // Reset form
          setAmount("");
          setDueDate("");
          setPolicyId("");
          setBrokerId("");
          setNotes("");
        },
        onError: () => {
          toast({ title: "Failed to record transaction", variant: "destructive" });
        }
      }
    );
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {children}
      </DialogTrigger>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle>Record Revenue Transaction</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4 py-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Business Side</Label>
              <Select value={side} onValueChange={handleSideChange}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="wholesale">Affinity Risk — Wholesale</SelectItem>
                  <SelectItem value="retail">Apex Risk — Retail</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Type</Label>
              <Select value={type} onValueChange={handleTypeChange}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="agency_revenue_received">Agency Revenue Received</SelectItem>
                  {side === "wholesale" && (
                    <SelectItem value="broker_commission_paid">Broker Commission</SelectItem>
                  )}
                  <SelectItem value="premium_payment">Premium Payment</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Amount</Label>
              <Input 
                type="number" 
                step="0.01" 
                value={amount} 
                onChange={(e) => setAmount(e.target.value)} 
                required 
                placeholder="0.00"
              />
            </div>
            <div className="space-y-2">
              <Label>Status</Label>
              <Select value={status} onValueChange={(v: RevenueTransactionStatus) => setStatus(v)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {statusOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Transaction Date</Label>
              <Input 
                type="date" 
                value={transactionDate} 
                onChange={(e) => setTransactionDate(e.target.value)} 
                required 
              />
            </div>
            <div className="space-y-2">
              <Label>Due Date (Optional)</Label>
              <Input 
                type="date" 
                value={dueDate} 
                onChange={(e) => setDueDate(e.target.value)} 
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Policy (Optional)</Label>
              <Select value={policyId} onValueChange={setPolicyId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select policy..." />
                </SelectTrigger>
                <SelectContent>
                  {policies?.map(p => (
                    <SelectItem key={p.id} value={p.id.toString()}>{p.policyNumber} ({p.clientName})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>
                Broker {type === "broker_commission_paid" ? "(Required)" : "(Optional)"}
              </Label>
              <Select value={brokerId} onValueChange={setBrokerId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select broker..." />
                </SelectTrigger>
                <SelectContent>
                  {side === "wholesale" && brokers?.map(b => (
                    <SelectItem key={b.id} value={b.id.toString()}>{b.companyName}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-2">
            <Label>Notes</Label>
            <Textarea 
              value={notes} 
              onChange={(e) => setNotes(e.target.value)} 
              placeholder="Optional notes..." 
              rows={2}
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={createTx.isPending}>
              {createTx.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              Record Transaction
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
