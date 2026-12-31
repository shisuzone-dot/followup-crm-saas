import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { findOrCreateLead } from "@/lib/deduplicate";
import { DEFAULT_CUSTOMER_NAME, isRecord, mapIncomingStatus, mapOrderPayload, pickString } from "@/lib/order-mapper";
import { UUID_RE, getAdminClient, jsonError } from "@/lib/server-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

/** Accepts the native WooCommerce signature (base64) and the custom x-fcrm-signature (hex or base64). */
function verifySignature(rawBody: string, secret: string, req: NextRequest): boolean {
  const hex = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  const base64 = crypto.createHmac("sha256", secret).update(rawBody).digest("base64");

  const wooSignature = req.headers.get("x-wc-webhook-signature")?.trim();
  if (wooSignature && safeEqual(wooSignature, base64)) return true;

  const customSignature = req.headers.get("x-fcrm-signature")?.replace(/^sha256=/i, "").trim();
  if (customSignature && (safeEqual(customSignature.toLowerCase(), hex) || safeEqual(customSignature, base64))) {
    return true;
  }
  return false;
}

export async function POST(req: NextRequest) {
  try {
    const admin = getAdminClient();
    if (!admin) return jsonError("Server config missing.", 500);

    const rawBody = await req.text();

    // WooCommerce sends a form-encoded ping ("webhook_id=12") when a webhook is saved.
    if (/^webhook_id=\d+/.test(rawBody.trim())) return NextResponse.json({ ok: true, ping: true });

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody || "{}");
    } catch {
      return jsonError("Invalid JSON payload.", 400);
    }
    if (!isRecord(parsed)) return jsonError("The payload must be a JSON object.", 400);
    const body = parsed;

    // Which business is this order for? It comes from the delivery URL, and the secret proves it.
    const businessId = (
      new URL(req.url).searchParams.get("business_id") ??
      pickString(body, ["business_id", "businessId"]) ??
      ""
    ).trim();
    if (!UUID_RE.test(businessId)) {
      return jsonError(
        "business_id is required. Add ?business_id=<your business id> to the webhook delivery URL.",
        400
      );
    }

    const { data: biz, error: bizError } = await admin
      .from("businesses")
      .select("id,webhook_secret")
      .eq("id", businessId)
      .maybeSingle();
    const secret = typeof biz?.webhook_secret === "string" ? biz.webhook_secret : "";
    // One generic answer for "no such business", "no secret" and "wrong signature"
    if (bizError || !secret || !verifySignature(rawBody, secret, req)) {
      return jsonError("Invalid webhook signature.", 401);
    }

    const mapped = mapOrderPayload(body, {
      ip: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null,
      userAgent: req.headers.get("user-agent"),
    });
    if (!mapped.externalOrderId) return jsonError("external_order_id (or the order id) is required.", 400);

    // Link to a customer of THIS business only
    const warnings: string[] = [];
    let leadId: string | null = null;
    if (mapped.normalizedPhone) {
      const lead = await findOrCreateLead(
        {
          businessId,
          name: mapped.customerName,
          phone: mapped.normalizedPhone,
          email: mapped.email,
          source: "woocommerce",
        },
        admin
      );
      if (lead.ok) leadId = lead.lead.id;
      else warnings.push(`Customer was not linked: ${lead.error.message}`);
    } else {
      warnings.push("No valid Bangladeshi phone number in the payload; the order was saved without a customer link.");
    }

    const incomingStatus = mapIncomingStatus(mapped.rawStatus);

    const { data: existing, error: lookupError } = await admin
      .from("orders")
      .select("id")
      .eq("business_id", businessId)
      .eq("external_order_id", mapped.externalOrderId)
      .maybeSingle();
    if (lookupError) return jsonError(lookupError.message, 500);

    if (!existing) {
      const { data: created, error: insertError } = await admin
        .from("orders")
        .insert({
          business_id: businessId,
          lead_id: leadId,
          external_order_id: mapped.externalOrderId,
          order_number: mapped.orderNumber,
          customer_name: mapped.customerName,
          phone: mapped.phone,
          email: mapped.email,
          address: mapped.address,
          items_summary: mapped.itemsSummary,
          total_amount: mapped.totalAmount,
          currency: mapped.currency,
          order_status: incomingStatus,
          capi_event_id: pickString(body, ["event_id"]) ?? `purchase_${mapped.externalOrderId}`,
          meta_fbp: mapped.fbp,
          meta_fbc: mapped.fbc,
          client_ip: mapped.clientIp,
          client_user_agent: mapped.userAgent,
        })
        .select("id")
        .single();

      if (insertError || !created) {
        // Another delivery of the same order won the race: that's fine, answer 200 so WooCommerce doesn't retry.
        if (insertError?.code === "23505") return NextResponse.json({ ok: true, created: false, duplicate: true });
        return jsonError(insertError?.message ?? "Could not save the order.", 500);
      }
      return NextResponse.json({ ok: true, created: true, orderId: created.id, leadId, warnings }, { status: 201 });
    }

    // Existing order: refresh details, but NEVER reset a confirmed order back to pending.
    const patch: Record<string, unknown> = {};
    if (mapped.customerName !== DEFAULT_CUSTOMER_NAME) patch.customer_name = mapped.customerName;
    if (mapped.phone) patch.phone = mapped.phone;
    if (mapped.email) patch.email = mapped.email;
    if (mapped.address) patch.address = mapped.address;
    if (mapped.itemsSummary) patch.items_summary = mapped.itemsSummary;
    if (mapped.orderNumber) patch.order_number = mapped.orderNumber;
    if (mapped.totalAmount > 0) patch.total_amount = mapped.totalAmount;
    if (leadId) patch.lead_id = leadId;
    if (incomingStatus === "cancelled") patch.order_status = "cancelled";

    if (Object.keys(patch).length > 0) {
      const { error: updateError } = await admin
        .from("orders")
        .update(patch)
        .eq("id", existing.id)
        .eq("business_id", businessId);
      if (updateError) return jsonError(updateError.message, 500);
    }
    return NextResponse.json({ ok: true, created: false, orderId: existing.id, leadId, warnings });
  } catch (err) {
    return jsonError(err instanceof Error ? err.message : "Webhook error", 500);
  }
}
