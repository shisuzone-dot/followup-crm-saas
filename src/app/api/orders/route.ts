import { NextRequest, NextResponse } from "next/server";
import { findOrCreateLead, normalizeBdPhone } from "@/lib/deduplicate";
import { toAmount } from "@/lib/ltv-helper";
import { isRecord } from "@/lib/order-mapper";
import { jsonError, requireBusinessAccess, requireUser } from "@/lib/server-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function asText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  const access = await requireBusinessAccess(auth.db, new URL(req.url).searchParams.get("businessId"));
  if (!access.ok) return access.response;

  const { data, error } = await auth.db
    .from("orders")
    .select("*")
    .eq("business_id", access.business.id)
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) return jsonError(error.message, 500);

  return NextResponse.json({ ok: true, orders: data ?? [] });
}

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  const body: unknown = await req.json().catch(() => null);
  if (!isRecord(body)) return jsonError("Invalid request body.", 400);

  const access = await requireBusinessAccess(auth.db, body.businessId);
  if (!access.ok) return access.response;
  const businessId = access.business.id;

  const customerName = asText(body.customerName ?? body.customer_name).slice(0, 120);
  if (!customerName) return jsonError("Customer name is required.", 422);

  const phone = normalizeBdPhone(asText(body.phone));
  if (!phone) return jsonError("Enter a valid Bangladeshi mobile number (01XXXXXXXXX).", 422);

  const rawAmount = body.total_amount ?? body.amount;
  const amount = typeof rawAmount === "number" || typeof rawAmount === "string" ? toAmount(rawAmount) : 0;
  if (!(amount > 0)) return jsonError("Amount must be greater than zero.", 422);

  const email = asText(body.email) || null;
  const address = asText(body.address).slice(0, 500) || null;
  const itemsSummary = asText(body.itemsSummary ?? body.items_summary).slice(0, 500) || null;

  // The user's own token is used, so row-level security applies to the lead lookup and insert too.
  const leadResult = await findOrCreateLead(
    { businessId, name: customerName, phone, email, source: "order" },
    auth.db
  );
  if (!leadResult.ok) {
    return jsonError(leadResult.error.message, leadResult.error.code === "invalid_phone" ? 422 : 500);
  }

  const { data: order, error } = await auth.db
    .from("orders")
    .insert({
      business_id: businessId,
      lead_id: leadResult.lead.id,
      customer_name: customerName,
      phone,
      email,
      address,
      items_summary: itemsSummary,
      total_amount: amount,
      currency: "BDT",
      order_status: "pending",
      capi_sent: false,
    })
    .select("*")
    .single();
  if (error || !order) return jsonError(error?.message ?? "Could not create the order.", 500);

  return NextResponse.json(
    { ok: true, order, lead: leadResult.lead, leadCreated: leadResult.created },
    { status: 201 }
  );
}
