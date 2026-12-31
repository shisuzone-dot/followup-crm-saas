"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CourierHistoryBadge } from "@/components/CourierHistoryBadge";
import { useBusiness } from "@/components/BusinessProvider";
import { toAmount } from "@/lib/ltv-helper";
import { supabase } from "@/lib/supabase";

type LeadItem = {
  id: string;
  name: string | null;
  phone: string | null;
  total_orders?: number | null;
  total_ltv?: number | string | null;
  ltv_stage?: string | null;
  courier_total?: number | null;
  courier_delivered?: number | null;
  courier_cancelled?: number | null;
};

type StageKey = "first_time" | "repeat_2" | "repeat_3" | "vip";
type StageFilter = "all" | StageKey;

const STAGE_LABELS: Record<StageKey, string> = {
  first_time: "1st Order",
  repeat_2: "2nd Order",
  repeat_3: "3rd Order",
  vip: "VIP",
};

function stageKeyOf(lead: LeadItem): StageKey {
  const stage = (lead.ltv_stage ?? "").toLowerCase();
  const orders = Math.max(0, Number(lead.total_orders ?? 0));
  if (stage === "vip_repeat" || orders >= 4) return "vip";
  if (stage === "3rd_order" || orders === 3) return "repeat_3";
  if (stage === "2nd_order" || orders === 2) return "repeat_2";
  return "first_time";
}

export default function LtvFunnelPage() {
  const { business } = useBusiness();
  const [leads, setLeads] = useState<LeadItem[]>([]);
  const [stageFilter, setStageFilter] = useState<StageFilter>("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLeads = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error: queryError } = await supabase
        .from("leads")
        .select("*")
        .eq("business_id", business.id)
        .gt("total_orders", 0)
        .order("total_ltv", { ascending: false });

      if (queryError) {
        setError(queryError.message);
        return;
      }
      setError(null);
      setLeads((data ?? []) as LeadItem[]);
    } finally {
      setLoading(false);
    }
  }, [business.id]);

  useEffect(() => {
    void loadLeads();
  }, [loadLeads]);

  const enriched = useMemo(
    () =>
      leads.map((lead) => ({
        lead,
        ordersCount: Math.max(0, Number(lead.total_orders ?? 0)),
        ltv: toAmount(lead.total_ltv),
        stageKey: stageKeyOf(lead),
      })),
    [leads]
  );

  const counts = useMemo(() => {
    const map: Record<StageKey, number> = { first_time: 0, repeat_2: 0, repeat_3: 0, vip: 0 };
    for (const item of enriched) map[item.stageKey] += 1;
    return map;
  }, [enriched]);

  const filtered = useMemo(
    () => (stageFilter === "all" ? enriched : enriched.filter((item) => item.stageKey === stageFilter)),
    [enriched, stageFilter]
  );

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">LTV & Repeat Purchase Funnel</h1>
        <p className="text-sm text-slate-500">
          Business: <span className="font-medium text-slate-700">{business.name}</span> · first-time buyers vs.
          repeat customers and lifetime value
        </p>
      </div>

      {error ? (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(["first_time", "repeat_2", "repeat_3", "vip"] as const).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setStageFilter((prev) => (prev === key ? "all" : key))}
            className={`rounded-xl border p-4 text-left transition ${
              stageFilter === key
                ? "border-slate-900 bg-slate-900 text-white"
                : "border-slate-200 bg-white text-slate-900 hover:bg-slate-50"
            }`}
          >
            <div className="text-xs opacity-75">{STAGE_LABELS[key]}</div>
            <div className="mt-1 text-2xl font-semibold">{counts[key]}</div>
          </button>
        ))}
      </div>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          Loading LTV funnel...
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          No customers in this funnel stage yet. Customers appear here after their first order is confirmed.
        </div>
      ) : (
        <div className="grid gap-3">
          {filtered.map(({ lead, ordersCount, ltv, stageKey }) => (
            <div
              key={lead.id}
              className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center"
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-900">{lead.name || "Customer"}</span>
                  <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
                    {STAGE_LABELS[stageKey]}
                  </span>
                  <span className="text-sm font-semibold text-slate-800">LTV: BDT {ltv.toLocaleString()}</span>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                  <span>Phone: {lead.phone || "—"}</span>
                  <span>Confirmed Orders: {ordersCount}</span>
                </div>
                <CourierHistoryBadge
                  businessId={business.id}
                  phone={lead.phone}
                  history={{
                    courier_total: lead.courier_total,
                    courier_delivered: lead.courier_delivered,
                    courier_cancelled: lead.courier_cancelled,
                  }}
                  compact
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
