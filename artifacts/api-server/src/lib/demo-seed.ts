import { eq } from "drizzle-orm";
import {
  db,
  leadsTable,
  policiesTable,
  documentsTable,
  carriersTable,
  brokersTable,
  revenueTransactionsTable,
  suspensesTable,
  settingsTable,
  type InsertLead,
  type InsertPolicy,
  type InsertDocument,
  type InsertCarrier,
  type InsertBroker,
} from "@workspace/db";
import { syncAllSuspenses } from "./suspense-sync";

export interface DemoSeedCounts {
  leads: number;
  policies: number;
  carriers: number;
  documents: number;
  suspenses: number;
}

/** yyyy-mm-dd for today + offset days (UTC), so demo data stays fresh on reset. */
const dateFromToday = (offsetDays: number): string => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString().slice(0, 10);
};

const CARRIERS: InsertCarrier[] = [
  {
    name: "Progressive Commercial",
    underwriter: "Megan Holt",
    underwriterEmail: "mholt@progressivecommercial.example",
    contact: "(800) 555-0142",
    agencyCode: "PGR-4471",
  },
  {
    name: "Travelers",
    underwriter: "Robert Nguyen",
    underwriterEmail: "rnguyen@travelers.example",
    contact: "(866) 555-0188",
    agencyCode: "TRV-2093",
  },
  {
    name: "The Hartford",
    underwriter: "Aisha Bello",
    underwriterEmail: "abello@thehartford.example",
    contact: "(877) 555-0110",
    agencyCode: "HFD-7715",
  },
  {
    name: "Nationwide",
    underwriter: "Carlos Ibarra",
    underwriterEmail: "cibarra@nationwide.example",
    contact: "(800) 555-0175",
    agencyCode: "NAT-3320",
  },
  {
    name: "Great West Casualty",
    underwriter: "Lindsey Park",
    underwriterEmail: "lpark@greatwest.example",
    contact: "(800) 555-0163",
    agencyCode: "GWC-1188",
  },
  {
    name: "Berkshire Hathaway GUARD",
    underwriter: "Tom Fielder",
    underwriterEmail: "tfielder@guard.example",
    contact: "(888) 555-0129",
    agencyCode: "BHG-5502",
  },
];

