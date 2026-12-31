import { supabase } from "./supabase";

async function getAccessToken(forceRefresh = false): Promise<string | null> {
  if (forceRefresh) {
    const { data, error } = await supabase.auth.refreshSession();
    return error ? null : (data.session?.access_token ?? null);
  }
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  if (!session) return null;

  // Refresh a token that is about to expire, so long-open pages don't get "Unauthorized".
  const expiresAtMs = (session.expires_at ?? 0) * 1000;
  if (expiresAtMs > 0 && expiresAtMs - Date.now() < 60_000) {
    const { data: refreshed, error } = await supabase.auth.refreshSession();
    if (!error && refreshed.session) return refreshed.session.access_token;
  }
  return session.access_token;
}

/** fetch() that always sends the signed-in user's token and retries once after a 401. */
export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const send = (token: string | null) => {
    const headers = new Headers(init.headers);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    return fetch(input, { ...init, headers });
  };

  let response = await send(await getAccessToken());
  if (response.status === 401) {
    const fresh = await getAccessToken(true);
    if (fresh) response = await send(fresh);
  }
  return response;
}

export type ApiResult<T> = {
  ok: boolean;
  status: number;
  error: string | null;
  data: T | null;
};

export async function callApi<T = Record<string, unknown>>(
  path: string,
  options: { method?: "GET" | "POST" | "PATCH" | "DELETE"; body?: unknown } = {}
): Promise<ApiResult<T>> {
  try {
    const response = await authFetch(path, {
      method: options.method ?? "POST",
      headers: { "Content-Type": "application/json" },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
    const json: unknown = await response.json().catch(() => null);
    const record = typeof json === "object" && json !== null ? (json as Record<string, unknown>) : null;
    const ok = response.ok && record?.ok !== false;
    const error = ok
      ? null
      : typeof record?.error === "string"
        ? record.error
        : response.status === 401
          ? "Your session expired. Please sign in again."
          : `Request failed (HTTP ${response.status}).`;
    return { ok, status: response.status, error, data: record as T | null };
  } catch (err) {
    return { ok: false, status: 0, error: err instanceof Error ? err.message : "Network error.", data: null };
  }
}
