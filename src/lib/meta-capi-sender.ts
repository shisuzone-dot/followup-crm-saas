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
  /** Reuse the order's saved capi_event_id so Meta can de-duplicate against the browser Pixel event. */
  eventId?: string;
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
  // A saved capi_event_id (shared with the browser Pixel) wins; otherwise build one from the order id.
  const eventId = input.eventId?.trim() || buildPurchaseEventId(order.id ?? "");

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

  if (order.capi_sent && !input.force) {
    return fail("already_sent", "A Purchase event was already sent for this order.");
  }
  if (!isCountableOrder({ order_status: order.status ?? "" })) {
    return fail("order_not_confirmed", "Only confirmed orders can be sent to Meta.");
  }

  const value = Number(toAmount(order.total_amount));
  if (!Number.isFinite(value) || value <= 0) {
    return fail("invalid_value", "The order total must be greater than zero.");
  }

  const now = Math.floor(Date.now() / 1000);
  const eventTime = toUnixSeconds(input.eventTime ?? order.confirmed_at ?? new Date()) ?? now;
  if (now - eventTime > MAX_EVENT_AGE_SECONDS) {
    return fail("event_too_old", "Meta rejects events older than 7 days.");
  }

  const userData = await buildUserData(customer);
  if (!userData.ph && !userData.em && !userData.external_id && !userData.fbp && !userData.fbc) {
    return fail("missing_customer_data", "At least one customer identifier is required.");
  }

  const actionSource: CapiActionSource = input.actionSource ?? "other";
  const eventSourceUrl = input.eventSourceUrl?.trim();
  if (actionSource === "website" && (!eventSourceUrl || !userData.client_user_agent)) {
    return fail("missing_website_data", "Website events need eventSourceUrl and clientUserAgent.");
  }

  const customData: Record<string, unknown> = {
    value,
    currency: (order.currency || "BDT").toUpperCase(),
    order_id: order.id,
  };
  if (input.contentIds?.length) {
    customData.content_ids = input.contentIds;
    customData.content_type = "product";
  }
  if (input.numItems) customData.num_items = input.numItems;

  const testEventCode = input.testEventCode?.trim();
  const payload = {
    data: [
      {
        event_name: "Purchase",
        event_time: eventTime,
        event_id: eventId,
        action_source: actionSource,
        ...(eventSourceUrl ? { event_source_url: eventSourceUrl } : {}),
        user_data: userData,
        custom_data: customData,
      },
    ],
    access_token: accessToken,
    ...(testEventCode ? { test_event_code: testEventCode } : {}),
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), input.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  try {
    const response = await fetch(`${META_CAPI_BASE_URL}/${META_GRAPH_API_VERSION}/${pixelId}/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
      cache: "no-store",
    });
    const body: unknown = await response.json().catch(() => null);

    if (!response.ok) {
      const error = isRecord(body) && isRecord(body.error) ? body.error : {};
      return fail(
        "meta_error",
        typeof error.message === "string" ? error.message : `Meta returned HTTP ${response.status}.`,
        {
          status: response.status,
          fbtraceId: typeof error.fbtrace_id === "string" ? error.fbtrace_id : undefined,
          metaCode: typeof error.code === "number" ? error.code : undefined,
        }
      );
    }

    if (!isRecord(body) || typeof body.events_received !== "number" || body.events_received < 1) {
      return fail("invalid_response", "Meta did not confirm that the event was received.", {
        status: response.status,
      });
    }

    return {
      ok: true,
      eventId,
      sentAt: new Date().toISOString(),
      eventsReceived: body.events_received,
      fbtraceId: typeof body.fbtrace_id === "string" ? body.fbtrace_id : undefined,
      testMode: Boolean(testEventCode),
    };
  } catch (err) {
    if (controller.signal.aborted) return fail("timeout", "The request to Meta timed out.");
    return fail("network_error", err instanceof Error ? err.message : "Could not reach Meta.");
  } finally {
    clearTimeout(timer);
  }
}

/** Columns to save on the order after a send. Null for failures and test events. */
export function buildCapiOrderUpdate(result: CapiResult) {
  if (!result.ok || result.testMode) return null;
  return { capi_sent: true, capi_event_id: result.eventId };
}
