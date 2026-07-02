import { pgTable, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

/**
 * Invite-only mapping between a Clerk customer login and a client (insured)
 * account. A customer sees no data until a staff member grants them a link
 * here. `clientKey` is the normalized grouping key (see
 * `normalizeClientNameKey`), so a customer is matched to every policy whose
 * `clientName` normalizes to the same key. `clientName` stores the canonical
 * display spelling at grant time.
 */
export const customerLinksTable = pgTable(
  "customer_links",
  {
    id: serial("id").primaryKey(),
    clerkUserId: text("clerk_user_id").notNull(),
    clientKey: text("client_key").notNull(),
    clientName: text("client_name").notNull(),
    grantedBy: text("granted_by"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("customer_links_user_client_key").on(
      table.clerkUserId,
      table.clientKey,
    ),
  ],
);

export type CustomerLink = typeof customerLinksTable.$inferSelect;
export type InsertCustomerLink = typeof customerLinksTable.$inferInsert;
