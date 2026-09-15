import { useState } from "react";
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  flexRender,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { type Broker } from "@workspace/api-client-react";
import { CheckCircle2, XCircle } from "lucide-react";
import { formatCurrency } from "@/lib/utils";

interface BrokerDirectoryProps {
  brokers: Broker[];
}

const columns: ColumnDef<Broker>[] = [
  {
    accessorKey: "companyName",
    header: "Broker Name",
    cell: ({ row }) => <span className="font-medium text-primary">{row.original.companyName}</span>,
  },
  {
    accessorKey: "tier",
    header: "Tier",
    cell: ({ row }) => {
      const t = row.original.tier;
      if (!t) return <span className="text-muted-foreground">-</span>;
      return <span className="px-2 py-0.5 rounded text-xs bg-secondary text-secondary-foreground font-medium">{t}</span>;
    },
  },
  {
    accessorKey: "commissionRate",
    header: "Rate",
    cell: ({ row }) => {
      const r = row.original.commissionRate;
      if (r === null || r === undefined) return <span className="text-muted-foreground">-</span>;
      return <span>{r}%</span>;
    },
  },
  {
    id: "checkpoints",
    header: "Onboarding Checkpoints",
    cell: ({ row }) => {
      const b = row.original;
      return (
        <div className="flex items-center gap-4 text-xs">
          <div className="flex items-center gap-1">
            {b.signedContract ? <CheckCircle2 className="w-3.5 h-3.5 text-green-600" /> : <XCircle className="w-3.5 h-3.5 text-red-600" />}
            <span className={b.signedContract ? "text-foreground" : "text-muted-foreground"}>Contract</span>
          </div>
          <div className="flex items-center gap-1">
            {b.w9Received ? <CheckCircle2 className="w-3.5 h-3.5 text-green-600" /> : <XCircle className="w-3.5 h-3.5 text-red-600" />}
            <span className={b.w9Received ? "text-foreground" : "text-muted-foreground"}>W9</span>
          </div>
          <div className="flex items-center gap-1">
            {b.achReceived ? <CheckCircle2 className="w-3.5 h-3.5 text-green-600" /> : <XCircle className="w-3.5 h-3.5 text-red-600" />}
            <span className={b.achReceived ? "text-foreground" : "text-muted-foreground"}>ACH</span>
          </div>
        </div>
      );
    }
  },
  {
    accessorKey: "openDealCount",
    header: "Open Deals",
    cell: ({ row }) => row.original.openDealCount || 0,
  },
  {
    accessorKey: "openDealValue",
    header: "Pipeline Value",
    cell: ({ row }) => formatCurrency(row.original.openDealValue || 0),
  }
];

export function BrokerDirectory({ brokers }: BrokerDirectoryProps) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [globalFilter, setGlobalFilter] = useState("");

  const table = useReactTable({
    data: brokers,
    columns,
    state: { sorting, globalFilter },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 10 } },
  });

  return (
    <div className="space-y-4">
      <Input
        placeholder="Search brokers..."
        value={globalFilter}
        onChange={(e) => setGlobalFilter(e.target.value)}
        className="max-w-sm bg-white dark:bg-transparent"
      />

      <div className="rounded-md border bg-card">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header) => (
                  <TableHead key={header.id} onClick={header.column.getToggleSortingHandler()} className="cursor-pointer select-none">
                    <div className="flex items-center gap-2">
                      {flexRender(header.column.columnDef.header, header.getContext())}
                      {{ asc: " 🔼", desc: " 🔽" }[header.column.getIsSorted() as string] ?? null}
                    </div>
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.length > 0 ? (
              table.getRowModel().rows.map((row) => (
                <TableRow key={row.id}>
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={columns.length} className="h-24 text-center">
                  No brokers found.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex items-center justify-between">
        <div className="text-sm text-muted-foreground">
          Showing {table.getState().pagination.pageIndex * table.getState().pagination.pageSize + 1} to{" "}
          {Math.min((table.getState().pagination.pageIndex + 1) * table.getState().pagination.pageSize, table.getFilteredRowModel().rows.length)}{" "}
          of {table.getFilteredRowModel().rows.length} brokers
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => table.previousPage()} disabled={!table.getCanPreviousPage()}>Previous</Button>
          <Button variant="outline" size="sm" onClick={() => table.nextPage()} disabled={!table.getCanNextPage()}>Next</Button>
        </div>
      </div>
    </div>
  );
}
