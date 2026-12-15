export type BuyerReliability = "safe" | "moderate" | "high_risk" | "new_buyer";

export type CourierHistory = {
  courier_total?: number | null;
  courier_delivered?: number | null;
  courier_cancelled?: number | null;
};

export type CourierThresholds = {
  /** Delivery % at or above this is "safe". */
  safeMinPercent: number;
  /** Delivery % at or above this (but below safe) is "moderate". Below it is "high_risk". */
  moderateMinPercent: number;
};

export const DEFAULT_COURIER_THRESHOLDS: CourierThresholds = {
  safeMinPercent: 85,
  moderateMinPercent: 60,
};

export type CourierSummary = {
  reliability: BuyerReliability;
  /** delivered / total, 0-100 with one decimal. Null when there is no courier history. */
  delivery_percentage: number | null;
  /** cancelled or returned / total, 0-100 with one decimal. Null when there is no courier history. */
  cancel_percentage: number | null;
  total: number;
  delivered: number;
  cancelled: number;
  /** Parcels that are neither delivered nor cancelled yet. */
  in_transit: number;
  label: string;
  message: string;
};

const LABELS: Record<BuyerReliability, string> = {
  safe: "Safe buyer",
  moderate: "Moderate risk",
  high_risk: "High risk",
  new_buyer: "New buyer",
};

function toCount(value: number | null | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Computes the delivered vs. cancelled/returned ratio and classifies the buyer. */
export function summarizeCourierHistory(
  history: CourierHistory | null | undefined,
  thresholds: CourierThresholds = DEFAULT_COURIER_THRESHOLDS
): CourierSummary {
  const delivered = toCount(history?.courier_delivered);
  const cancelled = toCount(history?.courier_cancelled);
  // If the stored total is lower than delivered + cancelled, the sum is the more reliable figure.
  const total = Math.max(toCount(history?.courier_total), delivered + cancelled);
  const inTransit = total - delivered - cancelled;

  // No parcels, or none finished yet: there is no outcome to judge.
  if (total === 0 || delivered + cancelled === 0) {
    return {
      reliability: "new_buyer",
      delivery_percentage: null,
      cancel_percentage: null,
      total,
      delivered,
      cancelled,
      in_transit: inTransit,
      label: LABELS.new_buyer,
      message:
        total === 0 ? "No courier history found for this number." : "No completed parcels yet, so nothing to judge.",
    };
  }

  const deliveryRatio = (delivered / total) * 100;
  const cancelRatio = (cancelled / total) * 100;

  let reliability: BuyerReliability;
  if (deliveryRatio >= thresholds.safeMinPercent) reliability = "safe";
  else if (deliveryRatio >= thresholds.moderateMinPercent) reliability = "moderate";
  else reliability = "high_risk";

  return {
    reliability,
    delivery_percentage: round1(deliveryRatio),
    cancel_percentage: round1(cancelRatio),
    total,
    delivered,
    cancelled,
    in_transit: inTransit,
    label: LABELS[reliability],
    message: `${delivered} of ${total} parcels delivered (${round1(deliveryRatio)}%), ${cancelled} cancelled or returned.`,
  };
}

export function isHighRiskBuyer(
  history: CourierHistory | null | undefined,
  thresholds: CourierThresholds = DEFAULT_COURIER_THRESHOLDS
): boolean {
  return summarizeCourierHistory(history, thresholds).reliability === "high_risk";
}
