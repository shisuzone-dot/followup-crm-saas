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

export async function POST(req: NextRequest) {
  try {
    const admin = getAdminSupabase();
    if (!admin) {
      return NextResponse.json({ ok: false, error: "Server config missing." }, { status: 500 });
    }

    const body = await req.json().catch(() => null);
    if (!body || !body.business_id || !body.external_order_id) {
      return NextResponse.json(
        { ok: false, error: "business_id and external_order_id are required." },
        { status: 400 }
      );
    }

    // অর্ডার ডাটা orders টেবিলে ইনসার্ট করা (পেন্ডিং অবস্থায়)
    const { data, error } = await admin
      .from("orders")
      .upsert(
        {
          business_id: body.business_id,
          external_order_id: String(body.external_order_id),
          customer_name: body.customer_name || "Unknown",
          phone: body.phone || null,
          email: body.email || null,
          total_amount: Number(body.total_amount || 0),
          currency: body.currency || "BDT",
          order_status: "pending", // কনফার্ম না হওয়া পর্যন্ত Meta-তে Purchase যাবে না
          capi_event_id: body.event_id || `purchase_${body.external_order_id}`,
          meta_fbp: body.fbp || null,
          meta_fbc: body.fbc || null,
          client_ip: body.client_ip || req.headers.get("x-forwarded-for")?.split(",")[0] || null,
          client_user_agent: body.user_agent || req.headers.get("user-agent") || null,
        },
        { onConflict: "business_id,external_order_id" }
      )
      .select("id")
      .single();

    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true, orderId: data.id });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Webhook error" },
      { status: 500 }
    );
  }
}
