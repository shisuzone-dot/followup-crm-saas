import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { findOrCreateLead, normalizeBdPhone } from "@/lib/deduplicate";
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

function extractString(record: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const val = record[key];
    if (typeof val === "string" && val.trim()) {
      return val.trim();
    }
  }
  return "";
}

export async function POST(req: NextRequest) {
  try {
    const configuredSecret = process.env.WEBHOOK_ORDER_SECRET?.trim();
    const incomingSecret =
      req.headers.get("x-webhook-secret")?.trim() ||
      req.headers.get("x-crm-secret")?.trim() ||
      "";

    if (configuredSecret && incomingSecret !== configuredSecret) {
      return NextResponse.json({ ok: false, error: "Unauthorized webhook secret." }, { status: 401 });
    }

    const body: unknown = await req.json().catch(() => null);
    if (!isRecord(body)) {
      return NextResponse.json({ ok: false, error: "Invalid JSON webhook payload." }, { status: 400 });
    }

    const billing = isRecord(body.billing) ? body.billing : {};
    const customerObj = isRecord(body.customer) ? body.customer : {};

    const businessId =
      extractString(body, ["businessId", "business_id", "storeId", "store_id"]) ||
      extractString(customerObj, ["businessId", "business_id"]);

    const firstName = extractString(billing, ["first_name", "firstName"]) || extractString(customerObj, ["first_name", "firstName"]);
    const lastName = extractString(billing, ["last_name", "lastName"]) || extractString(customerObj, ["last_name", "lastName"]);
    const fullNameFromParts = [firstName, lastName].filter(Boolean).join(" ").trim();

    const rawPhone =
      extractString(body, ["phone", "customerPhone", "customer_phone", "mobile"]) ||
      extractString(billing, ["phone"]) ||
      extractString(customerObj, ["phone", "mobile"]);

    const normalizedPhone = normalizeBdPhone(rawPhone);

    const customerName =
      extractString(body, ["customerName", "customer_name", "name"]) ||
      fullNameFromParts ||
      (normalizedPhone ? `Customer (${normalizedPhone})` : "");

    const email =
      extractString(body, ["email", "customerEmail", "customer_email"]) ||
      extractString(billing, ["email"]) ||
      extractString(customerObj, ["email"]) ||
      null;

    const address =
      extractString(body, ["address", "shipping_address", "shippingAddress", "address_1"]) ||
      extractString(billing, ["address_1", "address"]) ||
      "";

    const externalOrderId =
      extractString(body, ["externalOrderId", "external_order_id", "order_id", "id", "number"]) || "";

    const rawNotes = extractString(body, ["notes", "customer_note", "note"]);
    const notesParts = [
      externalOrderId ? `Ref: ${externalOrderId}` : "",
      address ? `Address: ${address}` : "",
      rawNotes,
    ].filter(Boolean);

    const source =
      extractString(body, ["source", "platform", "channel"]) || "website_webhook";

    const rawStatus =
      extractString(body, ["status", "order_status"]) || "pending";
    const status = rawStatus.toLowerCase();

    const rawAmount =
      body.total_amount ??
      body.totalAmount ??
      body.amount ??
      body.total ??
      0;
    const totalAmount = toAmount(
      typeof rawAmount === "number" || typeof rawAmount === "string" ? rawAmount : 0
    );

    const currency =
      (extractString(body, ["currency"]) || "BDT").toUpperCase();

    if (!businessId) {
      return NextResponse.json({ ok: false, error: "businessId is required." }, { status: 400 });
    }
    if (!rawPhone || !normalizedPhone) {
      return NextResponse.json(
        { ok: false, error: "Valid Bangladeshi phone number is required." },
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
        notes: notesParts.length > 0 ? notesParts.join(" | ") : null,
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
        { ok: false, error: insertError?.message ?? "Failed to sync order from webhook." },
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
      { ok: false, error: err instanceof Error ? err.message : "Webhook processing failed." },
      { status: 500 }
    );
  }
}
