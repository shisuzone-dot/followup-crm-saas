import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function jsonError(message: string, status: number, extra: Record<string, unknown> = {}): NextResponse {
  return NextResponse.json({ ok: false, error: message, ...extra }, { status });
}

export type AuthSuccess = { ok: true; userId: string; email: string | null; db: SupabaseClient };
export type AuthFailure = { ok: false; response: NextResponse };

function readBearerToken(req: NextRequest): string {
  const header = req.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match ? match[1].trim() : "";
}

/**
 * Validates the caller's Supabase access token and returns a client that acts AS that user,
 * so row-level security in the database enforces tenant isolation for every query.
 */
export async function requireUser(req: NextRequest): Promise<AuthSuccess | AuthFailure> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    return { ok: false, response: jsonError("Server is missing Supabase configuration.", 500) };
  }

  const token = readBearerToken(req);
  if (!token) {
    return {
      ok: false,
      response: jsonError("Unauthorized: please sign in again.", 401, { code: "missing_token" }),
    };
  }

  const db = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) {
    return {
      ok: false,
      response: jsonError("Unauthorized: your session has expired. Please sign in again.", 401, {
        code: "invalid_token",
      }),
    };
  }

  return { ok: true, userId: data.user.id, email: data.user.email ?? null, db };
}

export type BusinessAccess = { ok: true; business: { id: string; name: string } } | AuthFailure;

/** Row-level security only returns businesses the user owns or belongs to. */
export async function requireBusinessAccess(db: SupabaseClient, businessId: unknown): Promise<BusinessAccess> {
  if (typeof businessId !== "string" || !UUID_RE.test(businessId)) {
    return { ok: false, response: jsonError("A valid businessId is required.", 400) };
  }
  const { data, error } = await db.from("businesses").select("id,name").eq("id", businessId).maybeSingle();
  if (error) return { ok: false, response: jsonError(error.message, 500) };
  if (!data) {
    return { ok: false, response: jsonError("You don't have access to this business.", 403, { code: "forbidden" }) };
  }
  return { ok: true, business: { id: data.id as string, name: data.name as string } };
}

/** Service-role client. Use ONLY in server routes that verify their own authentication (webhooks). */
export function getAdminClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
}
