import { pgTable, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

/**
 * Invite-only mapping between a Clerk customer login and a client (insured)
 * account. A customer sees no data until a staff member grants them a link
 * here. Grants are created by email: if a Clerk user with that email already
 * exists the row is created "active" (`clerkUserId` set); otherwise it is a
 * "pending" invite (`clerkUserId` null) that is claimed automatically the
 * first time that email signs in. `clientKey` is the normalized grouping key
 * (see `normalizeClientNameKey`), so a customer is matched to every policy
 * whose `clientName` normalizes to the same key. `clientName` stores the
 * canonical display spelling at grant time. `email` is stored lowercased and
 * is the dedup key for grants.
 */
export const customerLinksTable = pgTable(
  "customer_links",
  {
    id: serial("id").primaryKey(),
    scope: text("scope").notNull().default("demo"),
    clerkUserId: text("clerk_user_id"),
    email: text("email"),
    clientKey: text("client_key").notNull(),
    clientName: text("client_name").notNull(),
    grantedBy: text("granted_by"),
    /** When the invite email was last (re)sent; null if never sent. */
    lastSentAt: timestamp("last_sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("customer_links_user_client_key").on(
      table.clerkUserId,
      table.clientKey,
    ),
    uniqueIndex("customer_links_email_client_key").on(
      table.email,
      table.clientKey,
    ),
  ],
);

export type CustomerLink = typeof customerLinksTable.$inferSelect;
export type InsertCustomerLink = typeof customerLinksTable.$inferInsert;
