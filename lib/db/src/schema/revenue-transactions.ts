import {
  pgTable,
  serial,
  text,
  integer,
  doublePrecision,
  timestamp,
  date,
} from "drizzle-orm/pg-core";
import { brokersTable } from "./brokers";
import { policiesTable } from "./policies";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const revenueTransactionsTable = pgTable("revenue_transactions", {
  id: serial("id").primaryKey(),
  scope: text("scope").notNull().default("demo"),
  policyId: integer("policy_id").references(() => policiesTable.id, {
    onDelete: "set null",
  }),
  brokerId: integer("broker_id").references(() => brokersTable.id, {
    onDelete: "set null",
  }),
  businessSide: text("business_side").notNull(),
  type: text("type").notNull(),
  amount: doublePrecision("amount").notNull(),
  transactionDate: date("transaction_date", { mode: "string" }).notNull(),
  dueDate: date("due_date", { mode: "string" }),
  status: text("status").notNull(),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export type RevenueTransaction = typeof revenueTransactionsTable.$inferSelect;
export const insertRevenueTransactionSchema = createInsertSchema(
  revenueTransactionsTable,
).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertRevenueTransaction = z.infer<
  typeof insertRevenueTransactionSchema
>;