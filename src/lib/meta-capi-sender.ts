import { normalizeBdPhone, toInternationalBdPhone } from "./deduplicate";
import { isCountableOrder, toAmount } from "./ltv-helper";

/*
 * Meta Conversions API: Purchase event sender.
 *
 * Server-side only (the access token must never reach the browser). Call it explicitly from a
 * server action or API route AFTER the user confirms an order in the dashboard. Nothing in this
 * module runs automatically.
 */

export const META_GRAPH_API_VERSION = "v21.0";
export const META_CAPI_BASE_URL = "https://graph.facebook.com";

const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_EVENT_AGE_SECONDS = 7 * 24 * 60 * 60; // Meta rejects events older than 7 days

/* -------------------------------------------------------------------------- */
/*  Types                                                                     */
/* -------------------------------------------------------------------------- */

export type CapiActionSource =
  | "website"
  | "email"
  | "app"
  | "phone_call"
  | "chat"
  | "physical_store"
  | "system_generated"
  | "business_messaging"
  | "other";

export type CapiCustomer = {
  phone?: string | null;
  email?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  city?: string | null;
  /** 2-letter country code. Defaults to "bd". */
  country?: string | null;
  /** Your own stable customer id, for example the lead id. */
  externalId?: string | null;
  clientIpAddress?: string | null;
  clientUserAgent?: string | null;
  fbp?: string | null;
  fbc?: string | null;
};

export type CapiOrder = {
  id: string;
  status: string | null | undefined;
  total_amount: number | string | null | undefined;
  currency?: string | null;
  /** The saved orders.capi_sent flag. Used to prevent double sends. */
  capi_sent?: boolean | null;
  confirmed_at?: string | null;
};

export type SendPurchaseEventInput = {
  pixelId: string;
  accessToken: string;
  order: CapiOrder;
  customer: CapiCustomer;
  /** Defaults to "other". "website" additionally requires eventSourceUrl and clientUserAgent. */
  actionSource?: CapiActionSource;
  eventSourceUrl?: string | null;
  contentIds?: string[];
  numItems?: number;
  /** From Events Manager. Test events are sent but must not be saved as capi_sent. */
  testEventCode?: string;
  /** Defaults to order.confirmed_at, then now. */
  eventTime?: Date | string | number;
  /** Send even if order.capi_sent is already true. */
  force?: boolean;
  timeoutMs?: number;
};

export type CapiErrorCode =
  | "server_only"
  | "invalid_config"
  | "order_not_confirmed"
  | "already_sent"
  | "invalid_value"
  | "missing_customer_data"
  | "missing_website_data"
  | "event_too_old"
  | "network_error"
  | "timeout"
  | "meta_error"
  | "invalid_response";

export type CapiError = {
  code: CapiErrorCode;
  message: string;
  status?: number;
  fbtraceId?: string;
  metaCode?: number;
};

export type CapiResult =
  | {
      ok: true;
      eventId: string;
      sentAt: string;
      eventsReceived: number;
      fbtraceId?: string;
      testMode: boolean;
    }
  | { ok: false; eventId: string; error: CapiError };

type CapiUserData = {
  em?: string[];
  ph?: string[];
  fn?: string[];
  ln?: string[];
  ct?: string[];
  country?: string[];
  external_id?: string[];
  client_ip_address?: string;
  client_user_agent?: string;
  fbp?: string;
  fbc?: string;
};

/* -------------------------------------------------------------------------- */
/*  Hashing & normalization                                                   */
/* -------------------------------------------------------------------------- */

export async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** Digits only, with country code: 01712345678 -> 8801712345678. Null if unusable. */
export function normalizePhoneForMeta(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const bd = normalizeBdPhone(phone);
  if (bd) return toInternationalBdPhone(bd);
  const digits = phone.replace(/\D/g, "").replace(/^0+/, "");
  return digits.length >= 8 ? digits : null;
}

export function normalizeEmailForMeta(email: string | null | undefined): string | null {
  const value = email?.trim().toLowerCase();
  return value && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : null;
}

function normalizeText(value: string | null | undefined): string | null {
  const v = value?.trim().toLowerCase();
  return v ? v : null;
}

/** Deterministic id: the same order always produces the same event_id, so Meta can de-duplicate retries. */
export function buildPurchaseEventId(orderId: string): string {
  return `purchase_${orderId.trim()}`;
}

async function buildUserData(customer: CapiCustomer): Promise<CapiUserData> {
  const userData: CapiUserData = {};

  const phone = normalizePhoneForMeta(customer.phone);
  if (phone) userData.ph = [await sha256Hex(phone)];

  const email = normalizeEmailForMeta(customer.email);
  if (email) userData.em = [await sha256Hex(email)];

  const firstName = normalizeText(customer.firstName);
  if (firstName) userData.fn = [await sha256Hex(firstName)];

  const lastName = normalizeText(customer.lastName);
  if (lastName) userData.ln = [await sha256Hex(lastName)];

  const city = normalizeText(customer.city)?.replace(/[^\p{L}]/gu, "");
  if (city) userData.ct = [await sha256Hex(city)];

  const country = normalizeText(customer.country) ?? "bd";
  userData.country = [await sha256Hex(country)];

  const externalId = customer.externalId?.trim();
  if (externalId) userData.external_id = [await sha256Hex(externalId)];

  // These are sent as-is (Meta does not want them hashed)
  if (customer.clientIpAddress) userData.client_ip_address = customer.clientIpAddress;
  if (customer.clientUserAgent) userData.client_user_agent = customer.clientUserAgent;
  if (customer.fbp) userData.fbp = customer.fbp;
  if (customer.fbc) userData.fbc = customer.fbc;

  return userData;
}

