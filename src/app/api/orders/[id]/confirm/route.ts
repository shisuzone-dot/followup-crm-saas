import { NextRequest, NextResponse } from "next/server";
import { findOrCreateLead, normalizeBdPhone } from "@/lib/deduplicate";
import { isCountableOrder, syncLeadLtv } from "@/lib/ltv-helper";
import { buildCapiOrderUpdate, sendPurchaseEvent, type CapiResult } from "@/lib/meta-capi-sender";
import { isRecord } from "@/lib/order-mapper";
import { UUID_RE, jsonError, requireUser } from "@/lib/server-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

type CapiOutcome =
  | { status: "sent"; eventId: string; testMode: boolean }
  | { status: "skipped"; reason: string }
  | { status: "failed"; error: string; code: string };

const STAGE_LABELS: Record<string, string> = {
  new_buyer: "New buyer",
  "1st_order": "1st order",
  "2nd_order": "2nd order",
  "3rd_order": "3rd order",
  vip_repeat: "VIP repeat",
};

export async function POST(req: NextRequest, context: RouteContext) {
  const { id: orderId } = await context.params;
  if (!UUID_RE.test(orderId)) return jsonError("Invalid order id.", 400);

  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;
  const { db } = auth;

  const body: unknown = await req.json().catch(() => null);
  const requestedBusinessId = isRecord(body) && typeof body.businessId === "string" ? body.businessId : null;
  const requestedTestCode = isRecord(body) && typeof body.testEventCode === "string" ? body.testEventCode.trim() : "";

  // Row-level security returns the order only if the user belongs to that order's business.
  const { data: order, error: orderError } = await db.from("orders").select("*").eq("id", orderId).maybeSingle();
  if (orderError) return jsonError(orderError.message, 500);
  if (!order) return jsonError("Order not found, or it belongs to a business you can't access.", 404);

  const businessId = order.business_id as string;
  if (requestedBusinessId && requestedBusinessId !== businessId) {
    return jsonError(
      "This order belongs to a different business than the one you have selected. Switch business and try again.",
      409,
      { code: "business_mismatch" }
    );
  }

  const currentStatus = String(order.order_status ?? "").toLowerCase();
  if (currentStatus === "cancelled") return jsonError("Cancelled orders can't be confirmed.", 409);
  const alreadyConfirmed = isCountableOrder({ order_status: currentStatus });

  // 1) Make sure the order is linked to a customer (lead) of the SAME business
  let leadId: string | null = typeof order.lead_id === "string" ? order.lead_id : null;
  if (!leadId) {
    const phone = normalizeBdPhone(String(order.phone ?? ""));
    if (!phone) {
      return jsonError(
        "This order has no valid Bangladeshi phone number, so it can't be linked to a customer. Fix the phone number first.",
        422,
        { code: "invalid_phone" }
      );
    }
    const leadResult = await findOrCreateLead(
      {
        businessId,
        name: String(order.customer_name || "Customer"),
        phone,
        email: typeof order.email === "string" ? order.email : null,
        source: "order",
      },
      db
    );
    if (!leadResult.ok) return jsonError(leadResult.error.message, 500);
    leadId = leadResult.lead.id;
  }

  // 2) Confirm. Database triggers update LTV, move the lead to Closed and write the activity log.
  const confirmedAt =
    typeof order.confirmed_at === "string" && order.confirmed_at ? order.confirmed_at : new Date().toISOString();
  const { data: confirmed, error: confirmError } = await db
    .from("orders")
    .update({
      order_status: alreadyConfirmed ? currentStatus : "confirmed",
      confirmed_at: confirmedAt,
      lead_id: leadId,
    })
    .eq("id", orderId)
    .eq("business_id", businessId)
    .select("*")
    .single();
  if (confirmError || !confirmed) return jsonError(confirmError?.message ?? "Could not confirm the order.", 500);

  // 3) LTV summary for the UI (idempotent with the trigger)
  const ltv = await syncLeadLtv({ businessId, leadId }, db);
  const { data: lead } = await db
    .from("leads")
    .select("*")
    .eq("id", leadId)
    .eq("business_id", businessId)
    .maybeSingle();

  // 4) Meta CAPI, only for a business that has it configured and switched on
  const { data: biz } = await db
    .from("businesses")
    .select("meta_pixel_id,meta_capi_token,capi_enabled,capi_test_event_code")
    .eq("id", businessId)
    .maybeSingle();

  const pixelId = typeof biz?.meta_pixel_id === "string" ? biz.meta_pixel_id.trim() : "";
  const accessToken = typeof biz?.meta_capi_token === "string" ? biz.meta_capi_token.trim() : "";

  let capi: CapiOutcome;
  if (confirmed.capi_sent) {
    capi = { status: "skipped", reason: "A Purchase event was already sent for this order." };
  } else if (!biz?.capi_enabled) {
    capi = { status: "skipped", reason: "Meta CAPI is turned off for this business." };
  } else if (!pixelId || !accessToken) {
    capi = { status: "skipped", reason: "Meta Pixel ID or access token is not set for this business." };
  } else {
    const testEventCode =
      requestedTestCode || (typeof biz.capi_test_event_code === "string" ? biz.capi_test_event_code.trim() : "");

    const result: CapiResult = await sendPurchaseEvent({
      pixelId,
      accessToken,
      order: {
        id: String(confirmed.id),
        status: String(confirmed.order_status ?? ""),
        total_amount: confirmed.total_amount,
        currency: String(confirmed.currency ?? "BDT"),
        capi_sent: Boolean(confirmed.capi_sent),
        confirmed_at: confirmed.confirmed_at,
      },
      customer: {
        phone: confirmed.phone,
        email: confirmed.email,
        firstName: String(confirmed.customer_name ?? "").trim().split(/\s+/)[0] || null,
        externalId: leadId,
        clientIpAddress: confirmed.client_ip,
        clientUserAgent: confirmed.client_user_agent,
        fbp: confirmed.meta_fbp,
        fbc: confirmed.meta_fbc,
      },
            testEventCode: testEventCode || undefined,
      eventId:
        typeof confirmed.capi_event_id === "string" && confirmed.capi_event_id.trim()
          ? confirmed.capi_event_id.trim()
          : undefined,
    });

    if (result.ok) {
      capi = { status: "sent", eventId: result.eventId, testMode: result.testMode };
      const update = buildCapiOrderUpdate(result); // null for test events, so they are never saved as sent
      if (update) {
        await db.from("orders").update(update).eq("id", orderId).eq("business_id", businessId);
      }
    } else {
      capi = { status: "failed", error: result.error.message, code: result.error.code };
    }
  }

  // 5) Human-readable summary for the dashboard banner
  const stage = ltv.ok ? ltv.summary.ltv_stage : typeof lead?.ltv_stage === "string" ? lead.ltv_stage : "";
  const ltvText = ltv.ok
    ? `LTV updated: ${STAGE_LABELS[stage] ?? stage}, ${ltv.summary.total_orders} order(s), BDT ${ltv.summary.total_ltv.toLocaleString("en-US")}.`
    : `LTV could not be refreshed: ${ltv.error}`;
  const capiText =
    capi.status === "sent"
      ? capi.testMode
        ? "CAPI test event sent (not marked as sent)."
        : "CAPI Purchase event sent."
      : capi.status === "skipped"
        ? `CAPI skipped: ${capi.reason}`
        : `CAPI failed: ${capi.error}`;

  return NextResponse.json({
    ok: true,
    message: `Order confirmed. Lead moved to Closed. ${ltvText} ${capiText}`,
    order: confirmed,
    lead: lead ?? null,
    ltv: ltv.ok ? ltv.summary : null,
    capi,
  });
}