const LEADS: InsertLead[] = [
  {
    companyName: "Ironclad Freight Lines",
    contactName: "Marcus Webb",
    phone: "(312) 555-0101",
    email: "marcus@ironcladfreight.example",
    channel: "broker",
    clientType: "transportation",
    stage: "new_lead",
    businessType: "new",
    insuranceTypes: ["commercial_auto", "general_liability"],
    fleetSize: 22,
    agentName: "James Carter",
    leadSource: "Referral",
    estimatedPremium: 168000,
    closeProbability: 30,
    followUpDate: dateFromToday(3),
    notes: "Shopping current Progressive policy, unhappy with claims service.",
  },
  {
    companyName: "Summit Retail Group",
    contactName: "Nina Patel",
    phone: "(212) 555-0110",
    email: "nina@summitretail.example",
    channel: "retail",
    clientType: "traditional_commercial",
    stage: "contact_attempted",
    businessType: "new",
    insuranceTypes: ["bop", "workers_compensation"],
    agentName: "Sarah Mitchell",
    leadSource: "Website",
    estimatedPremium: 42000,
    closeProbability: 45,
    followUpDate: dateFromToday(5),
  },
  {
    companyName: "Blue Ridge Haulers",
    contactName: "Dwight Sanders",
    phone: "(704) 555-0133",
    email: "dwight@blueridgehaulers.example",
    channel: "broker",
    clientType: "transportation",
    stage: "quote",
    businessType: "new",
    insuranceTypes: ["commercial_auto", "inland_marine", "non_trucking_liability"],
    fleetSize: 14,
    agentName: "Elena Rodriguez",
    leadSource: "Cold Call",
    estimatedPremium: 121000,
    closeProbability: 60,
    quoteDate: dateFromToday(-4),
    followUpDate: dateFromToday(2),
  },
  {
    companyName: "Harbor Point Restaurants",
    contactName: "Gloria Kim",
    phone: "(617) 555-0166",
    email: "gloria@harborpoint.example",
    channel: "retail",
    clientType: "traditional_commercial",
    stage: "negotiation",
    businessType: "new",
    insuranceTypes: ["bop", "workers_compensation", "umbrella_excess"],
    agentName: "Sarah Mitchell",
    leadSource: "Referral",
    estimatedPremium: 58500,
    closeProbability: 75,
    quoteDate: dateFromToday(-8),
    followUpDate: dateFromToday(1),
  },
  {
    companyName: "Cascade Last Mile Co",
    contactName: "Priya Raman",
    phone: "(206) 555-0177",
    email: "priya@cascadelastmile.example",
    channel: "last_mile_embedded",
    clientType: "transportation",
    stage: "new_lead",
    businessType: "new",
    insuranceTypes: ["commercial_auto", "occupational_accident"],
    fleetSize: 40,
    agentName: "David Chen",
    leadSource: "Partner Platform",
    estimatedPremium: 210000,
    closeProbability: 25,
    followUpDate: dateFromToday(7),
  },
  {
    companyName: "Meridian Construction",
    contactName: "Frank Delgado",
    phone: "(480) 555-0188",
    email: "frank@meridianbuild.example",
    channel: "retail",
    clientType: "traditional_commercial",
    stage: "contact_attempted",
    businessType: "new",
    insuranceTypes: ["general_liability", "workers_compensation", "commercial_auto"],
    agentName: "James Carter",
    leadSource: "Trade Show",
    estimatedPremium: 96000,
    closeProbability: 40,
    followUpDate: dateFromToday(4),
  },
  {
    companyName: "Evergreen Logistics",
    contactName: "Tara Whitfield",
    phone: "(503) 555-0199",
    email: "tara@evergreenlogistics.example",
    channel: "broker",
    clientType: "transportation",
    stage: "quote",
    businessType: "new",
    insuranceTypes: ["commercial_auto", "general_liability"],
    fleetSize: 8,
    agentName: "Elena Rodriguez",
    leadSource: "Referral",
    estimatedPremium: 74000,
    closeProbability: 55,
    quoteDate: dateFromToday(-2),
    followUpDate: dateFromToday(6),
  },
  {
    companyName: "Downtown Dental Partners",
    contactName: "Dr. Alan Reyes",
    phone: "(305) 555-0122",
    email: "areyes@downtowndental.example",
    channel: "retail",
    clientType: "traditional_commercial",
    stage: "lost",
    businessType: "new",
    insuranceTypes: ["professional_liability", "bop"],
    agentName: "Sarah Mitchell",
    leadSource: "Website",
    estimatedPremium: 31000,
    closeProbability: 0,
    lossDate: dateFromToday(-15),
    lossReason: "Stayed with incumbent carrier on price.",
  },
  {
    companyName: "TitanTech Manufacturing",
    contactName: "Wendy Osei",
    phone: "(313) 555-0144",
    email: "wendy@titantech.example",
    channel: "broker",
    clientType: "traditional_commercial",
    stage: "negotiation",
    businessType: "new",
    insuranceTypes: ["commercial_property", "general_liability", "umbrella_excess"],
    agentName: "David Chen",
    leadSource: "Referral",
    estimatedPremium: 143000,
    closeProbability: 70,
    quoteDate: dateFromToday(-6),
    followUpDate: dateFromToday(3),
  },
];

/**
 * Policies for existing insureds. Expiration offsets are relative to today so
 * that renewals (within ~90 days) and 90/60/30-day suspenses always populate.
 * `leadIndex` links a policy to a won lead (the insured that converted).
 */
type PolicySeed = Omit<InsertPolicy, "leadId"> & { leadIndex?: number };

