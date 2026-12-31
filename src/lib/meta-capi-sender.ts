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
  if (!accessToken) return fail("invalid_config", "A Meta access token is
