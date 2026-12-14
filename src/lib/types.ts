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

/** A pipeline stage is the same thing as a lead status (one Kanban column per status). */
export type PipelineStage = LeadStatus;
export const PIPELINE_STAGES: readonly PipelineStage[] = LEAD_STATUSES;

export type PipelineColumn = {
  stage: PipelineStage;
  leads: Lead[];
};

export type Channel = "call" | "whatsapp";
export type FollowUpStatus = "pending" | "completed" | "missed";
export type TeamRole = "admin" | "sales_executive";
export type TeamMemberStatus = "invited" | "active";

/** Known values are listed for autocomplete; other strings stored in the DB are still accepted. */
export type MeetingType = "office_visit" | "google_meet" | (string & {});
export type BookingStatus = "confirmed" | "completed" | "cancelled" | "no_show" | (string & {});

export type Business = {
  id: string;
  owner_id: string;
  name: string;
  slug: string;
  primary_color: string | null;
  discord_webhook_url: string | null;
  owner_whatsapp?: string | null;
  subscription_status?: "trial" | "active" | "expired" | "paused" | string;
  trial_ends_at?: string | null;
  plan_name?: string | null;
  created_at: string | null;
};

export type TeamMember = {
  id: string;
  business_id: string | null;
  user_id: string | null;
  email: string;
  name: string;
  role: TeamRole | null;
  status: TeamMemberStatus | null;
  created_at: string | null;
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
  status: FollowUpStatus | null;
  call_duration_seconds: number | null;
  outcome_note: string | null;
  completed_at: string | null;
  created_at: string | null;
};

export type Booking = {
  id: string;
  business_id: string | null;
  lead_id: string | null;
  customer_name: string;
  customer_phone: string;
  customer_email: string | null;
  meeting_type: MeetingType | null;
  team_size: number | null;
  booking_time: string;
  status: BookingStatus | null;
  created_at: string | null;
};

export type AIKnowledgeItem = {
  id: string;
  business_id: string | null;
  question: string;
  answer: string;
  category: string | null;
  created_at: string | null;
};
