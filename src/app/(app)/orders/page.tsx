"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CourierHistoryBadge } from "@/components/CourierHistoryBadge";
import { useBusiness } from "@/components/BusinessProvider";
import { callApi } from "@/lib/api-client";
import { toAmount } from "@/lib/ltv-helper";
import { supabase } from "@/lib/supabase";

type OrderRow = {
  id: string;
  business_id: string;
  lead_id: string | null;
  order_number: string | null;
  external_order_id: string | null;
  customer_name: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  items_summary: string | null;
  amount: number | string | null;
  total_amount: number | string | null;
  order_status: string | null;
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
  total_ltv?: number | string | null;
  ltv_stage?: string | null;
  courier_total?: number | null;
  courier_delivered?: number | null;
  courier_cancelled?: number | null;
};

const STAGE_LABELS: Record<string, string> = {
  new_buyer: "New buyer",
  "1st_order": "1st order",
  "2nd_order": "2nd order",
  "3rd_order": "3rd order",
  vip_repeat: "VIP",
};

function orderAmount(order: OrderRow): number {
  return toAmount(order.total_amount) || toAmount(order.amount);
}

export default function OrdersPage() {
  const { business } = useBusiness();
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [leadsById, setLeadsById] = useState<Record<string, LeadRow>>({});
  const [statusFilter, setStatusFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [customerName, setCustomerName] = useState("");
  const [phone, setPhone] = useState("");
  const [product, setProduct] = useState("");
  const [amount, setAmount] = useState("");
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const { data: orderRows, error } = await supabase
        .from("orders")
        .select("*")
        .eq("business_id", business.id)
        .order("created_at", { ascending: false })
        .limit(500);

      if (error) {
        setBanner({ ok: false, text: error.message });
        return;
      }

      const list = (orderRows ?? []) as OrderRow[];
      setOrders(list);

      const leadIds = Array.from(
        new Set(list.map((o) => o.lead_id).filter((id): id is string => Boolean(id)))
      );

      if (leadIds.length > 0) {
        const { data: leadRows } = await supabase
          .from("leads")
          .select("*")
          .eq("business_id", business.id)
          .in("id", leadIds);
        const map: Record<string, LeadRow> = {};
        for (const row of (leadRows ?? []) as LeadRow[]) map[row.id] = row;
        setLeadsById(map);
      } else {
        setLeadsById({});
      }
    } finally {
      setLoading(false);
    }
  }, [business.id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleCreateOrder(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setBanner(null);
    try {
      const res = await callApi<{ ok: boolean; leadCreated?: boolean }>("/api/orders", {
        body: {
          businessId: business.id,
          customerName,
          phone,
          itemsSummary: product,
          total_amount: Number(amount),
        },
      });
      if (!res.ok) {
        setBanner({ ok: false, text: res.error ?? "Could not create order." });
        return;
      }
      setCustomerName("");
      setPhone("");
      setProduct("");
      setAmount("");
      setBanner({
        ok: true,
        text: res.data?.leadCreated
          ? "Order added and a new customer was created."
          : "Order added to the existing customer (same phone number matched).",
      });
      await loadData();
    } finally {
      setCreating(false);
    }
  }

  async function handleConfirmOrder(orderId: string) {
    setConfirmingId(orderId);
    setBanner(null);
    try {
      const res = await callApi<{ ok: boolean; message?: string }>(`/api/orders/${orderId}/confirm`, {
        body: { businessId: business.id },
      });
      if (!res.ok) {
        setBanner({ ok: false, text: res.error ?? "Could not confirm order." });
        return;
      }
      setBanner({ ok: true, text: res.data?.message ?? "Order confirmed." });
      await loadData();
    } finally {
      setConfirmingId(null);
    }
  }

  const visibleOrders =
    statusFilter === "all" ? orders : orders.filter((o) => (o.order_status ?? "") === statusFilter);

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Orders & Confirmed CAPI</h1>
          <p className="text-sm text-slate-500">
            Business: <span className="font-medium text-slate-700">{business.name}</span> · Confirm orders to
            update customer LTV, the pipeline and (if enabled) Meta Purchase CAPI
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
          <option value="completed">Completed</option>
          <option value="cancelled">Cancelled</option>
          <option value="abandoned">Abandoned</option>
        </select>
      </div>

      {banner ? (
        <div
          role={banner.ok ? "status" : "alert"}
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
        className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-5"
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
          type="text"
          placeholder="Product (optional)"
          value={product}
          onChange={(e) => setProduct(e.target.value)}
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
          disabled={creating}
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
            const status = (order.order_status ?? "").toLowerCase();
            const isConfirmed = status === "confirmed" || status === "completed";
            const isCancelled = status === "cancelled";

            // The order itself is the source of truth; the customer record is only a fallback.
            const displayName = order.customer_name?.trim() || lead?.name || "Customer";
            const displayPhone = order.phone?.trim() || lead?.phone || null;
            const reference = order.order_number || order.external_order_id;

            return (
              <div
                key={order.id}
                className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-900">{displayName}</span>
                    {reference ? <span className="text-xs text-slate-400">#{reference}</span> : null}
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                      {status || "unknown"}
                    </span>
                    <span className="text-sm font-semibold text-slate-800">
                      {order.currency || "BDT"} {orderAmount(order).toLocaleString()}
                    </span>
                    {order.capi_sent ? (
                      <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                        CAPI Sent
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                    <span>Phone: {displayPhone || "—"}</span>
                    <span>Product: {order.items_summary || "—"}</span>
                    {order.address ? <span>Address: {order.address}</span> : null}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                    <span>Orders: {lead?.total_orders ?? 0}</span>
                    <span>LTV: BDT {toAmount(lead?.total_ltv).toLocaleString()}</span>
                    {lead?.ltv_stage && lead.ltv_stage !== "new_buyer" ? (
                      <span>Stage: {STAGE_LABELS[lead.ltv_stage] ?? lead.ltv_stage}</span>
                    ) : null}
                  </div>
                  <CourierHistoryBadge
                    businessId={business.id}
                    phone={displayPhone}
                    history={{
                      courier_total: lead?.courier_total,
                      courier_delivered: lead?.courier_delivered,
                      courier_cancelled: lead?.courier_cancelled,
                    }}
                    compact
                  />
                </div>

                <div className="flex items-center gap-2 sm:shrink-0">
                  {isConfirmed ? (
                    <span className="text-xs font-medium text-emerald-700">Confirmed</span>
                  ) : isCancelled ? (
                    <span className="text-xs font-medium text-slate-500">Cancelled</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleConfirmOrder(order.id)}
                      disabled={confirmingId !== null}
                      className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      {confirmingId === order.id ? "Confirming..." : "Confirm & CAPI"}
                    </button>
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
