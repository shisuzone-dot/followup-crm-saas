"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CourierHistoryBadge } from "@/components/CourierHistoryBadge";
import { useBusiness } from "@/components/BusinessProvider";
import { callApi } from "@/lib/api-client";
import { toAmount } from "@/lib/ltv-helper";
import { supabase } from "@/lib/supabase";
import { toWhatsAppNumber } from "@/lib/utils";

type OrderRecord = {
  id: string;
  business_id: string;
  lead_id: string | null;
  customer_name: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  items_summary: string | null;
  order_status: string | null;
  amount: number | string | null;
  total_amount: number | string | null;
  currency: string | null;
  created_at: string;
};

type LeadRecord = {
  id: string;
  name: string | null;
  phone: string | null;
  notes: string | null;
  total_orders?: number | null;
  courier_total?: number | null;
  courier_delivered?: number | null;
  courier_cancelled?: number | null;
};

export default function AbandonedOrdersPage() {
  const { business } = useBusiness();
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [leadsById, setLeadsById] = useState<Record<string, LeadRecord>>({});
  const [loading, setLoading] = useState<boolean>(true);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const loadAbandonedOrders = useCallback(async () => {
    setLoading(true);
    try {
      const { data: orderRows, error: orderError } = await supabase
        .from("orders")
        .select("*")
        .eq("business_id", business.id)
        .in("order_status", ["abandoned", "partial"])
        .order("created_at", { ascending: false });

      if (orderError) {
        setMessage({ type: "err", text: orderError.message });
        return;
      }

      const list = (orderRows ?? []) as OrderRecord[];
      setOrders(list);

      const leadIds = Array.from(
        new Set(list.map((o) => o.lead_id).filter((id): id is string => typeof id === "string" && id.length > 0))
      );

      if (leadIds.length > 0) {
        const { data: leadRows } = await supabase
          .from("leads")
          .select("*")
          .eq("business_id", business.id)
          .in("id", leadIds);
        const map: Record<string, LeadRecord> = {};
        for (const row of (leadRows ?? []) as LeadRecord[]) map[row.id] = row;
        setLeadsById(map);
      } else {
        setLeadsById({});
      }
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "Failed to load abandoned orders." });
    } finally {
      setLoading(false);
    }
  }, [business.id]);

  useEffect(() => {
    void loadAbandonedOrders();
  }, [loadAbandonedOrders]);

  async function handleRecoverConfirm(orderId: string) {
    setConfirmingId(orderId);
    setMessage(null);
    try {
      const res = await callApi<{ ok: boolean; message?: string }>(`/api/orders/${orderId}/confirm`, {
        body: { businessId: business.id },
      });
      if (!res.ok) {
        setMessage({ type: "err", text: res.error ?? "Could not confirm order." });
        return;
      }
      setOrders((prev) => prev.filter((item) => item.id !== orderId));
      setMessage({ type: "ok", text: res.data?.message ?? "Order confirmed." });
    } finally {
      setConfirmingId(null);
    }
  }

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Abandoned & Partial Orders</h1>
          <p className="text-sm text-slate-500">
            Business: <span className="font-medium text-slate-700">{business.name}</span> · customers who entered
            checkout details without completing the order
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAbandonedOrders()}
          disabled={loading}
          className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          {loading ? "Refreshing..." : "Refresh List"}
        </button>
      </div>

      {message ? (
        <div
          role={message.type === "ok" ? "status" : "alert"}
          className={`rounded-lg border px-4 py-3 text-sm ${
            message.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          {message.text}
        </div>
      ) : null}

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          Loading abandoned orders...
        </div>
      ) : orders.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          No abandoned or partial orders found right now.
        </div>
      ) : (
        <div className="grid gap-4">
          {orders.map((order) => {
            const lead = order.lead_id ? leadsById[order.lead_id] : undefined;
            const name = order.customer_name?.trim() || lead?.name || "Unnamed Customer";
            const phone = order.phone?.trim() || lead?.phone || null;
            const callHref = phone ? `tel:${phone.replace(/[^+\d]/g, "")}` : undefined;
            const waNumber = phone ? toWhatsAppNumber(phone) : "";
            const waHref = waNumber ? `https://wa.me/${waNumber}` : undefined;
            const amount = toAmount(order.total_amount) || toAmount(order.amount);

            return (
              <div
                key={order.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-semibold text-slate-900">{name}</span>
                    <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700">
                      {order.order_status}
                    </span>
                    <span className="text-sm font-medium text-slate-700">
                      {order.currency || "BDT"} {amount.toLocaleString()}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                    <span>Phone: {phone || "Not provided"}</span>
                    <span>Product: {order.items_summary || "—"}</span>
                    <span>
                      Created: {order.created_at ? new Date(order.created_at).toLocaleString() : "Just now"}
                    </span>
                    {typeof lead?.total_orders === "number" ? <span>Past Orders: {lead.total_orders}</span> : null}
                  </div>

                  {order.address ? <p className="text-xs text-slate-500">Address: {order.address}</p> : null}
                  {lead?.notes ? <p className="text-xs text-slate-500">{lead.notes}</p> : null}

                  <CourierHistoryBadge
                    businessId={business.id}
                    phone={phone}
                    history={{
                      courier_total: lead?.courier_total,
                      courier_delivered: lead?.courier_delivered,
                      courier_cancelled: lead?.courier_cancelled,
                    }}
                    compact
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                  {callHref ? (
                    <a
                      href={callHref}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Call
                    </a>
                  ) : null}
                  {waHref ? (
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                    >
                      WhatsApp
                    </a>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => void handleRecoverConfirm(order.id)}
                    disabled={confirmingId !== null}
                    className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    {confirmingId === order.id ? "Confirming..." : "Confirm & CAPI"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
