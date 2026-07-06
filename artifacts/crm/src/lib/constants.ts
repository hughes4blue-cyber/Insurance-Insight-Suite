export const CHANNEL_LABELS: Record<string, string> = {
  broker: "Broker Sales Funnel",
  retail: "Retail AAA",
  last_mile_embedded: "Last Mile Logistics (Embedded)",
};

export const CLIENT_TYPE_LABELS: Record<string, string> = {
  transportation: "Transportation",
  traditional_commercial: "Traditional Commercial",
};

export const PIPELINE_STAGE_LABELS: Record<string, string> = {
  new_lead: "New Lead",
  contact_attempted: "Contact Attempted",
  qualified: "Qualified",
  data_gathered: "Data Gathered",
  quote: "Quote",
  proposal: "Proposal",
  negotiation: "Negotiation",
  bound: "Bound",
  lost: "Lost",
};

export const BUSINESS_TYPE_LABELS: Record<string, string> = {
  new: "New Business",
  renewal: "Renewal",
};

export const POLICY_STATUS_LABELS: Record<string, string> = {
  active: "Active",
  cancelled: "Cancelled",
  reinstated: "Reinstated",
  expired: "Expired",
  rewrite: "Rewrite",
  renewed: "Renewed",
  non_renewal: "Non-Renewal",
};

export const RENEWAL_STATUS_LABELS: Record<string, string> = {
  pending: "Pending",
  marketing: "Marketing",
  renewed: "Renewed",
  lost: "Lost",
};

export const PAYMENT_PLAN_LABELS: Record<string, string> = {
  paid_in_full: "Paid In Full",
  installments: "Installments",
};

export const SUSPENSE_MILESTONE_LABELS: Record<string, string> = {
  info_90: "Work on information",
  carrier_60: "Information to carrier",
  quote_30: "Where is my quote",
  manual: "Follow-up",
};

export const SUSPENSE_MILESTONE_DAYS: Record<string, number> = {
  info_90: 90,
  carrier_60: 60,
  quote_30: 30,
};

export const SUSPENSE_STATUS_LABELS: Record<string, string> = {
  open: "Open",
  complete: "Complete",
};

export const RECIPIENT_TYPE_LABELS: Record<string, string> = {
  insured: "Insured",
  carrier: "Carrier",
  other: "Other",
};

export const COVERAGE_LINE_LABELS: Record<string, string> = {
  workers_compensation: "Workers Compensation",
  general_liability: "General Liability",
  commercial_auto: "Commercial Auto",
  commercial_property: "Commercial Property",
  umbrella_excess: "Umbrella/Excess",
  professional_liability: "Professional Liability",
  cyber: "Cyber",
  bop: "BOP",
  inland_marine: "Inland Marine",
  occupational_accident: "Occupational Accident",
  non_trucking_liability: "Non-Trucking Liability",
  other: "Other",
};

export const DOCUMENT_TYPE_LABELS: Record<string, string> = {
  quote: "Quote",
  dec_page: "Dec Page",
  certificate_of_insurance: "Certificate of Insurance",
  policy: "Policy",
  endorsement: "Endorsement",
  application: "Application",
  loss_runs: "Loss Runs",
  other: "Other",
};

export const coverageLineLabel = (value?: string | null): string =>
  (value && COVERAGE_LINE_LABELS[value]) || value || "—";

export const documentTypeLabel = (value?: string | null): string =>
  (value && DOCUMENT_TYPE_LABELS[value]) || value || "—";
