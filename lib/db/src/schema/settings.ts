import {
  pgTable,
  serial,
  integer,
  text,
  boolean,
  timestamp,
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
    financialSyncUrl: text("financial_sync_url"),
    financialSyncIntervalMinutes: integer("financial_sync_interval_minutes"),
    financialSyncEnabled: boolean("financial_sync_enabled").notNull().default(false),
    financialSyncStatus: text("financial_sync_status").notNull().default("disconnected"),
    financialSyncLastAttemptAt: timestamp("financial_sync_last_attempt_at", { withTimezone: true }),
    financialSyncLastSuccessAt: timestamp("financial_sync_last_success_at", { withTimezone: true }),
    financialSyncNextRunAt: timestamp("financial_sync_next_run_at", { withTimezone: true }),
    financialSyncError: text("financial_sync_error"),
    financialSyncLastRecordCount: integer("financial_sync_last_record_count"),
  },
  (t) => [uniqueIndex("settings_scope_unique").on(t.scope)],
);

export type Settings = typeof settingsTable.$inferSelect;
export type InsertSettings = typeof settingsTable.$inferInsert;
