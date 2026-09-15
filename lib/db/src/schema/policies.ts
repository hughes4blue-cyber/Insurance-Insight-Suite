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
import { leadsTable } from "./leads";
import { brokersTable } from "./brokers";

export const policiesTable = pgTable("policies", {
  id: serial("id").primaryKey(),
  scope: text("scope").notNull().default("demo"),
  policyNumber: text("policy_number").notNull(),
  type: text("type").notNull(),
  clientName: text("client_name").notNull(),
  leadId: integer("lead_id").references(() => leadsTable.id, {
    onDelete: "set null",
  }),
  brokerId: integer("broker_id").references(() => brokersTable.id, {
    onDelete: "set null",
  }),
  channel: text("channel").notNull(),
  clientType: text("client_type").notNull(),
  classCode: text("class_code"),
  status: text("status").notNull().default("active"),
  effectiveDate: text("effective_date"),
  expirationDate: text("expiration_date"),
  carrier: text("carrier"),
  agent: text("agent"),
  annualPremium: doublePrecision("annual_premium"),
  taxes: doublePrecision("taxes"),
  fees: doublePrecision("fees"),
  surcharges: doublePrecision("surcharges"),
  paymentPlan: text("payment_plan"),
  agencyCommissionAmount: doublePrecision("agency_commission_amount"),
  agencyCommissionPercent: doublePrecision("agency_commission_percent"),
  premiumCollected: doublePrecision("premium_collected"),
  balance: doublePrecision("balance"),
  pastDueBalance: doublePrecision("past_due_balance"),
  limits: text("limits"),
  deductibles: text("deductibles"),
  endorsements: text("endorsements"),
  additionalInsureds: text("additional_insureds"),
  underwriter: text("underwriter"),
  underwriterEmail: text("underwriter_email"),
  carrierContact: text("carrier_contact"),
  agencyCode: text("agency_code"),
  renewalStatus: text("renewal_status"),
  renewalPremium: doublePrecision("renewal_premium"),
  expiringPremium: doublePrecision("expiring_premium"),
  renewalIncreasePercent: doublePrecision("renewal_increase_percent"),
  renewalNotes: text("renewal_notes"),
  atRisk: boolean("at_risk").notNull().default(false),
  notes: text("notes"),
  source: text("source"),
  sourceRecordId: text("source_record_id"),
  importedAt: timestamp("imported_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (t) => [
  uniqueIndex("policies_scope_source_record_unique").on(
    t.scope,
    t.source,
    t.sourceRecordId,
  ),
]);

export type Policy = typeof policiesTable.$inferSelect;
export type InsertPolicy = typeof policiesTable.$inferInsert;