/* -------------------------------------------------------------------------- */
/*  Helpers                                                                   */
/* -------------------------------------------------------------------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Date / ISO string / ms / seconds -> unix seconds. Null if invalid. */
function toUnixSeconds(value: Date | string | number): number | null {
  let ms: number;
  if (typeof value === "number") ms = value > 1e12 ? value : value * 1000;
  else ms = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

/* -------------------------------------------------------------------------- */
/*  Send Purchase event                                                       */
/* -------------------------------------------------------------------------- */

export async function sendPurchaseEvent(input: SendPurchaseEventInput): Promise<CapiResult> {
  const { order, customer } = input;
  const eventId = buildPurchaseEventId(order.id ?? "");

  const fail = (
    code: CapiErrorCode,
    message: string,
    extra: Omit<CapiError, "code" | "message"> = {}
  ): CapiResult => ({ ok: false, eventId, error: { code, message, ...extra } });

  // Never run in the browser: the access token would be exposed.
  if (typeof window !== "undefined") {
    return fail("server_only", "The Meta access token must only be used on the server.");
  }

  const pixelId = input.pixelId?.trim();
  const accessToken = input.accessToken?.trim();
  if (!pixelId || !/^\d{5,20}$/.test(pixelId)) return fail("invalid_config", "A valid Meta pixel ID is required.");
  if (!accessToken) return fail("invalid_config", "A Meta access token is required.");
  if (!order.id?.trim()) return fail("invalid_config", "order.id is required to build the event_id.");

  // Only confirmed/completed orders, and only once
  if (!isCountableOrder(order)) {
    return fail("order_not_confirmed", "Purchase events are only sent for confirmed or completed orders.");
  }
  if (order.capi_sent && !input.force) {
    return fail("already_sent", "A Purchase event was already sent for this order.");
  }

  const value = toAmount(order.total_amount);
  if (!(value > 0)) return fail("invalid_value", "The order total must be greater than zero.");

  const currency = (order.currency ?? "BDT").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) return fail("invalid_value", "The currency must be a 3-letter ISO code.");

  // Event time (unix seconds, never in the future, at most 7 days old)
  const nowSeconds = Math.floor(Date.now() / 1000);
  const requested = toUnixSeconds(input.eventTime ?? order.confirmed_at ?? nowSeconds);
  if (requested === null) return fail("invalid_config", "eventTime is not a valid date.");
  const eventTime = Math.min(requested, nowSeconds);
  if (nowSeconds - eventTime > MAX_EVENT_AGE_SECONDS) {
    return fail("event_too_old", "Meta only accepts events from the last 7 days.");
  }

  const actionSource = input.actionSource ?? "other";
  if (actionSource === "website" && (!input.eventSourceUrl || !customer.clientUserAgent)) {
    return fail(
      "missing_website_data",
      'action_source "website" requires eventSourceUrl and customer.clientUserAgent.'
    );
  }

  const userData = await buildUserData(customer);
  if (!userData.ph && !userData.em) {
    return fail("missing_customer_data", "A valid customer phone number or email is required.");
  }

  const customData: Record<string, unknown> = {
    currency,
    value: Number(value.toFixed(2)),
    order_id: order.id,
    content_type: "product",
  };
  if (input.contentIds && input.contentIds.length > 0) customData.content_ids = input.contentIds;
  if (input.numItems !== undefined && input.numItems > 0) customData.num_items = Math.floor(input.numItems);

  const event: Record<string, unknown> = {
    event_name: "Purchase",
    event_time: eventTime,
    event_id: eventId,
    action_source: actionSource,
    user_data: userData,
    custom_data: customData,
  };
  if (input.eventSourceUrl) event.event_source_url = input.eventSourceUrl;

  const body: Record<string, unknown> = { data: [event], access_token: accessToken };
  if (input.testEventCode) body.test_event_code = input.testEventCode;

  const url = `${META_CAPI_BASE_URL}/${META_GRAPH_API_VERSION}/${pixelId}/events`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), input.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const json: unknown = await response.json().catch(() => null);
    const payload = isRecord(json) ? json : {};

    if (!response.ok) {
      const err = isRecord(payload.error) ? payload.error : {};
      return fail(
        "meta_error",
        typeof err.message === "string" ? err.message : `Meta API returned HTTP ${response.status}.`,
        {
          status: response.status,
          fbtraceId: typeof err.fbtrace_id === "string" ? err.fbtrace_id : undefined,
          metaCode: typeof err.code === "number" ? err.code : undefined,
        }
      );
    }

    const eventsReceived = typeof payload.events_received === "number" ? payload.events_received : 0;
    const fbtraceId = typeof payload.fbtrace_id === "string" ? payload.fbtrace_id : undefined;

    if (eventsReceived < 1) {
      return fail("invalid_response", "Meta accepted the request but did not receive the event.", {
        status: response.status,
        fbtraceId,
      });
    }

    return {
      ok: true,
      eventId,
      sentAt: new Date().toISOString(),
      eventsReceived,
      fbtraceId,
      testMode: Boolean(input.testEventCode),
    };
  } catch (err) {
    const name = isRecord(err) && typeof err.name === "string" ? err.name : "";
    if (name === "AbortError") return fail("timeout", "The request to Meta timed out.");
    return fail("network_error", err instanceof Error ? err.message : "Could not reach the Meta API.");
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fields to save on the order after a send. Returns null when nothing should be saved:
 * the send failed, or it was only a test event.
 */
export function buildCapiOrderUpdate(result: CapiResult): { capi_sent: true; capi_sent_at: string } | null {
  if (!result.ok || result.testMode) return null;
  return { capi_sent: true, capi_sent_at: result.sentAt };
}
