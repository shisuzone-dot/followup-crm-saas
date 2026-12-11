export const LEAD_STATUSES = [
  "New Lead",
  "Contacted",
  "Interested",
  "Visit Booked",
  "Visited",
  "Negotiation",
  "Closed",
] as const;

export type LeadStatus = (typeof LEAD_STATUSES)[number];
export type Channel = "call" | "whatsapp";

export type Business = {
  id: string;
  owner_id: string;
  name: string;
  slug: string;
  primary_color: string | null;
};

export type TeamMember = {
  id: string;
  business_id: string | null;
  user_id: string | null;
  email: string;
  name: string;
  role: "admin" | "sales_executive" | null;
  status: "invited" | "active" | null;
};

export type Lead = {
  id: string;
  business_id: string | null;
  assigned_to: string | null;
  name: string;
  phone: string;
  email: string | null;
  source: string | null;
  status: LeadStatus | null;
  notes: string | null;
  last_contacted_at: string | null;
  created_at: string | null;
};

export type FollowUp = {
  id: string;
  business_id: string | null;
  lead_id: string | null;
  assigned_to: string | null;
  channel: Channel | null;
  scheduled_at: string;
  status: "pending" | "completed" | "missed" | null;
  call_duration_seconds: number | null;
  outcome_note: string | null;
  completed_at: string | null;
  created_at: string | null;
};
