import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  getPhoneVariants,
  LEAD_PHONE_COLUMN,
  normalizeBdPhone,
} from "@/lib/deduplicate";
import { summarizeCourierHistory } from "@/lib/courier-checker";
import { supabase as defaultSupabase } from "@/lib/supabase";

function getServerSupabase(req: NextRequest): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const authHeader = req.headers.get("authorization");

  if (url && key && authHeader) {
    return createClient(url, key, {
      global: { headers: { Authorization: authHeader } },
    });
  }
  return defaultSupabase;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function toOptionalCount(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.max(0, Math.floor(value));
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return Math.max(0, Math.floor(parsed));
    }
  }
  return null;
}

async function handleLookup(params: {
  req: NextRequest;
  businessId: string;
  rawPhone: string;
  overrideTotal?: number | null;
  overrideDelivered?: number | null;
  overrideCancelled?: number | null;
}) {
  const {
    req,
    businessId,
    rawPhone,
    overrideTotal = null,
    overrideDelivered = null,
    overrideCancelled = null,
  } = params;

  if (!businessId) {
    return NextResponse.json({ ok: false, error: "businessId is required." }, { status: 400 });
  }

  const normalizedPhone = normalizeBdPhone(rawPhone);
  if (!normalizedPhone) {
    return NextResponse.json(
      { ok: false, error: "Enter a valid Bangladeshi mobile number (01XXXXXXXXX)." },
      { status: 400 }
    );
  }

  const client = getServerSupabase(req);
  const variants = getPhoneVariants(normalizedPhone);

  let matchedLead: Record<string, unknown> | null = null;

  const { data: leadRows, error: leadError } = await client
    .from("leads")
    .select("*")
    .eq("business_id", businessId)
    .in(LEAD_PHONE_COLUMN, variants)
    .order("created_at", { ascending: true })
    .limit(1);

  if (leadError) {
    return NextResponse.json({ ok: false, error: leadError.message }, { status: 500 });
  }

  if (leadRows && leadRows.length > 0 && isRecord(leadRows[0])) {
    matchedLead = leadRows[0];
  } else if (LEAD_PHONE_COLUMN !== "phone") {
    const { data: fallbackRows, error: fallbackError } = await client
      .from("leads")
      .select("*")
      .eq("business_id", businessId)
      .in("phone", variants)
      .order("created_at", { ascending: true })
      .limit(1);

    if (fallbackError) {
      return NextResponse.json({ ok: false, error: fallbackError.message }, { status: 500 });
    }
    if (fallbackRows && fallbackRows.length > 0 && isRecord(fallbackRows[0])) {
      matchedLead = fallbackRows[0];
    }
  }

  const courierTotal =
    overrideTotal ?? toOptionalCount(matchedLead?.courier_total) ?? 0;
  const courierDelivered =
    overrideDelivered ?? toOptionalCount(matchedLead?.courier_delivered) ?? 0;
  const courierCancelled =
    overrideCancelled ?? toOptionalCount(matchedLead?.courier_cancelled) ?? 0;

  const summary = summarizeCourierHistory({
    courier_total: courierTotal,
    courier_delivered: courierDelivered,
    courier_cancelled: courierCancelled,
  });

  return NextResponse.json({
    ok: true,
    phone: normalizedPhone,
    leadId: typeof matchedLead?.id === "string" ? matchedLead.id : null,
    summary,
  });
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const businessId =
      searchParams.get("businessId")?.trim() || searchParams.get("business_id")?.trim() || "";
    const rawPhone =
      searchParams.get("phone")?.trim() || searchParams.get("mobile")?.trim() || "";

    return await handleLookup({
      req,
      businessId,
      rawPhone,
      overrideTotal: toOptionalCount(searchParams.get("courier_total")),
      overrideDelivered: toOptionalCount(searchParams.get("courier_delivered")),
      overrideCancelled: toOptionalCount(searchParams.get("courier_cancelled")),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to fetch courier history." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body: unknown = await req.json().catch(() => null);
    if (!isRecord(body)) {
      return NextResponse.json({ ok: false, error: "Invalid JSON request body." }, { status: 400 });
    }

    const businessId =
      typeof body.businessId === "string"
        ? body.businessId.trim()
        : typeof body.business_id === "string"
          ? body.business_id.trim()
          : "";

    const rawPhone =
      typeof body.phone === "string"
        ? body.phone.trim()
        : typeof body.mobile === "string"
          ? body.mobile.trim()
          : "";

    return await handleLookup({
      req,
      businessId,
      rawPhone,
      overrideTotal: toOptionalCount(body.courier_total ?? body.courierTotal),
      overrideDelivered: toOptionalCount(body.courier_delivered ?? body.courierDelivered),
      overrideCancelled: toOptionalCount(body.courier_cancelled ?? body.courierCancelled),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to fetch courier history." },
      { status: 500 }
    );
  }
}
