import { pgTable, serial, text, integer, timestamp } from "drizzle-orm/pg-core";
import { policiesTable } from "./policies";
import { suspensesTable } from "./suspenses";

export const emailsTable = pgTable("emails", {
  id: serial("id").primaryKey(),
  scope: text("scope").notNull().default("demo"),
  policyId: integer("policy_id").references(() => policiesTable.id, {
    onDelete: "cascade",
  }),
  suspenseId: integer("suspense_id").references(() => suspensesTable.id, {
    onDelete: "set null",
  }),
  recipient: text("recipient").notNull(),
  recipientType: text("recipient_type").notNull().default("other"),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  sentBy: text("sent_by"),
  messageId: text("message_id"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type Email = typeof emailsTable.$inferSelect;
export type InsertEmail = typeof emailsTable.$inferInsert;
