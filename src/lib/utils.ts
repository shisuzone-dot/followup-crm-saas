import { LEAD_STATUSES, type FollowUp, type LeadStatus } from "./types";

/* -------------------------------------------------------------------------- */
/*  Numbers & phone helpers                                                   */
/* -------------------------------------------------------------------------- */

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";

/** Converts Bengali digits (০-৯) to English digits (0-9). */
export function toEnglishDigits(input: string): string {
  return input.replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));
}

/**
 * Canonical phone format used for duplicate detection.
 * Bangladeshi numbers (+8801XXXXXXXXX, 8801XXXXXXXXX, 01XXXXXXXXX, also typed in Bengali digits)
 * all become 01XXXXXXXXX. Other international numbers are stored as +<digits>.
 */
export function normalizePhone(input: string): string {
  const raw = toEnglishDigits(input).trim();
  let digits = raw.replace(/\D/g, "");
  if (!digits) return "";
  let international = raw.startsWith("+");
  if (digits.startsWith("00")) {
    digits = digits.slice(2);
    international = true;
  }
  if (digits.startsWith("8801") && digits.length === 13) return "0" + digits.slice(3);
  return international ? `+${digits}` : digits;
}

export function isValidPhone(phone: string): boolean {
  const len = phone.replace(/\D/g, "").length;
  return len >= 7 && len <= 15;
}

/** True for valid Bangladeshi mobile numbers (01[3-9]XXXXXXXX). */
export function isBangladeshiMobile(phone: string): boolean {
  return /^01[3-9]\d{8}$/.test(normalizePhone(phone));
}

/** "01712345678" -> "01712-345678". Other numbers are returned normalized. */
export function formatPhoneDisplay(phone: string): string {
  const p = normalizePhone(phone);
  if (/^01\d{9}$/.test(p)) return `${p.slice(0, 5)}-${p.slice(5)}`;
  return p || phone;
}

/** Digits-only international number for wa.me links. */
export function toWhatsAppNumber(phone: string): string {
  const digits = normalizePhone(phone).replace(/\D/g, "");
  return /^01\d{9}$/.test(digits) ? "880" + digits.slice(1) : digits;
}

export function formatNumber(value: number, locale = "en-US"): string {
  return new Intl.NumberFormat(locale).format(value);
}

/** 1250000 -> "৳12,50,000" (lakh/crore grouping used in Bangladesh). */
export function formatBDT(amount: number): string {
  return `৳${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(amount)}`;
}

export function slugify(input: string): string {
  const s = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return s || "business";
}

/* -------------------------------------------------------------------------- */
/*  Date & time helpers                                                       */
/* -------------------------------------------------------------------------- */

type DateInput = string | Date | null | undefined;

