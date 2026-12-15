import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import type { Lead, LeadStatus } from "./types";
import { toEnglishDigits } from "./utils";

/**
 * Column that stores the normalized phone number. Leads are stored as 01XXXXXXXXX in `phone`
 * (which already has a unique index on business_id + phone). Change this to "normalized_phone"
 * if you add a separate column.
 */
export const LEAD_PHONE_COLUMN = "phone";

/* -------------------------------------------------------------------------- */
/*  Phone normalization                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Normalizes a Bangladeshi mobile number to 01XXXXXXXXX.
 * Accepts +8801712345678, 8801712345678, 008801712345678, 01712345678, 1712345678,
 * spaces/dashes, and Bengali digits. Returns null if it is not a valid BD mobile number.
 */
export function normalizeBdPhone(input: string | null | undefined): string | null {
  if (!input) return null;
  let digits = toEnglishDigits(input).replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("880")) digits = digits.slice(3);
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  if (!/^1[3-9]\d{8}$/.test(digits)) return null;
  return `0${digits}`;
}

/** 01712345678 -> 8801712345678 (digits only, the format Meta expects). */
export function toInternationalBdPhone(normalized: string): string {
  return `880${normalized.slice(1)}`;
}

/** Every format an older record might have been saved in. */
export function getPhoneVariants(normalized: string): string[] {
  const international = toInternationalBdPhone(normalized);
  return [normalized, international, `+${international}`];
}

/* -------------------------------------------------------------------------- */
/*  Types                                                                     */
/* -------------------------------------------------------------------------- */

export type DedupeErrorCode =
  | "invalid_phone"
  | "missing_business"
  | "missing_name"
  | "query_failed"
  | "insert_failed";

export type DedupeError = { code: DedupeErrorCode; message: string };

export type FindLeadResult =
  | { ok: true; lead: Lead | null; normalizedPhone: string }
  | { ok: false; error: DedupeError };

export type FindOrCreateLeadInput = {
  businessId: string;
  name: string;
  phone: string;
  email?: string | null;
  source?: string | null;
  status?: LeadStatus;
  notes?: string | null;
  assignedTo?: string | null;
};

export type FindOrCreateLeadResult =
  | { ok: true; lead: Lead; created: boolean; normalizedPhone: string }
  | { ok: false; error: DedupeError };

function fail(code: DedupeErrorCode, message: string): { ok: false; error: DedupeError } {
  return { ok: false, error: { code, message } };
}

function messageOf(err: unknown): string {
  if (err && typeof err === "object" && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  return "Unexpected error.";
}

/* -------------------------------------------------------------------------- */
/*  Lookup                                                                    */
/* -------------------------------------------------------------------------- */

/** Finds an existing lead by (business_id, normalized phone). The oldest match wins. */
export async function findLeadByPhone(
  params: { businessId: string; phone: string },
  client: SupabaseClient = supabase
): Promise<FindLeadResult> {
  if (!params.businessId) return fail("missing_business", "businessId is required.");

  const normalized = normalizeBdPhone(params.phone);
  if (!normalized) {
    return fail("invalid_phone", "Enter a valid Bangladeshi mobile number (01XXXXXXXXX).");
  }

  try {
    const { data, error } = await client
      .from("leads")
      .select("*")
      .eq("business_id", params.businessId)
      .in(LEAD_PHONE_COLUMN, getPhoneVariants(normalized))
      .order("created_at", { ascending: true })
      .limit(1);

    if (error) return fail("query_failed", error.message);
    return { ok: true, lead: (data?.[0] ?? null) as Lead | null, normalizedPhone: normalized };
  } catch (err) {
    return fail("query_failed", messageOf(err));
  }
}

/* -------------------------------------------------------------------------- */
/*  Find or create                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Returns the existing lead for this phone number, or inserts a new one.
 * An existing lead is never modified. Safe against races: if the unique index rejects the
 * insert (23505), the lead that won the race is fetched and returned instead.
 */
export async function findOrCreateLead(
  input: FindOrCreateLeadInput,
  client: SupabaseClient = supabase
): Promise<FindOrCreateLeadResult> {
  const name = input.name.trim();
  if (!input.businessId) return fail("missing_business", "businessId is required.");
  if (!name) return fail("missing_name", "Lead name is required.");

  const found = await findLeadByPhone({ businessId: input.businessId, phone: input.phone }, client);
  if (!found.ok) return found;
  if (found.lead) {
    return { ok: true, lead: found.lead, created: false, normalizedPhone: found.normalizedPhone };
  }

  const normalized = found.normalizedPhone;

  try {
    const { data, error } = await client
      .from("leads")
      .insert({
        business_id: input.businessId,
        assigned_to: input.assignedTo ?? null,
        name,
        phone: normalized,
        [LEAD_PHONE_COLUMN]: normalized,
        email: input.email?.trim() || null,
        notes: input.notes?.trim() || null,
        status: input.status ?? "New Lead",
        source: input.source ?? "manual",
      })
      .select("*")
      .single();

    if (error || !data) {
      if (error?.code === "23505") {
        const again = await findLeadByPhone({ businessId: input.businessId, phone: normalized }, client);
        if (again.ok && again.lead) {
          return { ok: true, lead: again.lead, created: false, normalizedPhone: normalized };
        }
      }
      return fail("insert_failed", error?.message ?? "Could not create the lead.");
    }

    return { ok: true, lead: data as Lead, created: true, normalizedPhone: normalized };
  } catch (err) {
    return fail("insert_failed", messageOf(err));
  }
}
