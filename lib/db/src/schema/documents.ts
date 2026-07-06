import { pgTable, serial, text, integer, timestamp } from "drizzle-orm/pg-core";
import { policiesTable } from "./policies";

export const documentsTable = pgTable("documents", {
  id: serial("id").primaryKey(),
  scope: text("scope").notNull().default("demo"),
  policyId: integer("policy_id")
    .notNull()
    .references(() => policiesTable.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  type: text("type").notNull(),
  description: text("description"),
  objectPath: text("object_path"),
  contentType: text("content_type"),
  sizeBytes: integer("size_bytes"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type Document = typeof documentsTable.$inferSelect;
export type InsertDocument = typeof documentsTable.$inferInsert;