const POLICIES: PolicySeed[] = [
  {
    policyNumber: "CA-2024-88121",
    type: "commercial_auto",
    clientName: "Peak Distribution Inc",
    channel: "broker",
    clientType: "transportation",
    status: "active",
    effectiveDate: dateFromToday(-320),
    expirationDate: dateFromToday(45),
    carrier: "Great West Casualty",
    agent: "James Carter",
    annualPremium: 184000,
    taxes: 5200,
    fees: 900,
    agencyCommissionPercent: 12,
    agencyCommissionAmount: 22080,
    premiumCollected: 150000,
    balance: 39100,
    paymentPlan: "installments",
    limits: "$1M CSL",
    deductibles: "$2,500",
    underwriter: "Lindsey Park",
    underwriterEmail: "lpark@greatwest.example",
    renewalStatus: "marketing",
    expiringPremium: 176000,
    renewalPremium: 189000,
    renewalIncreasePercent: 7.4,
    atRisk: false,
  },
  {
    policyNumber: "GL-2024-40233",
    type: "general_liability",
    clientName: "Peak Distribution Inc",
    channel: "broker",
    clientType: "transportation",
    status: "active",
    effectiveDate: dateFromToday(-320),
    expirationDate: dateFromToday(45),
    carrier: "Great West Casualty",
    agent: "James Carter",
    annualPremium: 38000,
    agencyCommissionPercent: 15,
    agencyCommissionAmount: 5700,
    premiumCollected: 38000,
    balance: 0,
    paymentPlan: "paid_in_full",
    limits: "$1M/$2M",
    renewalStatus: "marketing",
    atRisk: false,
  },
  {
    policyNumber: "WC-2024-55910",
    type: "workers_compensation",
    clientName: "Summit Retail Group",
    channel: "retail",
    clientType: "traditional_commercial",
    status: "active",
    effectiveDate: dateFromToday(-350),
    expirationDate: dateFromToday(15),
    carrier: "The Hartford",
    agent: "Sarah Mitchell",
    annualPremium: 46000,
    agencyCommissionPercent: 10,
    agencyCommissionAmount: 4600,
    premiumCollected: 30000,
    balance: 16000,
    pastDueBalance: 4200,
    paymentPlan: "installments",
    underwriter: "Aisha Bello",
    renewalStatus: "pending",
    expiringPremium: 44000,
    atRisk: true,
    renewalNotes: "Loss ratio elevated; carrier may non-renew if no improvement.",
  },
  {
    policyNumber: "BOP-2024-30877",
    type: "bop",
    clientName: "Harbor Point Restaurants",
    channel: "retail",
    clientType: "traditional_commercial",
    status: "active",
    effectiveDate: dateFromToday(-280),
    expirationDate: dateFromToday(85),
    carrier: "Nationwide",
    agent: "Sarah Mitchell",
    annualPremium: 52000,
    agencyCommissionPercent: 14,
    agencyCommissionAmount: 7280,
    premiumCollected: 52000,
    balance: 0,
    paymentPlan: "paid_in_full",
    limits: "$2M aggregate",
    renewalStatus: "marketing",
    atRisk: false,
  },
  {
    policyNumber: "CA-2024-71540",
    type: "commercial_auto",
    clientName: "Cascade Last Mile Co",
    channel: "last_mile_embedded",
    clientType: "transportation",
    status: "active",
    effectiveDate: dateFromToday(-300),
    expirationDate: dateFromToday(60),
    carrier: "Progressive Commercial",
    agent: "David Chen",
    annualPremium: 232000,
    taxes: 6800,
    agencyCommissionPercent: 8,
    agencyCommissionAmount: 18560,
    premiumCollected: 200000,
    balance: 38800,
    paymentPlan: "installments",
    limits: "$1M CSL",
    deductibles: "$1,000",
    underwriter: "Megan Holt",
    renewalStatus: "marketing",
    expiringPremium: 225000,
    renewalPremium: 244000,
    renewalIncreasePercent: 8.4,
    atRisk: false,
  },
  {
    policyNumber: "OA-2024-19004",
    type: "occupational_accident",
    clientName: "Cascade Last Mile Co",
    channel: "last_mile_embedded",
    clientType: "transportation",
    status: "active",
    effectiveDate: dateFromToday(-300),
    expirationDate: dateFromToday(60),
    carrier: "Berkshire Hathaway GUARD",
    agent: "David Chen",
    annualPremium: 41000,
    agencyCommissionPercent: 12,
    agencyCommissionAmount: 4920,
    premiumCollected: 30000,
    balance: 11000,
    paymentPlan: "installments",
    renewalStatus: "pending",
    atRisk: false,
  },
  {
    policyNumber: "CP-2024-62311",
    type: "commercial_property",
    clientName: "TitanTech Manufacturing",
    channel: "broker",
    clientType: "traditional_commercial",
    status: "active",
    effectiveDate: dateFromToday(-260),
    expirationDate: dateFromToday(105),
    carrier: "Travelers",
    agent: "David Chen",
    annualPremium: 118000,
    agencyCommissionPercent: 13,
    agencyCommissionAmount: 15340,
    premiumCollected: 118000,
    balance: 0,
    paymentPlan: "paid_in_full",
    limits: "$8M building / $3M contents",
    deductibles: "$25,000",
    underwriter: "Robert Nguyen",
    renewalStatus: "pending",
    atRisk: false,
  },
  {
    policyNumber: "GL-2023-90455",
    type: "general_liability",
    clientName: "Meridian Construction",
    channel: "retail",
    clientType: "traditional_commercial",
    status: "active",
    effectiveDate: dateFromToday(-200),
    expirationDate: dateFromToday(165),
    carrier: "The Hartford",
    agent: "James Carter",
    annualPremium: 64000,
    agencyCommissionPercent: 15,
    agencyCommissionAmount: 9600,
    premiumCollected: 48000,
    balance: 16000,
    paymentPlan: "installments",
    limits: "$1M/$2M",
    renewalStatus: "lost",
    atRisk: false,
  },
  {
    policyNumber: "CA-2023-33128",
    type: "commercial_auto",
    clientName: "Evergreen Logistics",
    channel: "broker",
    clientType: "transportation",
    status: "active",
    effectiveDate: dateFromToday(-190),
    expirationDate: dateFromToday(175),
    carrier: "Great West Casualty",
    agent: "Elena Rodriguez",
    annualPremium: 78000,
    agencyCommissionPercent: 12,
    agencyCommissionAmount: 9360,
    premiumCollected: 78000,
    balance: 0,
    paymentPlan: "paid_in_full",
    limits: "$1M CSL",
    renewalStatus: "lost",
    atRisk: false,
  },
  {
    policyNumber: "WC-2023-11276",
    type: "workers_compensation",
    clientName: "Meridian Construction",
    channel: "retail",
    clientType: "traditional_commercial",
    status: "active",
    effectiveDate: dateFromToday(-150),
    expirationDate: dateFromToday(215),
    carrier: "Berkshire Hathaway GUARD",
    agent: "James Carter",
    annualPremium: 88000,
    agencyCommissionPercent: 10,
    agencyCommissionAmount: 8800,
    premiumCollected: 60000,
    balance: 28000,
    paymentPlan: "installments",
    renewalStatus: "lost",
    atRisk: false,
  },
  {
    policyNumber: "CA-2022-77213",
    type: "commercial_auto",
    clientName: "Peak Distribution Inc",
    channel: "broker",
    clientType: "transportation",
    status: "expired",
    effectiveDate: dateFromToday(-700),
    expirationDate: dateFromToday(-335),
    carrier: "Progressive Commercial",
    agent: "James Carter",
    annualPremium: 168000,
    premiumCollected: 168000,
    balance: 0,
    paymentPlan: "installments",
    renewalStatus: "renewed",
    atRisk: false,
  },
];

