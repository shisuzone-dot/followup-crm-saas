import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { syncLeadLtv } from "@/lib/ltv-helper";
import { buildCapiOrderUpdate, sendPurchaseEvent } from "@/lib/meta-capi-sender";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ id: string }> | { id: string };
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function getAdminSupabase(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function resolveOrderId(context: RouteContext): Promise<string> {
  const resolved = await context.params;
  return typeof resolved?.id === "string" ? resolved.id.trim() : "";
}

async function getAuthenticatedUserId(
  req: NextRequest,
  admin: SupabaseClient
): Promise<string | null> {
  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return null;
  return data.user.id;
}

export async function POST(req: NextRequest, context: RouteContext) {
  try {
    const orderId = await resolveOrderId(context);
    if (!orderId) {
      return NextResponse.json({ ok: false, error: "Order id is required." }, { status: 400 });
    }

    const admin = getAdminSupabase();
    if (!admin) {
      return NextResponse.json(
        { ok: false, error: "Server Supabase service key is not configured." },
        { status: 500 }
      );
    }

    const userId = await getAuthenticatedUserId(req, admin);
    if (!userId) {
      return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
    }

    const body: unknown = await req.json().catch(() => ({}));
    const payload = isRecord(body) ? body : {};

    const { data: existingOrder, error: orderError } = await admin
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

    const { data: membership } = await admin
      .from("business_members")
      .select("business_id")
      .eq("business_id", existingOrder.business_id)
      .eq("user_id", userId)
      .maybeSingle();

    if (!membership) {
      return NextResponse.json({ ok: false, error: "Forbidden." }, { status: 403 });
    }

    const confirmedAt =
      typeof existingOrder.confirmed_at === "string" && existingOrder.confirmed_at
        ? existingOrder.confirmed_at
        : new Date().toISOString();

    const orderAmount =
      existingOrder.amount ?? existingOrder.total_amount ?? 0;

    const { data: confirmedOrder, error: updateError } = await admin
      .from("orders")
      .update({
        order_status: "confirmed",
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
        admin
      );
      if (ltvResult.ok) {
        ltvSummary = ltvResult.summary;
      }
    }

    const { data: business } = await admin
      .from("businesses")
      .select("*")
      .eq("id", existingOrder.business_id)
      .maybeSingle();
    const bizRecord = isRecord(business) ? business : {};

    let leadRecord: Record<string, unknown> = {};
    if (existingOrder.lead_id) {
      const { data: lead } = await admin
        .from("leads")
        .select("*")
        .eq("id", existingOrder.lead_id)
        .maybeSingle();
      if (isRecord(lead)) leadRecord = lead;
    }

    const pixelId =
      (typeof bizRecord.meta_pixel_id === "string" && bizRecord.meta_pixel_id.trim()) ||
      (typeof bizRecord.pixel_id === "string" && bizRecord.pixel_id.trim()) ||
      process.env.META_PIXEL_ID?.trim() ||
      "";

    const accessToken =
      (typeof bizRecord.meta_capi_token === "string" && bizRecord.meta_capi_token.trim()) ||
      (typeof bizRecord.meta_access_token === "string" && bizRecord.meta_access_token.trim()) ||
      process.env.META_CAPI_ACCESS_TOKEN?.trim() ||
      "";

    const testEventCode =
      typeof payload.testEventCode === "string" && payload.testEventCode.trim()
        ? payload.testEventCode.trim()
        : process.env.META_TEST_EVENT_CODE?.trim() || undefined;

    const rawName =
      (typeof payload.customerName === "string" && payload.customerName.trim()) ||
      (typeof confirmedOrder.customer_name === "string" && confirmedOrder.customer_name.trim()) ||
      (typeof leadRecord.name === "string" && leadRecord.name.trim()) ||
      "";
    const nameParts = rawName ? rawName.split(/\s+/) : [];

    let capiResult = null;
    let finalOrder = confirmedOrder;

    if (pixelId && accessToken && !confirmedOrder.capi_sent) {
      const { data: claimedOrder } = await admin
        .from("orders")
        .update({ order_status: "confirmed" })
        .eq("id", confirmedOrder.id)
        .eq("capi_sent", false)
        .select("id")
        .maybeSingle();

      if (claimedOrder) {
        capiResult = await sendPurchaseEvent({
          pixelId,
          accessToken,
          order: {
            id: confirmedOrder.id,
            status: confirmedOrder.order_status,
            total_amount: orderAmount,
            currency: confirmedOrder.currency ?? "BDT",
            capi_sent: false,
            confirmed_at: confirmedOrder.confirmed_at,
          },
          customer: {
            phone:
              (typeof confirmedOrder.phone === "string" && confirmedOrder.phone) ||
              (typeof leadRecord.phone === "string" ? leadRecord.phone : null),
            email: typeof leadRecord.email === "string" ? leadRecord.email : null,
            firstName: nameParts[0] || null,
            lastName: nameParts.length > 1 ? nameParts.slice(1).join(" ") : null,
            country: "bd",
            externalId: existingOrder.lead_id ?? null,
          },
          actionSource: "other",
          testEventCode,
        });

        const orderUpdate = buildCapiOrderUpdate(capiResult);
        if (orderUpdate) {
          const { data: updatedAfterCapi } = await admin
            .from("orders")
            .update({
              ...orderUpdate,
              capi_event_id: capiResult.ok ? capiResult.eventId : confirmedOrder.capi_event_id,
            })
            .eq("id", confirmedOrder.id)
            .eq("business_id", confirmedOrder.business_id)
            .select("*")
            .single();
          if (updatedAfterCapi) finalOrder = updatedAfterCapi;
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
