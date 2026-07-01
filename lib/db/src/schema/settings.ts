import { pgTable, serial, integer } from "drizzle-orm/pg-core";

export const settingsTable = pgTable("settings", {
  id: serial("id").primaryKey(),
  redDays: integer("red_days").notNull().default(3),
  yellowDays: integer("yellow_days").notNull().default(10),
});

export type Settings = typeof settingsTable.$inferSelect;
export type InsertSettings = typeof settingsTable.$inferInsert;
