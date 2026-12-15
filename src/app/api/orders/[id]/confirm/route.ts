import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { syncLeadLtv } from "@/lib/ltv-helper";
import { buildCapiOrderUpdate, sendPurchaseEvent } from "@/lib/meta-capi-sender";
import { supabase as defaultSupabase } from "@/lib/supabase";

type RouteContext = {
  params: Promise<{ id: string }> | { id: string };
};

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

async function resolveOrderId(context: RouteContext): Promise<string> {
  const resolved = await context.params;
  return typeof resolved?.id === "string" ? resolved.id.trim() : "";
}

export async function POST(req: NextRequest, context: RouteContext) {
  try {
    const orderId = await resolveOrderId(context);
    if (!orderId) {
      return NextResponse.json({ ok: false, error: "Order id is required." }, { status: 400 });
    }

    const body: unknown = await req.json().catch(() => ({}));
    const payload = isRecord(body) ? body : {};

    const client = getServerSupabase(req);

    const { data: existingOrder, error: orderError } = await client
      .from("orders")
      .select("*")
      .eq("id", orderId)
      .maybeSingle();

    if (orderError) {
      return NextResponse.json({ ok: false, error: orderError.message }, { status: 500 });
    }
    if (!existingOrder) {
      return NextResponse.json({ ok: false, error: "Order not found." }, { status: 404 });
    }

    const confirmedAt =
      typeof existingOrder.confirmed_at === "string" && existingOrder.confirmed_at
        ? existingOrder.confirmed_at
        : new Date().toISOString();

    const { data: confirmedOrder, error: updateError } = await client
      .from("orders")
      .update({
        status: "confirmed",
        confirmed_at: confirmedAt,
      })
      .eq("id", existingOrder.id)
      .eq("business_id", existingOrder.business_id)
      .select("*")
      .single();

    if (updateError || !confirmedOrder) {
      return NextResponse.json(
        { ok: false, error: updateError?.message ?? "Failed to confirm order." },
        { status: 500 }
      );
    }

    let ltvSummary = null;
    if (existingOrder.lead_id) {
      const ltvResult = await syncLeadLtv(
        { businessId: existingOrder.business_id, leadId: existingOrder.lead_id },
        client
      );
      if (ltvResult.ok) {
        ltvSummary = ltvResult.summary;
      }
    }

    // Fetch business & lead details to send Purchase CAPI event safely on server
    const { data: business } = await client
      .from("businesses")
      .select("*")
      .eq("id", existingOrder.business_id)
      .maybeSingle();

    const bizRecord = isRecord(business) ? business : {};

    let leadRecord: Record<string, unknown> = {};
    if (existingOrder.lead_id) {
      const { data: lead } = await client
        .from("leads")
        .select("*")
        .eq("id", existingOrder.lead_id)
        .maybeSingle();
      if (isRecord(lead)) {
        leadRecord = lead;
      }
    }

    const pixelId =
      (typeof payload.pixelId === "string" && payload.pixelId.trim()) ||
      (typeof bizRecord.meta_pixel_id === "string" && bizRecord.meta_pixel_id.trim()) ||
      (typeof bizRecord.pixel_id === "string" && bizRecord.pixel_id.trim()) ||
      process.env.META_PIXEL_ID?.trim() ||
      "";

    const accessToken =
      (typeof payload.accessToken === "string" && payload.accessToken.trim()) ||
      (typeof bizRecord.meta_capi_token === "string" && bizRecord.meta_capi_token.trim()) ||
      (typeof bizRecord.meta_access_token === "string" && bizRecord.meta_access_token.trim()) ||
      process.env.META_CAPI_ACCESS_TOKEN?.trim() ||
      "";

    const testEventCode =
      typeof payload.testEventCode === "string" && payload.testEventCode.trim()
        ? payload.testEventCode.trim()
        : process.env.META_TEST_EVENT_CODE?.trim() || undefined;

    const customerPhone =
      (typeof payload.phone === "string" && payload.phone.trim()) ||
      (typeof leadRecord.phone === "string" ? leadRecord.phone : null);

    const customerEmail =
      (typeof payload.email === "string" && payload.email.trim()) ||
      (typeof leadRecord.email === "string" ? leadRecord.email : null);

    const rawName =
      (typeof payload.customerName === "string" && payload.customerName.trim()) ||
      (typeof leadRecord.name === "string" ? leadRecord.name.trim() : "");
    const nameParts = rawName ? rawName.split(/\s+/) : [];
    const firstName = nameParts[0] || null;
    const lastName = nameParts.length > 1 ? nameParts.slice(1).join(" ") : null;

    let capiResult = null;
    let finalOrder = confirmedOrder;

    if (pixelId && accessToken) {
      capiResult = await sendPurchaseEvent({
        pixelId,
        accessToken,
        order: {
          id: confirmedOrder.id,
          status: confirmedOrder.status,
          total_amount: confirmedOrder.total_amount,
          currency: confirmedOrder.currency ?? "BDT",
          capi_sent: Boolean(confirmedOrder.capi_sent),
          confirmed_at: confirmedOrder.confirmed_at,
        },
        customer: {
          phone: customerPhone,
          email: customerEmail,
          firstName,
          lastName,
          country: "bd",
          externalId: existingOrder.lead_id ?? null,
        },
        actionSource: "other",
        testEventCode,
      });

      const orderUpdate = buildCapiOrderUpdate(capiResult);
      if (orderUpdate) {
        const { data: updatedAfterCapi } = await client
          .from("orders")
          .update(orderUpdate)
          .eq("id", confirmedOrder.id)
          .eq("business_id", confirmedOrder.business_id)
          .select("*")
          .single();

        if (updatedAfterCapi) {
          finalOrder = updatedAfterCapi;
        }
      }
    }

    return NextResponse.json({
      ok: true,
      order: finalOrder,
      ltvSummary,
      capi: capiResult,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to confirm order." },
      { status: 500 }
    );
  }
}
