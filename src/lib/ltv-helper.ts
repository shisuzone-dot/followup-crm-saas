import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "./supabase";

/* -------------------------------------------------------------------------- */
/*  Types                                                                     */
/* -------------------------------------------------------------------------- */

export const LTV_STAGES = ["new_buyer", "1st_order", "2nd_order", "3rd_order", "vip_repeat"] as const;
export type LtvStage = (typeof LTV_STAGES)[number];

/** Only orders in these statuses count toward LTV. */
export const COUNTABLE_ORDER_STATUSES = ["confirmed", "completed"] as const;

export type OrderLike = {
  /** The orders table stores the status in `order_status`; `status` is accepted for older callers. */
  order_status?: string | null;
  status?: string | null;
  /** Postgres numeric columns often arrive as strings, so both are accepted. */
  total_amount?: number | string | null;
  amount?: number | string | null;
  confirmed_at?: string | null;
  created_at?: string | null;
};

export type LtvSummary = {
  total_orders: number;
  total_ltv: number;
  ltv_stage: LtvStage;
  average_order_value: number;
  last_order_at: string | null;
};

/* -------------------------------------------------------------------------- */
/*  LTV calculation                                                           */
/* -------------------------------------------------------------------------- */

export function toAmount(value: number | string | null | undefined): number {
  if (typeof value === "number") return Number.isFinite(value) ? Math.max(0, value) : 0;
  if (typeof value === "string") {
    const parsed = parseFloat(value.replace(/,/g, ""));
    return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
  }
  return 0;
}

export function getOrderStatus(order: Pick<OrderLike, "order_status" | "status">): string {
  return (order.order_status ?? order.status ?? "").trim().toLowerCase();
}

/** total_amount first, then amount (older rows only filled one of the two). */
export function getOrderAmount(order: Pick<OrderLike, "total_amount" | "amount">): number {
  const total = toAmount(order.total_amount);
  return total > 0 ? total : toAmount(order.amount);
}

export function isCountableOrder(order: Pick<OrderLike, "order_status" | "status">): boolean {
  return (COUNTABLE_ORDER_STATUSES as readonly string[]).includes(getOrderStatus(order));
}

/** 0 -> new_buyer, 1 -> 1st_order, 2 -> 2nd_order, 3 -> 3rd_order, 4+ -> vip_repeat */
export function getLtvStage(totalOrders: number): LtvStage {
  if (totalOrders >= 4) return "vip_repeat";
  if (totalOrders === 3) return "3rd_order";
  if (totalOrders === 2) return "2nd_order";
  if (totalOrders === 1) return "1st_order";
  return "new_buyer";
}

/** Calculates total_orders, total_ltv and ltv_stage from confirmed/completed orders only. */
export function calculateLtv(orders: readonly OrderLike[]): LtvSummary {
  let count = 0;
  let totalMinor = 0; // sum in paisa to avoid floating-point drift
  let lastMs: number | null = null;

  for (const order of orders) {
    if (!isCountableOrder(order)) continue;
    count += 1;
    totalMinor += Math.round(getOrderAmount(order) * 100);

    const at = Date.parse(order.confirmed_at ?? order.created_at ?? "");
    if (Number.isFinite(at) && (lastMs === null || at > lastMs)) lastMs = at;
  }

  return {
    total_orders: count,
    total_ltv: totalMinor / 100,
    ltv_stage: getLtvStage(count),
    average_order_value: count > 0 ? Math.round(totalMinor / count) / 100 : 0,
    last_order_at: lastMs !== null ? new Date(lastMs).toISOString() : null,
  };
}

/* -------------------------------------------------------------------------- */
/*  Repeat follow-up dates                                                    */
/* -------------------------------------------------------------------------- */

export const DEFAULT_REPEAT_INTERVALS_DAYS = [15, 30] as const;

export type RepeatFollowUp = {
  days: number;
  scheduled_at: string; // ISO string, ready for follow_ups.scheduled_at
  label: string;
};

