import crypto from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { findOrCreateLead, normalizeBdPhone } from "@/lib/deduplicate";
import { toAmount } from "@/lib/ltv-helper";
import { isRecord, pickString } from "@/lib/order-mapper";
import { UUID_RE, getAdminClient, jsonError, requireBusinessAccess, requireUser } from "@/lib/server-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function hasValidSignature(rawBody: string, secret: string, req: NextRequest): boolean {
  const hex = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  const base64 = crypto.createHmac("sha256", secret).update(rawBody).digest("base64");
  const header = req.headers.get("x-fcrm-signature")?.replace(/^sha256=/i, "").trim();
  return Boolean(header && (safeEqual(header.toLowerCase(), hex) || safeEqual(header, base64)));
}

type Access =
  | { ok: true; db: SupabaseClient; businessId: string }
  | { ok: false; response: NextResponse };

async function resolveAccess(req: NextRequest, body: Record<string, unknown>, rawBody: string): Promise<Access> {
  const requestedBusinessId = (
    new URL(req.url).searchParams.get("business_id") ??
    pickString(body, ["businessId", "business_id"]) ??
    ""
  ).trim();

  // Dashboard call: the signed-in user's token, so row-level security applies.
  if (req.headers.get("authorization")) {
    const auth = await requireUser(req);
    if (!auth.ok) return auth;
    const access = await requireBusinessAccess(auth.db, requestedBusinessId);
    if (!access.ok) return access;
    return { ok: true, db: auth.db, businessId: access.business.id };
  }

  // Storefront call: must be signed with this business's webhook secret.
  const admin = getAdminClient();
  if (!admin) return { ok: false, response: jsonError("Server config missing.", 500) };
  if (!UUID_RE.test(requestedBusinessId)) {
    return { ok: false, response: jsonError("businessId is required.", 400) };
  }
  const { data: biz } = await admin
    .from("businesses")
    .select("id,webhook_secret")
    .eq("id", requestedBusinessId)
    .maybeSingle();
  const secret = typeof biz?.webhook_secret === "string" ? biz.webhook_secret : "";
  if (!secret || !hasValidSignature(rawBody, secret, req)) {
    return { ok: false, response: jsonError("Unauthorized: invalid or missing signature.", 401) };
  }
  return { ok: true, db: admin, businessId: requestedBusinessId };
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody || "{}");
    } catch {
      return jsonError("Invalid JSON request body.", 400);
    }
    if (!isRecord(parsed)) return jsonError("Invalid JSON request body.", 400);
    const body = parsed;

    const access = await resolveAccess(req, body, rawBody);
    if (!access.ok) return access.response;
    const { db, businessId } = access;

    const phone = normalizeBdPhone(pickString(body, ["phone", "mobile"]) ?? "");
    if (!phone) {
      return jsonError("A valid Bangladeshi phone number is required to save a partial order.", 422);
    }

    const customerName = pickString(body, ["customerName", "customer_name", "name"]) ?? `Abandoned (${phone})`;
    const email = pickString(body, ["email"]);
    const address = pickString(body, ["address"]);
    const itemsSummary = pickString(body, ["itemsSummary", "items_summary", "product_name", "product"]);
    const notes =
      [address ? `Address: ${address}` : "", pickString(body, ["notes"]) ?? ""].filter(Boolean).join(" | ") ||
      "Abandoned checkout draft";
    const source = pickString(body, ["source"]) ?? "abandoned_checkout";

    const rawAmount = body.total_amount ?? body.amount ?? body.totalAmount;
    const totalAmount = typeof rawAmount === "number" || typeof rawAmount === "string" ? toAmount(rawAmount) : 0;
    const rawCurrency = pickString(body, ["currency"])?.toUpperCase() ?? "";
    const currency = /^[A-Z]{3}$/.test(rawCurrency) ? rawCurrency : "BDT";

    const leadResult = await findOrCreateLead(
      { businessId, name: customerName, phone, email, notes, source, status: "New Lead" },
      db
    );
    if (!leadResult.ok) {
      return jsonError(leadResult.error.message, 400, { code: leadResult.error.code });
    }

    // Reuse the open abandoned draft of this customer instead of creating duplicates
    const { data: existingDraft, error: lookupError } = await db
      .from("orders")
      .select("*")
      .eq("business_id", businessId)
      .eq("lead_id", leadResult.lead.id)
      .eq("order_status", "abandoned")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (lookupError) return jsonError(lookupError.message, 500);

    if (existingDraft) {
      const patch: Record<string, unknown> = { currency, phone };
      if (totalAmount > 0) patch.total_amount = totalAmount;
      if (pickString(body, ["customerName", "customer_name", "name"])) patch.customer_name = customerName;
      if (email) patch.email = email;
      if (address) patch.address = address;
      if (itemsSummary) patch.items_summary = itemsSummary;

      const { data: updatedDraft, error: updateError } = await db
        .from("orders")
        .update(patch)
        .eq("id", existingDraft.id)
        .eq("business_id", businessId)
        .select("*")
        .single();
      if (updateError || !updatedDraft) {
        return jsonError(updateError?.message ?? "Failed to update abandoned order.", 500);
      }

      return NextResponse.json({
        ok: true,
        order: updatedDraft,
        lead: leadResult.lead,
        leadCreated: leadResult.created,
        updatedExisting: true,
      });
    }

    const { data: order, error: insertError } = await db
      .from("orders")
      .insert({
        business_id: businessId,
        lead_id: leadResult.lead.id,
        customer_name: customerName,
        phone,
        email,
        address,
        items_summary: itemsSummary,
        order_status: "abandoned",
        total_amount: totalAmount,
        currency,
        confirmed_at: null,
        capi_sent: false,
      })
      .select("*")
      .single();
    if (insertError || !order) return jsonError(insertError?.message ?? "Failed to save partial order.", 500);

    return NextResponse.json(
      { ok: true, order, lead: leadResult.lead, leadCreated: leadResult.created, updatedExisting: false },
      { status: 201 }
    );
  } catch (err) {
    return jsonError(err instanceof Error ? err.message : "Unexpected error saving partial order.", 500);
  }
}