/** Documents keyed by policy number so they attach after policies are inserted. */
const DOCUMENTS: Array<{ policyNumber: string } & Omit<InsertDocument, "policyId">> = [
  {
    policyNumber: "CA-2024-88121",
    name: "Peak Distribution - Dec Page 2024.pdf",
    type: "dec_page",
    description: "Current term declarations page.",
  },
  {
    policyNumber: "CA-2024-88121",
    name: "Peak Distribution - COI.pdf",
    type: "certificate_of_insurance",
    description: "Certificate for shipper contract.",
  },
  {
    policyNumber: "WC-2024-55910",
    name: "Summit Retail - Loss Runs.pdf",
    type: "loss_runs",
    description: "3-year loss runs for renewal review.",
  },
  {
    policyNumber: "BOP-2024-30877",
    name: "Harbor Point - Policy.pdf",
    type: "policy",
    description: "Full policy form.",
  },
  {
    policyNumber: "CA-2024-71540",
    name: "Cascade - Renewal Quote.pdf",
    type: "quote",
    description: "Renewal quote from Progressive.",
  },
];

/**
 * Wipe all demo-managed tables and reseed with fresh sample data. Suspenses are
 * regenerated from policy expiration dates via the normal sync engine so the
 * demo mirrors real behavior. Settings (color thresholds) are preserved.
 */
