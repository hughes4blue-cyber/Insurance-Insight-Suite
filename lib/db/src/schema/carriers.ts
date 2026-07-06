import { pgTable, serial, text } from "drizzle-orm/pg-core";

export const carriersTable = pgTable("carriers", {
  id: serial("id").primaryKey(),
  scope: text("scope").notNull().default("demo"),
  name: text("name").notNull(),
  underwriter: text("underwriter"),
  underwriterEmail: text("underwriter_email"),
  contact: text("contact"),
  agencyCode: text("agency_code"),
});

export type Carrier = typeof carriersTable.$inferSelect;
export type InsertCarrier = typeof carriersTable.$inferInsert;
