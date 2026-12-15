import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { findOrCreateLead, normalizeBdPhone } from "@/lib/deduplicate";
import { toAmount } from "@/lib/ltv-helper";
import { supabase as defaultSupabase } from "@/lib/supabase";
import type { LeadStatus } from "@/lib/types";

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

    const rawPhone = typeof body.phone === "string" ? body.phone.trim() : "";
    const normalizedPhone = normalizeBdPhone(rawPhone);

    const customerName =
      typeof body.customerName === "string" && body.customerName.trim()
        ? body.customerName.trim()
        : typeof body.name === "string" && body.name.trim()
          ? body.name.trim()
          : normalizedPhone
            ? `Abandoned (${normalizedPhone})`
            : "";

    const email = typeof body.email === "string" ? body.email.trim() : null;
    const address = typeof body.address === "string" ? body.address.trim() : "";
    const rawNotes = typeof body.notes === "string" ? body.notes.trim() : "";
    const combinedNotes = [address ? `Address: ${address}` : "", rawNotes]
      .filter(Boolean)
      .join(" | ") || "Abandoned checkout draft";

    const source =
      typeof body.source === "string" && body.source.trim()
        ? body.source.trim()
        : "abandoned_checkout";

    const rawAmount = body.total_amount ?? body.amount ?? body.totalAmount ?? 0;
    const totalAmount = toAmount(
      typeof rawAmount === "number" || typeof rawAmount === "string" ? rawAmount : 0
    );

    const currency =
      typeof body.currency === "string" && body.currency.trim()
        ? body.currency.trim().toUpperCase()
        : "BDT";

    if (!businessId) {
      return NextResponse.json({ ok: false, error: "businessId is required." }, { status: 400 });
    }
    if (!rawPhone || !normalizedPhone) {
      return NextResponse.json(
        { ok: false, error: "Valid Bangladeshi phone number is required to save a partial order." },
        { status: 400 }
      );
    }

    const client = getServerSupabase(req);

    const leadResult = await findOrCreateLead(
      {
        businessId,
        name: customerName,
        phone: normalizedPhone,
        email,
        notes: combinedNotes,
        source,
        status: "New Lead" as LeadStatus,
      },
      client
    );

    if (!leadResult.ok) {
      return NextResponse.json(
        { ok: false, error: leadResult.error.message, code: leadResult.error.code },
        { status: 400 }
      );
    }

    // Check if there is already an open abandoned order for this lead so we don't spam duplicates
    const { data: existingDraft, error: lookupError } = await client
      .from("orders")
      .select("*")
      .eq("business_id", businessId)
      .eq("lead_id", leadResult.lead.id)
      .eq("status", "abandoned")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (lookupError) {
      return NextResponse.json({ ok: false, error: lookupError.message }, { status: 500 });
    }

    if (existingDraft) {
      const { data: updatedDraft, error: updateError } = await client
        .from("orders")
        .update({
          total_amount: totalAmount > 0 ? totalAmount : existingDraft.total_amount,
          currency,
        })
        .eq("id", existingDraft.id)
        .eq("business_id", businessId)
        .select("*")
        .single();

      if (updateError || !updatedDraft) {
        return NextResponse.json(
          { ok: false, error: updateError?.message ?? "Failed to update abandoned order." },
          { status: 500 }
        );
      }

      return NextResponse.json(
        {
          ok: true,
          order: updatedDraft,
          lead: leadResult.lead,
          leadCreated: leadResult.created,
          updatedExisting: true,
        },
        { status: 200 }
      );
    }

    const { data: order, error: insertError } = await client
      .from("orders")
      .insert({
        business_id: businessId,
        lead_id: leadResult.lead.id,
        status: "abandoned",
        total_amount: totalAmount,
        currency,
        confirmed_at: null,
        capi_sent: false,
      })
      .select("*")
      .single();

    if (insertError || !order) {
      return NextResponse.json(
        { ok: false, error: insertError?.message ?? "Failed to save partial order." },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        order,
        lead: leadResult.lead,
        leadCreated: leadResult.created,
        updatedExisting: false,
      },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Unexpected error saving partial order." },
      { status: 500 }
    );
  }
}
