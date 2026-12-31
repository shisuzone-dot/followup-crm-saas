import type { SupabaseClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { isRecord } from "@/lib/order-mapper";
import { getAdminClient, jsonError, requireBusinessAccess, requireUser } from "@/lib/server-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Role = "owner" | "admin" | "member";

type BusinessSettingsRow = {
  id: string;
  meta_pixel_id: string | null;
  meta_capi_token: string | null;
  capi_enabled: boolean | null;
  capi_test_event_code: string | null;
};

const SETTINGS_COLUMNS = "id, meta_pixel_id, meta_capi_token, capi_enabled, capi_test_event_code";

function maskToken(token: string | null | undefined): string | null {
  if (!token) return null;
  const trimmed = token.trim();
  if (!trimmed) return null;
  return trimmed.length <= 4 ? "••••" : `••••${trimmed.slice(-4)}`;
}

function toSettings(row: BusinessSettingsRow) {
  return {
    businessId: row.id,
    metaPixelId: row.meta_pixel_id ?? "",
    hasCapiToken: Boolean(row.meta_capi_token && row.meta_capi_token.trim()),
    capiTokenMasked: maskToken(row.meta_capi_token),
    capiEnabled: Boolean(row.capi_enabled),
    capiTestEventCode: row.capi_test_event_code ?? "",
  };
}

/** The user's token is used, so a business the user doesn't belong to simply isn't visible (null). */
async function getRole(db: SupabaseClient, businessId: string, userId: string): Promise<Role | null> {
  const { data: business } = await db.from("businesses").select("id,owner_id").eq("id", businessId).maybeSingle();
  if (!business) return null;
  if (business.owner_id === userId) return "owner";

  const { data: member } = await db
    .from("team_members")
    .select("role")
    .eq("business_id", businessId)
    .eq("user_id", userId)
    .maybeSingle();
  return member?.role === "admin" ? "admin" : "member";
}

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  const access = await requireBusinessAccess(auth.db, req.nextUrl.searchParams.get("businessId"));
  if (!access.ok) return access.response;

  const admin = getAdminClient();
  if (!admin) return jsonError("Server Supabase service key is not configured.", 500);

  const { data, error } = await admin
    .from("businesses")
    .select(SETTINGS_COLUMNS)
    .eq("id", access.business.id)
    .maybeSingle();
  if (error) return jsonError(error.message, 500);
  if (!data) return jsonError("Business not found.", 404);

  return NextResponse.json({ ok: true, settings: toSettings(data as BusinessSettingsRow) });
}

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  const body: unknown = await req.json().catch(() => null);
  if (!isRecord(body)) return jsonError("Invalid request body.", 400);

  const access = await requireBusinessAccess(auth.db, body.businessId);
  if (!access.ok) return access.response;
  const businessId = access.business.id;

  const role = await getRole(auth.db, businessId, auth.userId);
  if (role !== "owner" && role !== "admin") {
    return jsonError("Only the business owner or an admin can change tracking settings.", 403);
  }

  const admin = getAdminClient();
  if (!admin) return jsonError("Server Supabase service key is not configured.", 500);

  const { data: current, error: currentError } = await admin
    .from("businesses")
    .select(SETTINGS_COLUMNS)
    .eq("id", businessId)
    .maybeSingle();
  if (currentError) return jsonError(currentError.message, 500);
  if (!current) return jsonError("Business not found.", 404);
  const existing = current as BusinessSettingsRow;

  const patch: Record<string, unknown> = {};

  if (typeof body.metaPixelId === "string") {
    const pixel = body.metaPixelId.trim();
    if (pixel && !/^\d{5,20}$/.test(pixel)) return jsonError("Pixel ID must contain digits only.", 422);
    patch.meta_pixel_id = pixel || null;
  }
  if (typeof body.metaCapiToken === "string" && body.metaCapiToken.trim()) {
    patch.meta_capi_token = body.metaCapiToken.trim();
  }
  if (typeof body.capiEnabled === "boolean") patch.capi_enabled = body.capiEnabled;
  if (typeof body.capiTestEventCode === "string") {
    patch.capi_test_event_code = body.capiTestEventCode.trim() || null;
  }

  const nextPixel = (patch.meta_pixel_id !== undefined ? patch.meta_pixel_id : existing.meta_pixel_id) as string | null;
  const nextToken = (patch.meta_capi_token !== undefined ? patch.meta_capi_token : existing.meta_capi_token) as
    | string
    | null;
  const nextEnabled = patch.capi_enabled !== undefined ? Boolean(patch.capi_enabled) : Boolean(existing.capi_enabled);
  if (nextEnabled && (!nextPixel || !nextToken)) {
    return jsonError("Add both the Pixel ID and the Access Token before turning CAPI on.", 422);
  }

  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ ok: true, settings: toSettings(existing) });
  }

  const { data: updated, error } = await admin
    .from("businesses")
    .update(patch)
    .eq("id", businessId)
    .select(SETTINGS_COLUMNS)
    .single();
  if (error || !updated) return jsonError(error?.message ?? "Failed to save settings.", 500);

  return NextResponse.json({ ok: true, settings: toSettings(updated as BusinessSettingsRow) });
}
