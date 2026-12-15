"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CourierHistoryBadge } from "@/components/CourierHistoryBadge";
import { supabase } from "@/lib/supabase";

type OrderRecord = {
  id: string;
  business_id: string;
  lead_id: string | null;
  status: string;
  total_amount: number | string;
  currency: string | null;
  capi_sent: boolean | null;
  created_at: string;
};

type LeadRecord = {
  id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  source: string | null;
  total_orders?: number | null;
  ltv_amount?: number | string | null;
  courier_total?: number | null;
  courier_delivered?: number | null;
  courier_cancelled?: number | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export default function AbandonedOrdersPage() {
  const [businessId, setBusinessId] = useState<string>("");
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [leadsById, setLeadsById] = useState<Record<string, LeadRecord>>({});
  const [loading, setLoading] = useState<boolean>(true);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const loadAbandonedOrders = useCallback(async (targetBusinessId?: string) => {
    setLoading(true);
    setMessage(null);
    try {
      let resolvedBusinessId = targetBusinessId?.trim() || "";

      if (!resolvedBusinessId) {
        const { data: bizRows, error: bizError } = await supabase
          .from("businesses")
          .select("id")
          .limit(1);

        if (bizError) {
          setMessage({ type: "err", text: bizError.message });
          setLoading(false);
          return;
        }
        if (bizRows && bizRows.length > 0 && typeof bizRows[0].id === "string") {
          resolvedBusinessId = bizRows[0].id;
        }
      }

      if (!resolvedBusinessId) {
        setLoading(false);
        return;
      }

      setBusinessId(resolvedBusinessId);

      const { data: orderRows, error: orderError } = await supabase
        .from("orders")
        .select("*")
        .eq("business_id", resolvedBusinessId)
        .in("status", ["abandoned", "partial"])
        .order("created_at", { ascending: false });

      if (orderError) {
        setMessage({ type: "err", text: orderError.message });
        setLoading(false);
        return;
      }

      const list = Array.isArray(orderRows) ? (orderRows as OrderRecord[]) : [];
      setOrders(list);

      const leadIds = Array.from(
        new Set(
          list
            .map((o) => o.lead_id)
            .filter((id): id is string => typeof id === "string" && id.length > 0)
        )
      );

      if (leadIds.length > 0) {
        const { data: leadRows } = await supabase
          .from("leads")
          .select("*")
          .in("id", leadIds);

        const map: Record<string, LeadRecord> = {};
        if (Array.isArray(leadRows)) {
          for (const row of leadRows) {
            if (isRecord(row) && typeof row.id === "string") {
              map[row.id] = row as LeadRecord;
            }
          }
        }
        setLeadsById(map);
      } else {
        setLeadsById({});
      }
    } catch (err) {
      setMessage({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to load abandoned orders.",
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAbandonedOrders();
  }, [loadAbandonedOrders]);

  async function handleRecoverConfirm(orderId: string) {
    setConfirmingId(orderId);
    setMessage(null);
    try {
      const res = await fetch(`/api/orders/${orderId}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setMessage({
          type: "err",
          text: typeof data?.error === "string" ? data.error : "Could not confirm order.",
        });
      } else {
        setOrders((prev) => prev.filter((item) => item.id !== orderId));
        setMessage({
          type: "ok",
          text: "Order confirmed, LTV updated, and CAPI processed.",
        });
      }
    } catch {
      setMessage({ type: "err", text: "Network error confirming order." });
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
            Customers who entered checkout details without completing the order
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAbandonedOrders(businessId)}
          disabled={loading}
          className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          {loading ? "Refreshing..." : "Refresh List"}
        </button>
      </div>

      {message ? (
        <div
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
            const phone = lead?.phone ?? null;
            const callHref = phone ? `tel:${phone.replace(/[^+\d]/g, "")}` : undefined;
            const digitsOnly = phone ? phone.replace(/\D/g, "") : "";
            const waNumber = digitsOnly.startsWith("01")
              ? `88${digitsOnly}`
              : digitsOnly || undefined;
            const waHref = waNumber ? `https://wa.me/${waNumber}` : undefined;

            return (
              <div
                key={order.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-semibold text-slate-900">
                      {lead?.name || "Unnamed Customer"}
                    </span>
                    <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700">
                      {order.status}
                    </span>
                    <span className="text-sm font-medium text-slate-700">
                      {order.currency || "BDT"} {Number(order.total_amount || 0).toLocaleString()}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                    <span>Phone: {phone || "Not provided"}</span>
                    <span>
                      Created:{" "}
                      {order.created_at
                        ? new Date(order.created_at).toLocaleString()
                        : "Just now"}
                    </span>
                    {typeof lead?.total_orders === "number" ? (
                      <span>Past Orders: {lead.total_orders}</span>
                    ) : null}
                  </div>

                  {lead?.notes ? (
                    <p className="text-xs text-slate-500">{lead.notes}</p>
                  ) : null}

                  <CourierHistoryBadge
                    businessId={businessId}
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
                    disabled={confirmingId === order.id}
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