export async function seedDemoData(): Promise<DemoSeedCounts> {
  // CRITICAL: only ever touch scope="demo" rows. Real (live) client data lives
  // in the same database and must never be deleted or overwritten by a reseed.
  await db.delete(documentsTable).where(eq(documentsTable.scope, "demo"));
  await db.delete(revenueTransactionsTable).where(eq(revenueTransactionsTable.scope, "demo"));
  await db.delete(suspensesTable).where(eq(suspensesTable.scope, "demo"));
  await db.delete(policiesTable).where(eq(policiesTable.scope, "demo"));
  await db.delete(leadsTable).where(eq(leadsTable.scope, "demo"));
  await db.delete(carriersTable).where(eq(carriersTable.scope, "demo"));
  await db.delete(brokersTable).where(eq(brokersTable.scope, "demo"));

  await db
    .insert(carriersTable)
    .values(CARRIERS.map((c) => ({ ...c, scope: "demo" as const })));

  const demoBrokers: InsertBroker[] = [
    {
      scope: "demo",
      normalizedNameKey: "demo wholesale partners",
      companyName: "Demo Wholesale Partners",
      owner: "Demo Account Team",
      email: null,
      phone: null,
      address: null,
      city: "Demo City",
      state: "CA",
      postalCode: null,
      website: null,
      domain: null,
      onboardingStatus: "Complete",
      commissionRate: 0.1,
      tier: "Tier 1",
      achReceived: true,
      signedContract: true,
      w9Received: true,
      associatedContacts: [],
      associatedDeals: ["Peak Distribution Inc", "TitanTech Manufacturing"],
      associatedContactCount: 0,
      associatedDealCount: 2,
      openDealCount: 1,
      openDealValue: 125000,
    },
    {
      scope: "demo",
      normalizedNameKey: "demo regional brokerage",
      companyName: "Demo Regional Brokerage",
      owner: "Demo Account Team",
      email: null,
      phone: null,
      address: null,
      city: "Demo City",
      state: "WA",
      postalCode: null,
      website: null,
      domain: null,
      onboardingStatus: "Pending Contract",
      commissionRate: 0.08,
      tier: "Tier 2",
      achReceived: false,
      signedContract: false,
      w9Received: false,
      associatedContacts: [],
      associatedDeals: ["Evergreen Logistics"],
      associatedContactCount: 0,
      associatedDealCount: 1,
      openDealCount: 1,
      openDealValue: 74000,
    },
  ];
  const insertedBrokers = await db
    .insert(brokersTable)
    .values(demoBrokers)
    .returning({ id: brokersTable.id, normalizedNameKey: brokersTable.normalizedNameKey });
  const brokerByKey = new Map(
    insertedBrokers.map((broker) => [broker.normalizedNameKey, broker.id]),
  );

  const insertedLeads = await db
    .insert(leadsTable)
    .values(LEADS.map((l) => ({ ...l, scope: "demo" as const })))
    .returning({ id: leadsTable.id });

  const policyRows: InsertPolicy[] = POLICIES.map(({ leadIndex, ...rest }) => ({
    ...rest,
    scope: "demo" as const,
    brokerId:
      rest.channel === "broker"
        ? brokerByKey.get(
            rest.clientName === "Evergreen Logistics"
              ? "demo regional brokerage"
              : "demo wholesale partners",
          ) ?? null
        : null,
    leadId:
      leadIndex != null && insertedLeads[leadIndex]
        ? insertedLeads[leadIndex].id
        : null,
  }));

  const insertedPolicies = await db
    .insert(policiesTable)
    .values(policyRows)
    .returning({ id: policiesTable.id, policyNumber: policiesTable.policyNumber });

  const policyIdByNumber = new Map(
    insertedPolicies.map((p) => [p.policyNumber, p.id]),
  );

  const demoToday = dateFromToday(0);
  const ledgerRows = insertedPolicies.flatMap((policy) => {
    const seed = POLICIES.find((item) => item.policyNumber === policy.policyNumber);
    if (!seed) return [];
    const brokerId =
      seed.channel === "broker"
        ? seed.clientName === "Evergreen Logistics"
          ? brokerByKey.get("demo regional brokerage") ?? null
          : brokerByKey.get("demo wholesale partners") ?? null
        : null;
    const premium = seed.annualPremium ?? 0;
    const commission = seed.agencyCommissionAmount ?? premium * (seed.agencyCommissionPercent ?? 0) / 100;
    return [
      {
        scope: "demo" as const,
        policyId: policy.id,
        brokerId,
        businessSide: seed.channel === "broker" ? "wholesale" : "retail",
        type: "premium_payment",
        amount: Math.min(seed.premiumCollected ?? 0, premium),
        transactionDate: demoToday,
        dueDate: dateFromToday(-15),
        status: "received",
        notes: "Demo payment receipt",
      },
      {
        scope: "demo" as const,
        policyId: policy.id,
        brokerId,
        businessSide: seed.channel === "broker" ? "wholesale" : "retail",
        type: "agency_revenue_received",
        amount: commission * 0.55,
        transactionDate: demoToday,
        dueDate: dateFromToday(-5),
        status: "received",
        notes: "Demo agency revenue receipt",
      },
      ...(seed.channel === "broker"
        ? [
            {
              scope: "demo" as const,
              policyId: policy.id,
              brokerId,
              businessSide: "wholesale" as const,
              type: "broker_commission_paid",
              amount: commission * (seed.clientName === "Evergreen Logistics" ? 0.08 : 0.1),
              transactionDate: demoToday,
              dueDate: dateFromToday(15),
              status: "scheduled" as const,
              notes: "Demo broker commission",
            },
          ]
        : []),
    ];
  });
  if (ledgerRows.length) await db.insert(revenueTransactionsTable).values(ledgerRows);

  const documentRows: InsertDocument[] = DOCUMENTS.flatMap(
    ({ policyNumber, ...doc }) => {
      const policyId = policyIdByNumber.get(policyNumber);
      return policyId ? [{ ...doc, policyId, scope: "demo" as const }] : [];
    },
  );
  if (documentRows.length) {
    await db.insert(documentsTable).values(documentRows);
  }

  const existingSettings = await db
    .select()
    .from(settingsTable)
    .where(eq(settingsTable.scope, "demo"));
  if (!existingSettings.length) {
    await db.insert(settingsTable).values({ scope: "demo" });
  }

  await syncAllSuspenses("demo");
  const suspenses = await db
    .select()
    .from(suspensesTable)
    .where(eq(suspensesTable.scope, "demo"));

  return {
    leads: insertedLeads.length,
    policies: insertedPolicies.length,
    carriers: CARRIERS.length,
    documents: documentRows.length,
    suspenses: suspenses.length,
  };
}

/**
 * Whether demo mode (open access, seed/reset endpoints, UI banner) is enabled.
 * Secure by default: never on in production unless DEMO_MODE is explicitly
 * "true". Outside production it stays on unless explicitly disabled with
 * DEMO_MODE="false".
 */
export const isDemoModeEnabled = (): boolean => {
  if (process.env.DEMO_MODE === "true") return true;
  if (process.env.DEMO_MODE === "false") return false;
  return process.env.NODE_ENV !== "production";
};

/**
 * Seed the demo dataset on startup when demo mode is on and the database has no
 * leads or policies yet. Keeps a freshly published demo pre-loaded without
 * overwriting an environment that already has data.
 */
export async function seedIfEmpty(): Promise<DemoSeedCounts | null> {
  if (!isDemoModeEnabled()) return null;

  const [existingLead] = await db
    .select({ id: leadsTable.id })
    .from(leadsTable)
    .where(eq(leadsTable.scope, "demo"))
    .limit(1);
  const [existingPolicy] = await db
    .select({ id: policiesTable.id })
    .from(policiesTable)
    .where(eq(policiesTable.scope, "demo"))
    .limit(1);
  if (existingLead || existingPolicy) return null;

  return seedDemoData();
}
