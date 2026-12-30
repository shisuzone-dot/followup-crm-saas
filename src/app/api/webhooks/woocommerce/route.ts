import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";

function getAdminSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function verifySignature(
  rawBody: string,
  secret: string,
  signatureHeader: string | null
): boolean {
  if (!signatureHeader) return false;
  const expected = crypto
    .createHmac("sha256", secret)
    .update(rawBody)
    .digest("hex");
  const provided = signatureHeader.replace(/^sha256=/i, "").trim();
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(provided, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(req: NextRequest) {
  try {
    const admin = getAdminSupabase();
    if (!admin) {
      return NextResponse.json(
        { ok: false, error: "Server config missing." },
        { status: 500 }
      );
    }

    const rawBody = await req.text();
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(rawBody || "{}");
    } catch {
      return NextResponse.json(
        { ok: false, error: "Invalid JSON payload." },
        { status: 400 }
      );
    }

    const businessId =
      typeof body.business_id === "string" ? body.business_id.trim() : "";
    const externalOrderId =
      body.external_order_id !== undefined && body.external_order_id !== null
        ? String(body.external_order_id).trim()
        : "";

    if (!businessId || !externalOrderId) {
      return NextResponse.json(
        { ok: false, error: "business_id and external_order_id are required." },
        { status: 400 }
      );
    }

    const signature = req.headers.get("x-fcrm-signature");
    const { data: biz, error: bizError } = await admin
      .from("businesses")
      .select("id, webhook_secret")
      .eq("id", businessId)
      .maybeSingle();

    if (bizError || !biz?.webhook_secret) {
      return NextResponse.json(
        { ok: false, error: "Webhook secret is not configured." },
        { status: 401 }
      );
    }

    if (!verifySignature(rawBody, biz.webhook_secret, signature)) {
      return NextResponse.json(
        { ok: false, error: "Invalid webhook signature." },
        { status: 401 }
      );
    }

    const { data, error } = await admin
      .from("orders")
      .upsert(
        {
          business_id: businessId,
          external_order_id: externalOrderId,
          customer_name:
            typeof body.customer_name === "string" && body.customer_name.trim()
              ? body.customer_name.trim()
              : "Unknown",
          phone: typeof body.phone === "string" ? body.phone : null,
          email: typeof body.email === "string" ? body.email : null,
          total_amount: Number(body.total_amount || 0),
          currency: typeof body.currency === "string" ? body.currency : "BDT",
          order_status: "pending",
          capi_event_id:
            typeof body.event_id === "string" && body.event_id.trim()
              ? body.event_id.trim()
              : `purchase_${externalOrderId}`,
          meta_fbp: typeof body.fbp === "string" ? body.fbp : null,
          meta_fbc: typeof body.fbc === "string" ? body.fbc : null,
          client_ip:
            typeof body.client_ip === "string"
              ? body.client_ip
              : req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null,
          client_user_agent:
            typeof body.user_agent === "string"
              ? body.user_agent
              : req.headers.get("user-agent") || null,
        },
        { onConflict: "business_id,external_order_id" }
      )
      .select("id")
      .single();

    if (error) {
      console.error("Supabase orders upsert error:", error);
      return NextResponse.json(
        {
          ok: false,
          error: error.message,
          code: error.code,
          details: error.details,
        },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true, orderId: data.id });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Webhook error",
      },
      { status: 500 }
    );
  }
}
