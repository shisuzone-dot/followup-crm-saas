import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const runtime = "nodejs";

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

function maskToken(token: string | null | undefined): string | null {
  if (!token) return null;
  const trimmed = token.trim();
  if (trimmed.length <= 4) return "••••";
  return `••••${trimmed.slice(-4)}`;
}

async function verifyMembership(
  admin: SupabaseClient,
  businessId: string,
  userId: string
): Promise<boolean> {
  const { data } = await admin
    .from("business_members")
    .select("business_id")
    .eq("business_id", businessId)
    .eq("user_id", userId)
    .maybeSingle();
  return Boolean(data);
}

export async function GET(req: NextRequest) {
  try {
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

    const businessId = req.nextUrl.searchParams.get("businessId")?.trim() || "";
    if (!businessId) {
      return NextResponse.json({ ok: false, error: "businessId is required." }, { status: 400 });
    }

    const allowed = await verifyMembership(admin, businessId, userId);
    if (!allowed) {
      return NextResponse.json({ ok: false, error: "Forbidden." }, { status: 403 });
    }

    const { data: business, error } = await admin
      .from("businesses")
      .select("id, meta_pixel_id, meta_capi_token, capi_enabled, capi_test_event_code")
      .eq("id", businessId)
      .maybeSingle();

    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }
    if (!business) {
      return NextResponse.json({ ok: false, error: "Business not found." }, { status: 404 });
    }

    return NextResponse.json({
      ok: true,
      settings: {
        businessId: business.id,
        metaPixelId: business.meta_pixel_id ?? "",
        hasCapiToken: Boolean(business.meta_capi_token && business.meta_capi_token.trim()),
        capiTokenMasked: maskToken(business.meta_capi_token),
        capiEnabled: Boolean(business.capi_enabled),
        capiTestEventCode: business.capi_test_event_code ?? "",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to load settings." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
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

    const rawBody: unknown = await req.json().catch(() => null);
    const body = isRecord(rawBody) ? rawBody : {};

    const businessId = typeof body.businessId === "string" ? body.businessId.trim() : "";
    if (!businessId) {
      return NextResponse.json({ ok: false, error: "businessId is required." }, { status: 400 });
    }

    const allowed = await verifyMembership(admin, businessId, userId);
    if (!allowed) {
      return NextResponse.json({ ok: false, error: "Forbidden." }, { status: 403 });
    }

    const updatePayload: Record<string, unknown> = {};

    if (typeof body.metaPixelId === "string") {
      updatePayload.meta_pixel_id = body.metaPixelId.trim() || null;
    }

    if (typeof body.metaCapiToken === "string" && body.metaCapiToken.trim()) {
      updatePayload.meta_capi_token = body.metaCapiToken.trim();
    }

    if (typeof body.capiEnabled === "boolean") {
      updatePayload.capi_enabled = body.capiEnabled;
    }

    if (typeof body.capiTestEventCode === "string") {
      updatePayload.capi_test_event_code = body.capiTestEventCode.trim() || null;
    }

    const { data: updated, error } = await admin
      .from("businesses")
      .update(updatePayload)
      .eq("id", businessId)
      .select("id, meta_pixel_id, meta_capi_token, capi_enabled, capi_test_event_code")
      .single();

    if (error || !updated) {
      return NextResponse.json(
        { ok: false, error: error?.message ?? "Failed to save settings." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      settings: {
        businessId: updated.id,
        metaPixelId: updated.meta_pixel_id ?? "",
        hasCapiToken: Boolean(updated.meta_capi_token && updated.meta_capi_token.trim()),
        capiTokenMasked: maskToken(updated.meta_capi_token),
        capiEnabled: Boolean(updated.capi_enabled),
        capiTestEventCode: updated.capi_test_event_code ?? "",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to save settings." },
      { status: 500 }
    );
  }
}
