import {
  pgTable,
  serial,
  text,
  integer,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { policiesTable } from "./policies";
import { leadsTable } from "./leads";

export const suspensesTable = pgTable(
  "suspenses",
  {
    id: serial("id").primaryKey(),
    scope: text("scope").notNull().default("demo"),
    policyId: integer("policy_id").references(() => policiesTable.id, {
      onDelete: "cascade",
    }),
    leadId: integer("lead_id").references(() => leadsTable.id, {
      onDelete: "cascade",
    }),
    agentName: text("agent_name"),
    milestone: text("milestone").notNull(),
    title: text("title").notNull(),
    dueDate: text("due_date").notNull(),
    status: text("status").notNull().default("open"),
    note: text("note"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("suspenses_policy_milestone_unique").on(
      table.policyId,
      table.milestone,
    ),
  ],
);

export type Suspense = typeof suspensesTable.$inferSelect;
export type InsertSuspense = typeof suspensesTable.$inferInsert;
