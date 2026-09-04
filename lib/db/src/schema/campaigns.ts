import {
  pgTable,
  serial,
  text,
  integer,
  timestamp,
  date,
  primaryKey,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const campaignFlyersTable = pgTable("campaign_flyers", {
  id: serial("id").primaryKey(),
  scope: text("scope").notNull().default("demo"),
  objectPath: text("object_path").notNull().unique(),
  name: text("name").notNull(),
  contentType: text("content_type").notNull(),
  size: integer("size").notNull(),
  createdBy: text("created_by"),
  claimedAt: timestamp("claimed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const campaignsTable = pgTable("campaigns", {
  id: serial("id").primaryKey(),
  scope: text("scope").notNull().default("demo"),
  name: text("name").notNull(),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  audience: text("audience").notNull(),
  status: text("status").notNull().default("draft"),
  dailyLimit: integer("daily_limit").notNull().default(500),
  publicBaseUrl: text("public_base_url"),
  leaseToken: text("lease_token"),
  leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
  flyerId: integer("flyer_id").references(() => campaignFlyersTable.id, {
    onDelete: "set null",
  }),
  flyerObjectPath: text("flyer_object_path"),
  flyerName: text("flyer_name"),
  flyerContentType: text("flyer_content_type"),
  flyerSize: integer("flyer_size"),
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const campaignRecipientsTable = pgTable("campaign_recipients", {
  id: serial("id").primaryKey(),
  campaignId: integer("campaign_id")
    .notNull()
    .references(() => campaignsTable.id, { onDelete: "cascade" }),
  scope: text("scope").notNull().default("demo"),
  email: text("email").notNull(),
  name: text("name"),
  source: text("source").notNull(),
  sourceId: integer("source_id"),
  status: text("status").notNull().default("pending"),
  unsubscribeToken: text("unsubscribe_token").notNull().unique(),
  providerMessageId: text("provider_message_id"),
  providerEvent: text("provider_event"),
  providerCheckedAt: timestamp("provider_checked_at", { withTimezone: true }),
  leaseToken: text("lease_token"),
  error: text("error"),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const campaignSuppressionsTable = pgTable(
  "campaign_suppressions",
  {
    id: serial("id").primaryKey(),
    scope: text("scope").notNull().default("demo"),
    email: text("email").notNull(),
    reason: text("reason").notNull(),
    source: text("source").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("campaign_suppressions_scope_email_idx").on(table.scope, table.email)],
);

export const campaignDeliveryQuotasTable = pgTable(
  "campaign_delivery_quotas",
  {
    scope: text("scope").notNull(),
    day: date("day").notNull(),
    sentCount: integer("sent_count").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.scope, table.day] })],
);

export type Campaign = typeof campaignsTable.$inferSelect;
export type CampaignRecipient = typeof campaignRecipientsTable.$inferSelect;
export type CampaignFlyer = typeof campaignFlyersTable.$inferSelect;