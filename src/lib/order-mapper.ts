import { normalizeBdPhone } from "./deduplicate";
import { toAmount } from "./ltv-helper";

export type JsonRecord = Record<string, unknown>;

export function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

export function pickString(source: JsonRecord | null | undefined, keys: readonly string[]): string | null {
  if (!source) return null;
  for (const key of keys) {
    const value = text(source[key]);
    if (value) return value;
  }
  return null;
}

function pickAmount(source: JsonRecord, keys: readonly string[]): number {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "number" || typeof value === "string") {
      const amount = toAmount(value);
      if (amount > 0) return amount;
    }
  }
  return 0;
}

function child(source: JsonRecord, key: string): JsonRecord | null {
  const value = source[key];
  return isRecord(value) ? value : null;
}

function personName(person: JsonRecord | null): string | null {
  if (!person) return null;
  const joined = [text(person.first_name), text(person.last_name)]
    .filter((part): part is string => part !== null)
    .join(" ");
  return joined || pickString(person, ["name", "full_name"]);
}

function addressOf(part: JsonRecord | null): string | null {
  if (!part) return null;
  const joined = ["address_1", "address_2", "city", "state", "postcode"]
    .map((key) => text(part[key]))
    .filter((piece): piece is string => piece !== null)
    .join(", ");
  return joined || null;
}

function itemLabel(item: unknown): string | null {
  if (typeof item === "string") return item.trim() || null;
  if (!isRecord(item)) return null;
  const name = pickString(item, ["name", "product_name", "title"]);
  if (!name) return null;
  const rawQty = Number(item.quantity ?? item.qty ?? 1);
  const qty = Number.isFinite(rawQty) && rawQty > 0 ? rawQty : 1;
  return qty > 1 ? `${name} × ${qty}` : name;
}

/** "Product A × 2, Product B" from WooCommerce line_items or a flat items/product field. */
export function buildItemsSummary(body: JsonRecord): string | null {
  const direct = pickString(body, ["items_summary", "itemsSummary", "product_name", "productName", "product"]);
  if (direct) return direct.slice(0, 500);

  for (const key of ["line_items", "items", "products", "cart_items"]) {
    const list = body[key];
    if (Array.isArray(list)) {
      const labels = list.map(itemLabel).filter((label): label is string => label !== null);
      if (labels.length > 0) return labels.join(", ").slice(0, 500);
    }
  }
  const asText = pickString(body, ["products"]);
  return asText ? asText.slice(0, 500) : null;
}

export type IncomingStatus = "pending" | "cancelled";

/** The dashboard confirms orders, so a webhook never marks an order confirmed. */
export function mapIncomingStatus(raw: string): IncomingStatus {
  return ["cancelled", "canceled", "failed", "refunded", "trash"].includes(raw.trim().toLowerCase())
    ? "cancelled"
    : "pending";
}

export type MappedOrder = {
  externalOrderId: string | null;
  orderNumber: string | null;
  customerName: string;
  /** Normalized 01XXXXXXXXX when valid, otherwise the raw value ("" if missing). */
  phone: string;
  normalizedPhone: string | null;
  email: string | null;
  address: string | null;
  itemsSummary: string | null;
  totalAmount: number;
  currency: string;
  rawStatus: string;
  fbp: string | null;
  fbc: string | null;
  clientIp: string | null;
  userAgent: string | null;
};

export const DEFAULT_CUSTOMER_NAME = "Customer";

/** Understands both the native WooCommerce payload (billing, line_items) and flat custom payloads. */
export function mapOrderPayload(
  body: JsonRecord,
  fallback: { ip?: string | null; userAgent?: string | null } = {}
): MappedOrder {
  const billing = child(body, "billing");
  const shipping = child(body, "shipping");
  const customer = child(body, "customer");

  const email =
    pickString(body, ["email", "customer_email", "customerEmail"]) ??
    pickString(billing, ["email"]) ??
    pickString(customer, ["email"]);

  const customerName =
    pickString(body, ["customer_name", "customerName", "name"]) ??
    personName(billing) ??
    personName(shipping) ??
    personName(customer) ??
    (email ? email.split("@")[0] : null) ??
    DEFAULT_CUSTOMER_NAME;

  const rawPhone =
    pickString(body, ["phone", "customer_phone", "customerPhone", "mobile"]) ??
    pickString(billing, ["phone"]) ??
    pickString(shipping, ["phone"]) ??
    pickString(customer, ["phone"]) ??
    "";
  const normalizedPhone = normalizeBdPhone(rawPhone);

  const address =
    pickString(body, ["address", "customer_address", "customerAddress"]) ??
    addressOf(shipping) ??
    addressOf(billing);

  const rawCurrency = pickString(body, ["currency"])?.toUpperCase() ?? "";

  return {
    externalOrderId: pickString(body, ["external_order_id", "externalOrderId", "order_id", "orderId", "id"]),
    orderNumber: pickString(body, ["order_number", "orderNumber", "number"]),
    customerName,
    phone: normalizedPhone ?? rawPhone,
    normalizedPhone,
    email,
    address,
    itemsSummary: buildItemsSummary(body),
    totalAmount: pickAmount(body, ["total_amount", "totalAmount", "amount", "total"]),
    currency: /^[A-Z]{3}$/.test(rawCurrency) ? rawCurrency : "BDT",
    rawStatus: (pickString(body, ["status", "order_status"]) ?? "").toLowerCase(),
    fbp: pickString(body, ["fbp", "meta_fbp"]),
    fbc: pickString(body, ["fbc", "meta_fbc"]),
    clientIp: pickString(body, ["client_ip", "customer_ip_address", "clientIp"]) ?? fallback.ip ?? null,
    userAgent:
      pickString(body, ["user_agent", "client_user_agent", "customer_user_agent"]) ?? fallback.userAgent ?? null,
  };
}
