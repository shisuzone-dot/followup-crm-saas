import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { findOrCreateLead } from "@/lib/deduplicate";
import { isCountableOrder, syncLeadLtv, toAmount } from "@/lib/ltv-helper";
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

export async function GET(req: NextRequest) {
  try {
    const client = getServerSupabase(req);
    const { searchParams } = new URL(req.url);
    const businessId = searchParams.get("businessId")?.trim() || searchParams.get("business_id")?.trim();
    const status = searchParams.get("status")?.trim();

    if (!businessId) {
      return NextResponse.json({ ok: false, error: "businessId is required." }, { status: 400 });
    }

    let query = client
      .from("orders")
      .select("*")
      .eq("business_id", businessId)
      .order("created_at", { ascending: false });

    if (status) {
      query = query.eq("status", status);
    }

    const { data, error } = await query;
    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true, orders: data ?? [] });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to load orders." },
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

    const customerName =
      typeof body.customerName === "string"
        ? body.customerName.trim()
        : typeof body.name === "string"
          ? body.name.trim()
          : "";

    const phone = typeof body.phone === "string" ? body.phone.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim() : null;
    const notes = typeof body.notes === "string" ? body.notes.trim() : null;
    const source = typeof body.source === "string" && body.source.trim() ? body.source.trim() : "order";
    const status =
      typeof body.status === "string" && body.status.trim()
        ? body.status.trim().toLowerCase()
        : "pending";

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
    if (!customerName) {
      return NextResponse.json({ ok: false, error: "Customer name is required." }, { status: 400 });
    }
    if (!phone) {
      return NextResponse.json({ ok: false, error: "Customer phone is required." }, { status: 400 });
    }
    if (!(totalAmount > 0)) {
      return NextResponse.json({ ok: false, error: "Order total_amount must be greater than 0." }, { status: 400 });
    }

    const client = getServerSupabase(req);

    const leadResult = await findOrCreateLead(
      {
        businessId,
        name: customerName,
        phone,
        email,
        notes,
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

    const confirmedAt = isCountableOrder({ status }) ? new Date().toISOString() : null;

    const { data: order, error: insertError } = await client
      .from("orders")
      .insert({
        business_id: businessId,
        lead_id: leadResult.lead.id,
        status,
        total_amount: totalAmount,
        currency,
        confirmed_at: confirmedAt,
        capi_sent: false,
      })
      .select("*")
      .single();

    if (insertError || !order) {
      return NextResponse.json(
        { ok: false, error: insertError?.message ?? "Failed to create order." },
        { status: 500 }
      );
    }

    let ltvSummary = null;
    if (confirmedAt) {
      const ltvResult = await syncLeadLtv({ businessId, leadId: leadResult.lead.id }, client);
      if (ltvResult.ok) {
        ltvSummary = ltvResult.summary;
      }
    }

    return NextResponse.json(
      {
        ok: true,
        order,
        lead: leadResult.lead,
        leadCreated: leadResult.created,
        ltvSummary,
      },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Unexpected error creating order." },
      { status: 500 }
    );
  }
}
