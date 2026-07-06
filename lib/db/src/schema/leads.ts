import {
  pgTable,
  serial,
  text,
  integer,
  doublePrecision,
  timestamp,
} from "drizzle-orm/pg-core";

export const leadsTable = pgTable("leads", {
  id: serial("id").primaryKey(),
  scope: text("scope").notNull().default("demo"),
  companyName: text("company_name").notNull(),
  contactName: text("contact_name"),
  phone: text("phone"),
  email: text("email"),
  address: text("address"),
  channel: text("channel").notNull(),
  clientType: text("client_type").notNull(),
  stage: text("stage").notNull().default("new_lead"),
  insuranceTypes: text("insurance_types").array().notNull().default([]),
  businessType: text("business_type"),
  classCode: text("class_code"),
  currentCarrier: text("current_carrier"),
  currentPremium: doublePrecision("current_premium"),
  renewalDate: text("renewal_date"),
  industry: text("industry"),
  yearsInBusiness: integer("years_in_business"),
  annualRevenue: doublePrecision("annual_revenue"),
  numberOfEmployees: integer("number_of_employees"),
  annualPayroll: doublePrecision("annual_payroll"),
  claimsHistory: text("claims_history"),
  fleetSize: integer("fleet_size"),
  subcontractors: text("subcontractors"),
  leadSource: text("lead_source"),
  agentName: text("agent_name"),
  estimatedPremium: doublePrecision("estimated_premium"),
  closeProbability: integer("close_probability"),
  crossSellOpportunities: text("cross_sell_opportunities"),
  followUpDate: text("follow_up_date"),
  concerns: text("concerns"),
  quoteDate: text("quote_date"),
  bindingDate: text("binding_date"),
  lossDate: text("loss_date"),
  lossReason: text("loss_reason"),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type Lead = typeof leadsTable.$inferSelect;
export type InsertLead = typeof leadsTable.$inferInsert;
