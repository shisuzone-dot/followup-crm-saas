"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CourierHistoryBadge } from "@/components/CourierHistoryBadge";
import { supabase } from "@/lib/supabase";

type OrderRow = {
  id: string;
  business_id: string;
  lead_id: string | null;
  status: string;
  total_amount: number | string;
  currency: string | null;
  confirmed_at: string | null;
  capi_sent: boolean | null;
  capi_sent_at: string | null;
  created_at: string;
};

type LeadRow = {
  id: string;
  name: string | null;
  phone: string | null;
  total_orders?: number | null;
  ltv_amount?: number | string | null;
  courier_total?: number | null;
  courier_delivered?: number | null;
  courier_cancelled?: number | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export default function OrdersPage() {
  const [businessId, setBusinessId] = useState("");
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [leadsById, setLeadsById] = useState<Record<string, LeadRow>>({});
  const [statusFilter, setStatusFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [customerName, setCustomerName] = useState("");
  const [phone, setPhone] = useState("");
  const [amount, setAmount] = useState("");
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);

  const loadData = useCallback(async (bizArg?: string) => {
    setLoading(true);
    try {
      let bizId = bizArg?.trim() || "";
      if (!bizId) {
        const { data: bizRows } = await supabase.from("businesses").select("id").limit(1);
        if (bizRows && bizRows[0] && typeof bizRows[0].id === "string") {
          bizId = bizRows[0].id;
        }
      }
      if (!bizId) {
        setLoading(false);
        return;
      }
      setBusinessId(bizId);

      const { data: orderRows, error } = await supabase
        .from("orders")
        .select("*")
        .eq("business_id", bizId)
        .order("created_at", { ascending: false });

      if (error) {
        setBanner({ ok: false, text: error.message });
        setLoading(false);
        return;
      }

      const list = Array.isArray(orderRows) ? (orderRows as OrderRow[]) : [];
      setOrders(list);

      const leadIds = Array.from(
        new Set(list.map((o) => o.lead_id).filter((id): id is string => Boolean(id)))
      );

      if (leadIds.length > 0) {
        const { data: leadRows } = await supabase.from("leads").select("*").in("id", leadIds);
        const map: Record<string, LeadRow> = {};
        if (Array.isArray(leadRows)) {
          for (const row of leadRows) {
            if (isRecord(row) && typeof row.id === "string") {
              map[row.id] = row as LeadRow;
            }
          }
        }
        setLeadsById(map);
      } else {
        setLeadsById({});
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleCreateOrder(e: React.FormEvent) {
    e.preventDefault();
    if (!businessId) return;
    setCreating(true);
    setBanner(null);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId,
          customerName,
          phone,
          total_amount: Number(amount),
          status: "pending",
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setBanner({ ok: false, text: data?.error || "Could not create order." });
      } else {
        setCustomerName("");
        setPhone("");
        setAmount("");
        setBanner({ ok: true, text: "Order added and lead deduplicated." });
        await loadData(businessId);
      }
    } finally {
      setCreating(false);
    }
  }

  async function handleConfirmOrder(orderId: string) {
    setConfirmingId(orderId);
    setBanner(null);
    try {
      const res = await fetch(`/api/orders/${orderId}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setBanner({ ok: false, text: data?.error || "Could not confirm order." });
      } else {
        setBanner({ ok: true, text: "Confirmed! LTV updated and CAPI processed." });
        await loadData(businessId);
      }
    } finally {
      setConfirmingId(null);
    }
  }

  const visibleOrders =
    statusFilter === "all" ? orders : orders.filter((o) => o.status === statusFilter);

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Orders & Confirmed CAPI</h1>
          <p className="text-sm text-slate-500">
            Confirm orders to update customer LTV and trigger server-side Meta Purchase CAPI
          </p>
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
        >
          <option value="all">All Statuses</option>
          <option value="pending">Pending</option>
          <option value="confirmed">Confirmed</option>
          <option value="abandoned">Abandoned</option>
        </select>
      </div>

      {banner ? (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            banner.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          {banner.text}
        </div>
      ) : null}

      <form
        onSubmit={(e) => void handleCreateOrder(e)}
        className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-4"
      >
        <input
          type="text"
          placeholder="Customer Name"
          value={customerName}
          onChange={(e) => setCustomerName(e.target.value)}
          required
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
        />
        <input
          type="text"
          placeholder="Phone (01XXXXXXXXX)"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          required
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
        />
        <input
          type="number"
          min="1"
          step="any"
          placeholder="Amount (BDT)"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          required
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
        />
        <button
          type="submit"
          disabled={creating || !businessId}
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {creating ? "Saving..." : "Add Order"}
        </button>
      </form>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          Loading orders...
        </div>
      ) : visibleOrders.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          No orders in this filter.
        </div>
      ) : (
        <div className="grid gap-3">
          {visibleOrders.map((order) => {
            const lead = order.lead_id ? leadsById[order.lead_id] : undefined;
            const isConfirmed = order.status === "confirmed" || order.status === "completed";

            return (
              <div
                key={order.id}
                className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-900">
                      {lead?.name || "Customer"}
                    </span>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                      {order.status}
                    </span>
                    <span className="text-sm font-semibold text-slate-800">
                      {order.currency || "BDT"} {Number(order.total_amount || 0).toLocaleString()}
                    </span>
                    {order.capi_sent ? (
                      <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                        CAPI Sent
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                    <span>Phone: {lead?.phone || "—"}</span>
                    <span>Orders: {lead?.total_orders ?? 0}</span>
                    <span>LTV: BDT {Number(lead?.ltv_amount || 0).toLocaleString()}</span>
                  </div>
                  <CourierHistoryBadge
                    businessId={businessId}
                    phone={lead?.phone}
                    history={{
                      courier_total: lead?.courier_total,
                      courier_delivered: lead?.courier_delivered,
                      courier_cancelled: lead?.courier_cancelled,
                    }}
                    compact
                  />
                </div>

                <div className="flex items-center gap-2 sm:shrink-0">
                  {!isConfirmed ? (
                    <button
                      type="button"
                      onClick={() => void handleConfirmOrder(order.id)}
                      disabled={confirmingId === order.id}
                      className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      {confirmingId === order.id ? "Confirming..." : "Confirm & CAPI"}
                    </button>
                  ) : (
                    <span className="text-xs font-medium text-emerald-700">Confirmed</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