export type RepeatFollowUpOptions = {
  /** Date the repeat cycle starts from (usually the order confirmation time). Defaults to now. */
  baseDate?: Date | string | number;
  /** Day offsets. Defaults to [15, 30]. */
  intervalsDays?: readonly number[];
  /** Pin the time of day (0-23, Asia/Dhaka) instead of keeping the base time. */
  atHourDhaka?: number;
  /** Drop dates that are already in the past. Default false. */
  skipPast?: boolean;
  /** "Now" used for skipPast. Defaults to the current time. */
  now?: Date | number;
};

const DAY_MS = 86_400_000;
const DHAKA_OFFSET_MS = 6 * 3_600_000; // Asia/Dhaka is UTC+6 with no daylight saving

/** base + N days, optionally pinned to an hour of the day in Asia/Dhaka. Null if the input is invalid. */
export function getRepeatFollowUpDate(
  baseDate: Date | string | number,
  days: number,
  options: { atHourDhaka?: number } = {}
): Date | null {
  const base = baseDate instanceof Date ? baseDate.getTime() : new Date(baseDate).getTime();
  if (!Number.isFinite(base) || !Number.isFinite(days) || days <= 0) return null;

  const target = new Date(base + days * DAY_MS);

  if (options.atHourDhaka !== undefined) {
    const hour = Math.min(23, Math.max(0, Math.floor(options.atHourDhaka)));
    const dhaka = new Date(target.getTime() + DHAKA_OFFSET_MS);
    dhaka.setUTCHours(hour, 0, 0, 0);
    return new Date(dhaka.getTime() - DHAKA_OFFSET_MS);
  }
  return target;
}

/** Next repeat follow-up dates (default: +15 and +30 days), sorted ascending. */
export function getNextRepeatFollowUps(options: RepeatFollowUpOptions = {}): RepeatFollowUp[] {
  const base = options.baseDate ?? Date.now();
  const intervals = Array.from(new Set(options.intervalsDays ?? DEFAULT_REPEAT_INTERVALS_DAYS));
  const nowMs = options.now instanceof Date ? options.now.getTime() : (options.now ?? Date.now());

  const result: RepeatFollowUp[] = [];
  for (const days of intervals) {
    const date = getRepeatFollowUpDate(base, days, { atHourDhaka: options.atHourDhaka });
    if (!date) continue;
    if (options.skipPast && date.getTime() <= nowMs) continue;
    result.push({ days, scheduled_at: date.toISOString(), label: `Repeat follow-up (+${days} days)` });
  }
  return result.sort((a, b) => a.days - b.days);
}

/* -------------------------------------------------------------------------- */
/*  Persist to the lead                                                       */
/* -------------------------------------------------------------------------- */

export type SyncLeadLtvResult =
  | { ok: true; summary: LtvSummary }
  | { ok: false; error: string };

/**
 * Recalculates LTV from the lead's orders and saves total_orders, total_ltv and ltv_stage on the lead.
 * The database trigger already does this on every order change; this call returns the numbers for the UI.
 */
export async function syncLeadLtv(
  params: { businessId: string; leadId: string },
  client: SupabaseClient = supabase
): Promise<SyncLeadLtvResult> {
  try {
    const { data, error } = await client
      .from("orders")
      .select("order_status,amount,total_amount,confirmed_at,created_at")
      .eq("business_id", params.businessId)
      .eq("lead_id", params.leadId);
    if (error) return { ok: false, error: error.message };

    const summary = calculateLtv((data ?? []) as OrderLike[]);

    const { error: updateError } = await client
      .from("leads")
      .update({
        total_orders: summary.total_orders,
        total_ltv: summary.total_ltv,
        ltv_stage: summary.ltv_stage,
      })
      .eq("id", params.leadId)
      .eq("business_id", params.businessId);
    if (updateError) return { ok: false, error: updateError.message };

    return { ok: true, summary };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Unexpected error." };
  }
}
