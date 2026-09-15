import {
  pgTable,
  serial,
  integer,
  text,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const settingsTable = pgTable(
  "settings",
  {
    id: serial("id").primaryKey(),
    scope: text("scope").notNull().default("demo"),
    redDays: integer("red_days").notNull().default(3),
    yellowDays: integer("yellow_days").notNull().default(10),
    financialSource: text("financial_source"),
  },
  (t) => [uniqueIndex("settings_scope_unique").on(t.scope)],
);

export type Settings = typeof settingsTable.$inferSelect;
export type InsertSettings = typeof settingsTable.$inferInsert;
