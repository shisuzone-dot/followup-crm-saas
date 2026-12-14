"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, Clock, Loader2, Phone, RefreshCw, ShieldCheck, Users } from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { Business } from "@/lib/types";
import { useBusiness } from "@/components/BusinessProvider";
import { alertClass, button, cardClass, cn, inputClass } from "@/lib/ui";

type SubscriptionStatusValue = "trial" | "active" | "expired" | "paused";

function getRemainingDays(trialEndsAt: string | null | undefined): number | null {
  if (!trialEndsAt) return null;
  const endMs = new Date(trialEndsAt).getTime();
  if (Number.isNaN(endMs)) return null;
  return Math.ceil((endMs - Date.now()) / (1000 * 60 * 60 * 24));
}

function formatDateShort(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function getStatusBadgeStyle(status: string): string {
  const s = status.toLowerCase();
  if (s === "active") {
    return "inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700 ring-1 ring-inset ring-emerald-600/20";
  }
  if (s === "trial") {
    return "inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-bold text-amber-800 ring-1 ring-inset ring-amber-600/20";
  }
  return "inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-700 ring-1 ring-inset ring-slate-500/20";
}

export default function SaasAdminPage() {
  const { business } = useBusiness();
  const [rows, setRows] = useState<Business[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | SubscriptionStatusValue>("all");

  const loadBusinesses = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: fetchErr } = await supabase
      .from("businesses")
      .select("*")
      .order("created_at", { ascending: false });

    if (fetchErr) {
      setError(fetchErr.message);
      setRows([]);
    } else {
      setRows((data ?? []) as Business[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadBusinesses();
  }, [loadBusinesses, business.id]);

  const filteredRows = useMemo(() => {
    return rows.filter((b) => {
      const st = (b.subscription_status || "trial").toLowerCase();
      if (statusFilter !== "all" && st !== statusFilter) return false;
      if (!search.trim()) return true;
      const q = search.trim().toLowerCase();
      return (
        b.name.toLowerCase().includes(q) ||
        (b.owner_whatsapp ?? "").toLowerCase().includes(q) ||
        (b.plan_name ?? "").toLowerCase().includes(q)
      );
    });
  }, [rows, search, statusFilter]);

  const stats = useMemo(() => {
    let total = rows.length;
    let activeCount = 0;
    let trialCount = 0;
    let expiringSoon = 0;

    for (const r of rows) {
      const st = (r.subscription_status || "trial").toLowerCase();
      if (st === "active") activeCount += 1;
      if (st === "trial") {
        trialCount += 1;
        const rem = getRemainingDays(r.trial_ends_at);
        if (rem !== null && rem <= 5) expiringSoon += 1;
      }
    }
    return { total, activeCount, trialCount, expiringSoon };
  }, [rows]);

  async function handleUpdateSubscription(
    bizId: string,
    nextStatus: SubscriptionStatusValue,
    nextPlan: string
  ) {
    setSavingId(bizId);
    setError(null);

    const extra: Record<string, unknown> = {
      subscription_status: nextStatus,
      plan_name: nextPlan,
    };

    if (nextStatus === "trial") {
      extra.trial_ends_at = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    }

    const { data, error: updErr } = await supabase
      .from("businesses")
      .update(extra)
      .eq("id", bizId)
      .select("*")
      .single();

    if (updErr) {
      setError(updErr.message);
    } else if (data) {
      setRows((prev) => prev.map((item) => (item.id === bizId ? (data as Business) : item)));
    }
    setSavingId(null);
  }

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-700">
            <ShieldCheck className="h-3.5 w-3.5" /> SaaS Owner Panel
          </div>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900">
            Subscriptions &amp; 30-Day Free Trials
          </h1>
          <p className="text-sm text-slate-500">
            Track new signups, WhatsApp contacts, trial expiry, and monthly subscription status.
          </p>
        </div>

        <button
          type="button"
          className={button("secondary", "sm")}
          onClick={() => void loadBusinesses()}
          disabled={loading}
        >
          <RefreshCw className={cn("mr-1.5 h-4 w-4", loading && "animate-spin")} />
          Refresh
        </button>
      </div>

      {error && (
        <div role="alert" className={alertClass("error")}>
          {error}
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className={cn(cardClass, "p-4")}>
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>Total Workspaces</span>
            <Users className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-slate-900">{stats.total}</p>
        </div>

        <div className={cn(cardClass, "p-4")}>
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>30-Day Free Trials</span>
            <Clock className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-slate-900">{stats.trialCount}</p>
        </div>

        <div className={cn(cardClass, "p-4")}>
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>Active Paid</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-slate-900">{stats.activeCount}</p>
        </div>

        <div className={cn(cardClass, "p-4")}>
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>Trial Ending (&le;5d)</span>
            <Clock className="h-4 w-4 text-rose-600" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-slate-900">{stats.expiringSoon}</p>
        </div>
      </div>

      <div className={cn(cardClass, "p-4")}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <input
            type="search"
            className={cn(inputClass, "sm:max-w-xs")}
            placeholder="Search business, WhatsApp, plan..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />

          <div className="flex flex-wrap gap-2">
            {(["all", "trial", "active", "expired", "paused"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                className={button(statusFilter === tab ? "primary" : "secondary", "sm")}
                onClick={() => setStatusFilter(tab)}
              >
                {tab === "all" ? "All" : tab.charAt(0).toUpperCase() + tab.slice(1)}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-12 text-slate-500">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        ) : filteredRows.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-500">No matching businesses found.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-bold uppercase text-slate-500">
                  <th className="py-3 pr-4">Business</th>
                  <th className="py-3 pr-4">WhatsApp</th>
                  <th className="py-3 pr-4">Plan</th>
                  <th className="py-3 pr-4">Trial End</th>
                  <th className="py-3 pr-4">Status</th>
                  <th className="py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.map((item) => {
                  const st = (item.subscription_status || "trial") as SubscriptionStatusValue;
                  const remDays = getRemainingDays(item.trial_ends_at);
                  const isBusy = savingId === item.id;
                  const cleanPhone = (item.owner_whatsapp || "").replace(/\D/g, "");

                  return (
                    <tr key={item.id} className="align-middle">
                      <td className="py-3 pr-4">
                        <p className="font-bold text-slate-900">{item.name}</p>
                        <p className="text-xs text-slate-400">Joined {formatDateShort(item.created_at)}</p>
                      </td>

                      <td className="py-3 pr-4">
                        {item.owner_whatsapp ? (
                          <a
                            href={`https://wa.me/${cleanPhone}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 hover:underline"
                          >
                            <Phone className="h-3.5 w-3.5" />
                            {item.owner_whatsapp}
                          </a>
                        ) : (
                          <span className="text-xs text-slate-400">Not set</span>
                        )}
                      </td>

                      <td className="py-3 pr-4">
                        <span className="font-medium text-slate-700">
                          {item.plan_name || "30-Day Free Trial"}
                        </span>
                      </td>

                      <td className="py-3 pr-4">
                        <p className="text-slate-700">{formatDateShort(item.trial_ends_at)}</p>
                        {st === "trial" && remDays !== null && (
                          <p
                            className={cn(
                              "text-xs font-semibold",
                              remDays <= 5 ? "text-rose-600" : "text-amber-700"
                            )}
                          >
                            {remDays > 0 ? `${remDays} days left` : "Trial ended"}
                          </p>
                        )}
                      </td>

                      <td className="py-3 pr-4">
                        <span className={getStatusBadgeStyle(st)}>{st}</span>
                      </td>

                      <td className="py-3 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy || st === "active"}
                            className={button("primary", "sm")}
                            onClick={() =>
                              void handleUpdateSubscription(item.id, "active", "Monthly Pro")
                            }
                          >
                            Activate Pro
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            className={button("secondary", "sm")}
                            onClick={() =>
                              void handleUpdateSubscription(item.id, "trial", "30-Day Free Trial")
                            }
                          >
                            Reset 30d Trial
                          </button>
                          <button
                            type="button"
                            disabled={isBusy || st === "expired"}
                            className={button("ghost", "sm")}
                            onClick={() =>
                              void handleUpdateSubscription(item.id, "expired", item.plan_name || "Expired")
                            }
                          >
                            Expire
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
