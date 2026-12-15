"use client";

import React, { useState } from "react";
import {
  summarizeCourierHistory,
  type CourierHistory,
  type CourierSummary,
} from "@/lib/courier-checker";

type CourierHistoryBadgeProps = {
  businessId?: string;
  phone?: string | null;
  history?: CourierHistory | null;
  initialSummary?: CourierSummary | null;
  compact?: boolean;
};

function badgeClasses(reliability: CourierSummary["reliability"]): string {
  switch (reliability) {
    case "safe":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "moderate":
      return "bg-amber-50 text-amber-700 border-amber-200";
    case "high_risk":
      return "bg-rose-50 text-rose-700 border-rose-200";
    case "new_buyer":
    default:
      return "bg-slate-100 text-slate-700 border-slate-200";
  }
}

export function CourierHistoryBadge({
  businessId,
  phone,
  history,
  initialSummary,
  compact = false,
}: CourierHistoryBadgeProps) {
  const [summary, setSummary] = useState<CourierSummary>(
    () => initialSummary ?? summarizeCourierHistory(history)
  );
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleRefresh() {
    if (!businessId || !phone) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const params = new URLSearchParams({
        businessId,
        phone,
      });
      const res = await fetch(`/api/courier/history?${params.toString()}`);
      const data = await res.json();
      if (!res.ok || !data?.ok || !data?.summary) {
        setErrorMsg(typeof data?.error === "string" ? data.error : "Could not check courier history.");
      } else {
        setSummary(data.summary as CourierSummary);
      }
    } catch {
      setErrorMsg("Network error checking courier history.");
    } finally {
      setLoading(false);
    }
  }

  const deliveryText =
    summary.delivery_percentage !== null ? `${summary.delivery_percentage}% del` : "No history";
  const cancelText =
    summary.cancel_percentage !== null ? `${summary.cancel_percentage}% ret` : null;

  return (
    <div className="inline-flex flex-col gap-1">
      <div className="inline-flex flex-wrap items-center gap-1.5">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${badgeClasses(
            summary.reliability
          )}`}
          title={summary.message}
        >
          <span>{summary.label}</span>
          <span className="opacity-75">· {deliveryText}</span>
          {cancelText && !compact ? (
            <span className="opacity-75">· {cancelText}</span>
          ) : null}
        </span>

        {businessId && phone ? (
          <button
            type="button"
            onClick={handleRefresh}
            disabled={loading}
            className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
          >
            {loading ? "Checking..." : "Check Courier"}
          </button>
        ) : null}
      </div>

      {!compact ? (
        <p className="text-[11px] text-slate-500">
          {summary.message}
          {summary.in_transit > 0 ? ` (${summary.in_transit} in transit)` : ""}
        </p>
      ) : null}

      {errorMsg ? <p className="text-[11px] text-rose-600">{errorMsg}</p> : null}
    </div>
  );
}

export default CourierHistoryBadge;
