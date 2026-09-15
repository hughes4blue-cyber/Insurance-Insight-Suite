import {
  pgTable,
  serial,
  text,
  integer,
  doublePrecision,
  boolean,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

/**
 * A broker is an agency-side wholesale relationship.  This is deliberately
 * separate from carriers: one broker may place business with many carriers.
 * HubSpot's multi-value associations are retained as arrays so imports do not
 * lose the source CRM relationships.
 */
export const brokersTable = pgTable(
  "brokers",
  {
    id: serial("id").primaryKey(),
    scope: text("scope").notNull().default("demo"),
    normalizedNameKey: text("normalized_name_key").notNull(),
    companyName: text("company_name").notNull(),
    owner: text("owner"),
    email: text("email"),
    phone: text("phone"),
    address: text("address"),
    city: text("city"),
    state: text("state"),
    postalCode: text("postal_code"),
    website: text("website"),
    domain: text("domain"),
    onboardingStatus: text("onboarding_status"),
    commissionRate: doublePrecision("commission_rate"),
    tier: text("tier"),
    achReceived: boolean("ach_received"),
    signedContract: boolean("signed_contract"),
    w9Received: boolean("w9_received"),
    associatedContacts: text("associated_contacts").array().notNull().default([]),
    associatedDeals: text("associated_deals").array().notNull().default([]),
    associatedContactCount: integer("associated_contact_count"),
    associatedDealCount: integer("associated_deal_count"),
    openDealCount: integer("open_deal_count"),
    openDealValue: doublePrecision("open_deal_value"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => ({
    scopeNormalizedNameKey: uniqueIndex("brokers_scope_normalized_name_key")
      .on(table.scope, table.normalizedNameKey),
  }),
);

export type Broker = typeof brokersTable.$inferSelect;
export const insertBrokerSchema = createInsertSchema(brokersTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertBroker = z.infer<typeof insertBrokerSchema>;