function parseDate(value: DateInput): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "12 Dec, 3:30 PM" */
export function formatDateTime(value: DateInput): string {
  const d = parseDate(value);
  if (!d) return "—";
  return d.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** "12 Dec 2026" */
export function formatDate(value: DateInput): string {
  const d = parseDate(value);
  if (!d) return "—";
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

/** "3:30 PM" */
export function formatTime(value: DateInput): string {
  const d = parseDate(value);
  if (!d) return "—";
  return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/** Seconds -> "05:07" or "1:05:07" */
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(sec).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Milliseconds -> "12m", "5h", "3d" (absolute value). */
export function humanizeMs(ms: number): string {
  const minutes = Math.floor(Math.abs(ms) / 60000);
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

/** "in 2h", "3h ago", "just now" */
export function formatRelativeTime(value: DateInput, now: number = Date.now()): string {
  const d = parseDate(value);
  if (!d) return "—";
  const diff = d.getTime() - now;
  if (Math.abs(diff) < 60000) return "just now";
  return diff > 0 ? `in ${humanizeMs(diff)}` : `${humanizeMs(diff)} ago`;
}

/** Value for <input type="datetime-local"> in the user's local timezone. */
export function toLocalInputValue(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function addHours(date: Date, hours: number): Date {
  const d = new Date(date);
  d.setHours(d.getHours() + hours);
  return d;
}

export function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

/** True if the given date falls on the same local calendar day as `now`. */
export function isToday(value: DateInput, now: Date = new Date()): boolean {
  const d = parseDate(value);
  if (!d) return false;
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

/* -------------------------------------------------------------------------- */
/*  Status helpers                                                            */
/* -------------------------------------------------------------------------- */

const STATUS_CLASSES: Record<LeadStatus, string> = {
  "New Lead": "bg-slate-100 text-slate-700",
  Contacted: "bg-blue-100 text-blue-700",
  Interested: "bg-indigo-100 text-indigo-700",
  "Visit Booked": "bg-purple-100 text-purple-700",
  Visited: "bg-amber-100 text-amber-800",
  Negotiation: "bg-orange-100 text-orange-800",
  Closed: "bg-green-100 text-green-700",
};

export function isLeadStatus(value: unknown): value is LeadStatus {
  return typeof value === "string" && (LEAD_STATUSES as readonly string[]).includes(value);
}

export function isClosedStatus(status: LeadStatus | null | undefined): boolean {
  return status === "Closed";
}

export function getStatusClasses(status: LeadStatus | null | undefined): string {
  return STATUS_CLASSES[status ?? "New Lead"];
}

export function getStatusIndex(status: LeadStatus | null | undefined): number {
  return LEAD_STATUSES.indexOf(status ?? "New Lead");
}

/** Next pipeline stage, or null if the lead is already at the last stage. */
export function getNextStatus(status: LeadStatus | null | undefined): LeadStatus | null {
  const next = LEAD_STATUSES[getStatusIndex(status) + 1];
  return next ?? null;
}

/* -------------------------------------------------------------------------- */
/*  Follow-up helpers                                                         */
/* -------------------------------------------------------------------------- */

type FollowUpLike = Pick<FollowUp, "status" | "scheduled_at">;

export type LeadFollowUpState = "closed" | "unscheduled" | "overdue" | "upcoming";

/** A follow-up is overdue when it is still pending and its scheduled time has passed. */
export function isFollowUpOverdue(followUp: FollowUpLike, now: number = Date.now()): boolean {
  if (followUp.status !== "pending") return false;
  const t = new Date(followUp.scheduled_at).getTime();
  return !Number.isNaN(t) && t < now;
}

/** Milliseconds past the scheduled time (0 if not overdue). */
export function getOverdueMs(followUp: FollowUpLike, now: number = Date.now()): number {
  return isFollowUpOverdue(followUp, now) ? now - new Date(followUp.scheduled_at).getTime() : 0;
}

/** "Overdue by 3h" or "" when the follow-up is not overdue. */
export function formatOverdueBy(followUp: FollowUpLike, now: number = Date.now()): string {
  const ms = getOverdueMs(followUp, now);
  return ms > 0 ? `Overdue by ${humanizeMs(ms)}` : "";
}

/** Pending follow-up that is still in the future but falls on today's date. */
export function isFollowUpDueToday(followUp: FollowUpLike, now: number = Date.now()): boolean {
  if (followUp.status !== "pending") return false;
  const t = new Date(followUp.scheduled_at).getTime();
  return !Number.isNaN(t) && t >= now && isToday(followUp.scheduled_at, new Date(now));
}

/** Earliest pending follow-up for a lead, or null. */
export function pickNextFollowUp<T extends Pick<FollowUp, "lead_id" | "status" | "scheduled_at">>(
  followUps: T[],
  leadId: string
): T | null {
  let best: T | null = null;
  for (const f of followUps) {
    if (f.lead_id !== leadId || f.status !== "pending") continue;
    if (!best || new Date(f.scheduled_at).getTime() < new Date(best.scheduled_at).getTime()) best = f;
  }
  return best;
}

/** Summarizes where a lead stands, given its next pending follow-up (if any). */
export function getLeadFollowUpState(
  status: LeadStatus | null | undefined,
  next: FollowUpLike | null,
  now: number = Date.now()
): LeadFollowUpState {
  if (isClosedStatus(status)) return "closed";
  if (!next || next.status !== "pending") return "unscheduled";
  return isFollowUpOverdue(next, now) ? "overdue" : "upcoming";
}
