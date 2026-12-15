"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CourierHistoryBadge } from "@/components/CourierHistoryBadge";
import { getLtvStage, toAmount } from "@/lib/ltv-helper";
import { supabase } from "@/lib/supabase";

type LeadItem = {
  id: string;
  name: string | null;
  phone: string | null;
  total_orders?: number | null;
  ltv_amount?: number | string | null;
  last_order_at?: string | null;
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

function mapStageToKey(rawStage: unknown, ordersCount: number): StageKey {
  const normalized = typeof rawStage === "string" ? rawStage.trim().toLowerCase() : "";
  if (
    normalized === "vip" ||
    normalized === "vip_10_plus" ||
    normalized === "repeat_vip" ||
    normalized.includes("vip") ||
    normalized.includes("10")
  ) {
    return "vip";
  }
  if (normalized === "repeat_3" || normalized === "third_order" || normalized.includes("3")) {
    return "repeat_3";
  }
  if (normalized === "repeat_2" || normalized === "second_order" || normalized.includes("2")) {
    return "repeat_2";
  }
  if (normalized === "first_time" || normalized === "first_order" || normalized.includes("1st")) {
    return "first_time";
  }

  if (ordersCount >= 4) return "vip";
  if (ordersCount === 3) return "repeat_3";
  if (ordersCount === 2) return "repeat_2";
  return "first_time";
}

export default function LtvFunnelPage() {
  const [businessId, setBusinessId] = useState("");
  const [leads, setLeads] = useState<LeadItem[]>([]);
  const [stageFilter, setStageFilter] = useState<StageFilter>("all");
  const [loading, setLoading] = useState(true);

  const loadLeads = useCallback(async () => {
    setLoading(true);
    try {
      let bizId = "";
      const { data: bizRows } = await supabase.from("businesses").select("id").limit(1);
      if (bizRows && bizRows[0] && typeof bizRows[0].id === "string") {
        bizId = bizRows[0].id;
      }
      if (!bizId) {
        setLoading(false);
        return;
      }
      setBusinessId(bizId);

      const { data } = await supabase
        .from("leads")
        .select("*")
        .eq("business_id", bizId)
        .gt("total_orders", 0);

      setLeads(Array.isArray(data) ? (data as LeadItem[]) : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLeads();
  }, [loadLeads]);

  const enriched = useMemo(() => {
    return leads.map((lead) => {
      const ordersCount = Math.max(0, Number(lead.total_orders ?? 0));
      const ltv = toAmount(lead.ltv_amount ?? 0);
      const rawStage = getLtvStage(ordersCount);
      const stageKey = mapStageToKey(rawStage, ordersCount);
      const stageLabel =
        typeof rawStage === "string" && rawStage.trim() ? rawStage.trim() : STAGE_LABELS[stageKey];
      return { lead, ordersCount, ltv, stageKey, stageLabel };
    });
  }, [leads]);

  const counts = useMemo(() => {
    const map: Record<StageKey, number> = {
      first_time: 0,
      repeat_2: 0,
      repeat_3: 0,
      vip: 0,
    };
    for (const item of enriched) {
      map[item.stageKey] += 1;
    }
    return map;
  }, [enriched]);

  const filtered = useMemo(() => {
    if (stageFilter === "all") return enriched;
    return enriched.filter((item) => item.stageKey === stageFilter);
  }, [enriched, stageFilter]);

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">LTV & Repeat Purchase Funnel</h1>
        <p className="text-sm text-slate-500">
          Track first-time buyers vs. repeat customers and lifetime value
        </p>
      </div>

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
          No customers in this funnel stage yet.
        </div>
      ) : (
        <div className="grid gap-3">
          {filtered.map(({ lead, ordersCount, ltv, stageLabel }) => (
            <div
              key={lead.id}
              className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center"
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-900">{lead.name || "Customer"}</span>
                  <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
                    {stageLabel}
                  </span>
                  <span className="text-sm font-semibold text-slate-800">
                    LTV: BDT {ltv.toLocaleString()}
                  </span>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                  <span>Phone: {lead.phone || "—"}</span>
                  <span>Confirmed Orders: {ordersCount}</span>
                </div>
                <CourierHistoryBadge
                  businessId={businessId}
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
