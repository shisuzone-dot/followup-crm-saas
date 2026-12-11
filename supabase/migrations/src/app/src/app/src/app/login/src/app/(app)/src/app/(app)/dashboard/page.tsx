"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CalendarClock, CheckCircle2, Loader2, PhoneOff, Sparkles, Users } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { formatDateTime } from "@/lib/utils";
import { useBusiness } from "@/components/BusinessProvider";

type LeadLite = { id: string; status: string | null; created_at: string | null };
type PendingLite = { lead_id: string | null; scheduled_at: string };
type ActivityRow = {
  id: string;
  action_type: string;
  description: string;
  actor_name: string | null;
  created_at: string | null;
  leads: { name: string } | { name: string }[] | null;
};

export default function DashboardPage() {
  const { business, actorName } = useBusiness();
  const [leads, setLeads] = useState<LeadLite[]>([]);
  const [pending, setPending] = useState<PendingLite[]>([]);
  const [activity, setActivity] = useState<ActivityRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const [leadsRes, fuRes, actRes] = await Promise.all([
        supabase.from("leads").select("id,status,created_at").eq("business_id", business.id).limit(5000),
        supabase
          .from("follow_ups")
          .select("lead_id,scheduled_at")
          .eq("business_id", business.id)
          .eq("status", "pending")
          .limit(5000),
        supabase
          .from("activity_logs")
          .select("id,action_type,description,actor_name,created_at,leads(name)")
          .eq("business_id", business.id)
          .order("created_at", { ascending: false })
          .limit(10),
      ]);
      if (cancelled) return;

      const firstError = leadsRes.error ?? fuRes.error ?? actRes.error;
      if (firstError) {
        setError(firstError.message);
      } else {
        setLeads(leadsRes.data as LeadLite[]);
        setPending(fuRes.data as PendingLite[]);
        setActivity(actRes.data as unknown as ActivityRow[]);
      }
      setLoading(false);
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [business.id]);

  const stats = useMemo(() => {
    const now = Date.now();
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    const weekAgo = now - 7 * 24 * 60 * 60 * 1000;

    const open = leads.filter((l) => l.status !== "Closed");
    const openIds = new Set(open.map((l) => l.id));

    const overdueLeads = new Set<string>();
    const dueTodayLeads = new Set<string>();
    const hasPending = new Set<string>();

    for (const f of pending) {
      if (!f.lead_id || !openIds.has(f.lead_id)) continue;
      hasPending.add(f.lead_id);
      const t = new Date(f.scheduled_at).getTime();
      if (t < now) overdueLeads.add(f.lead_id);
      else if (t <= endOfToday.getTime()) dueTodayLeads.add(f.lead_id);
    }
    // A lead that is overdue should not also count as "due today"
    for (const id of overdueLeads) dueTodayLeads.delete(id);

    return {
      overdue: overdueLeads.size,
      dueToday: dueTodayLeads.size,
      unscheduled: open.filter((l) => !hasPending.has(l.id)).length,
      open: open.length,
      newThisWeek: leads.filter((l) => l.created_at && new Date(l.created_at).getTime() >= weekAgo).length,
      closed: leads.length - open.length,
    };
  }, [leads, pending]);

  const cards = [
    { label: "Overdue follow-ups", value: stats.overdue, icon: AlertTriangle, tone: "text-red-600 bg-red-50" },
    { label: "Due today", value: stats.dueToday, icon: CalendarClock, tone: "text-blue-600 bg-blue-50" },
    { label: "No follow-up scheduled", value: stats.unscheduled, icon: PhoneOff, tone: "text-amber-700 bg-amber-50" },
    { label: "Open leads", value: stats.open, icon: Users, tone: "text-slate-700 bg-slate-100" },
    { label: "New in last 7 days", value: stats.newThisWeek, icon: Sparkles, tone: "text-indigo-600 bg-indigo-50" },
    { label: "Closed", value: stats.closed, icon: CheckCircle2, tone: "text-green-700 bg-green-50" },
  ];

  const needsAttention = stats.overdue + stats.unscheduled;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Overview</h1>
        <p className="text-sm text-slate-500">
          Welcome back, {actorName}.{" "}
          {loading
            ? ""
            : needsAttention > 0
              ? `${needsAttention} lead${needsAttention === 1 ? "" : "s"} need your attention.`
              : "You're all caught up."}
        </p>
      </div>

      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {loading ? (
        <div className="flex justify-center py-12 text-slate-400">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            {cards.map(({ label, value, icon: Icon, tone }) => (
              <Link
                key={label}
                href="/leads"
                className="rounded-xl border bg-white p-4 transition-shadow hover:shadow-sm"
              >
                <span className={`inline-flex rounded-lg p-2 ${tone}`}>
                  <Icon className="h-5 w-5" />
                </span>
                <p className="mt-3 text-3xl font-semibold tabular-nums">{value}</p>
                <p className="text-sm text-slate-500">{label}</p>
              </Link>
            ))}
          </div>

          <section className="rounded-xl border bg-white">
            <div className="flex items-center justify-between border-b px-4 py-3">
              <h2 className="font-medium">Recent activity</h2>
              <Link href="/leads" className="text-sm text-blue-600 hover:underline">
                Go to leads
              </Link>
            </div>
            {activity.length === 0 ? (
              <p className="p-6 text-center text-sm text-slate-500">
                No activity yet. Add a lead or log a follow-up to see it here.
              </p>
            ) : (
              <ul className="divide-y">
                {activity.map((a) => {
                  const leadName = Array.isArray(a.leads) ? a.leads[0]?.name : a.leads?.name;
                  return (
                    <li key={a.id} className="px-4 py-3 text-sm">
                      <p className="text-slate-800">
                        {leadName && <span className="font-medium">{leadName} · </span>}
                        {a.description}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {a.actor_name ?? "System"}
                        {a.created_at ? ` · ${formatDateTime(a.created_at)}` : ""}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
