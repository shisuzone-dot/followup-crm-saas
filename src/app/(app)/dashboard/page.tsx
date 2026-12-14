"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bot,
  CalendarCheck,
  CheckCircle2,
  Clock,
  Columns3,
  Crown,
  Loader2,
  MessageSquare,
  PhoneCall,
  Users,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { Booking, FollowUp, Lead } from "@/lib/types";
import {
  formatDateTime,
  formatNumber,
  formatOverdueBy,
  formatPhoneDisplay,
  formatRelativeTime,
  getLeadFollowUpState,
  isFollowUpDueToday,
} from "@/lib/utils";
import { alertClass, badgeClass, button, cn, emptyStateClass } from "@/lib/ui";
import { useBusiness } from "@/components/BusinessProvider";
import StatusBadge from "@/components/leads/StatusBadge";

type ActivityRow = {
  id: string;
  lead_id: string | null;
  actor_name: string | null;
  action_type: string;
  description: string;
  created_at: string;
};

type RangeFilter = "today" | "7d" | "30d";

function timeOf(iso: string | null | undefined): number {
  if (!iso) return 0;
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? 0 : t;
}

export default function DashboardPage() {
  const { business } = useBusiness();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [pendingFollowUps, setPendingFollowUps] = useState<FollowUp[]>([]);
  const [completedFollowUps, setCompletedFollowUps] = useState<FollowUp[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [activities, setActivities] = useState<ActivityRow[]>([]);
  const [range, setRange] = useState<RangeFilter>("7d");
  const [now, setNow] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const [leadsRes, pendRes, compRes, bookRes, actRes] = await Promise.all([
      supabase
        .from("leads")
        .select("*")
        .eq("business_id", business.id)
        .order("created_at", { ascending: false })
        .limit(2000),
      supabase
        .from("follow_ups")
        .select("*")
        .eq("business_id", business.id)
        .eq("status", "pending")
        .order("scheduled_at", { ascending: true })
        .limit(2000),
      supabase
        .from("follow_ups")
        .select("*")
        .eq("business_id", business.id)
        .eq("status", "completed")
        .order("completed_at", { ascending: false, nullsFirst: false })
        .limit(1000),
      supabase
        .from("bookings")
        .select("*")
        .eq("business_id", business.id)
        .order("booking_time", { ascending: true })
        .limit(500),
      supabase
        .from("activity_logs")
        .select("*")
        .eq("business_id", business.id)
        .order("created_at", { ascending: false })
        .limit(25),
    ]);

    const firstError = leadsRes.error ?? pendRes.error ?? bookRes.error;
    if (firstError) {
      setError(firstError.message);
    } else {
      setLeads((leadsRes.data ?? []) as Lead[]);
      setPendingFollowUps((pendRes.data ?? []) as FollowUp[]);
      setCompletedFollowUps((!compRes.error && compRes.data ? compRes.data : []) as FollowUp[]);
      setBookings((bookRes.data ?? []) as Booking[]);
      setActivities((!actRes.error && actRes.data ? actRes.data : []) as ActivityRow[]);
    }

    setNow(Date.now());
    setLoading(false);
  }, [business.id]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const nextByLead = useMemo(() => {
    const map = new Map<string, FollowUp>();
    for (const f of pendingFollowUps) {
      if (!f.lead_id) continue;
      const current = map.get(f.lead_id);
      if (!current || timeOf(f.scheduled_at) < timeOf(current.scheduled_at)) {
        map.set(f.lead_id, f);
      }
    }
    return map;
  }, [pendingFollowUps]);

  const leadMap = useMemo(() => {
    const map = new Map<string, Lead>();
    for (const l of leads) map.set(l.id, l);
    return map;
  }, [leads]);

  const metrics = useMemo(() => {
    let overdueCount = 0;
    let unscheduledCount = 0;
    const overdueItems: { lead: Lead; followUp: FollowUp }[] = [];

    for (const lead of leads) {
      const next = nextByLead.get(lead.id) ?? null;
      const state = getLeadFollowUpState(lead.status, next, now);
      if (state === "overdue" && next) {
        overdueCount += 1;
        overdueItems.push({ lead, followUp: next });
      } else if (state === "unscheduled") {
        unscheduledCount += 1;
      }
    }

    overdueItems.sort((a, b) => timeOf(a.followUp.scheduled_at) - timeOf(b.followUp.scheduled_at));

    const dueTodayItems = pendingFollowUps
      .filter((f) => isFollowUpDueToday(f, now))
      .map((f) => ({ followUp: f, lead: f.lead_id ? leadMap.get(f.lead_id) ?? null : null }));

    const confirmedBookings = bookings.filter((b) => (b.status ?? "confirmed") === "confirmed");

    const windowMs =
      range === "today"
        ? 24 * 60 * 60 * 1000
        : range === "7d"
          ? 7 * 24 * 60 * 60 * 1000
          : 30 * 24 * 60 * 60 * 1000;
    const cutoff = now - windowMs;

    const completedInWindow = completedFollowUps.filter((f) => {
      const t = timeOf(f.completed_at ?? f.created_at);
      return t >= cutoff;
    });

    const callCount = completedInWindow.filter((f) => (f.channel ?? "call") === "call").length;
    const closedLeadsCount = leads.filter((l) => l.status === "Closed").length;

    return {
      overdueCount,
      unscheduledCount,
      overdueItems: overdueItems.slice(0, 6),
      dueTodayItems: dueTodayItems.slice(0, 6),
      confirmedBookingsCount: confirmedBookings.length,
      upcomingBookings: confirmedBookings.slice(0, 5),
      completedInWindowCount: completedInWindow.length,
      callCount,
      closedLeadsCount,
    };
  }, [leads, nextByLead, pendingFollowUps, leadMap, bookings, completedFollowUps, range, now]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 rounded-2xl border border-indigo-100/90 bg-gradient-to-r from-white via-indigo-50/50 to-sky-50/60 p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="mb-1 inline-flex items-center gap-1.5 rounded-full bg-indigo-600/10 px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-indigo-700">
            <Crown className="h-3.5 w-3.5 text-amber-500" /> VIP Command Center
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            Overview
          </h1>
          <p className="mt-0.5 text-sm font-semibold text-slate-600">
            {business.name} · Follow-up health, pipeline &amp; bookings
          </p>
        </div>

        <div className="inline-flex self-start rounded-xl border border-slate-200/90 bg-white p-1 shadow-2xs">
          {(
            [
              { value: "today", label: "Today" },
              { value: "7d", label: "7 days" },
              { value: "30d", label: "30 days" },
            ] as const
          ).map((item) => {
            const active = range === item.value;
            return (
              <button
                key={item.value}
                type="button"
                onClick={() => setRange(item.value)}
                style={
                  active
                    ? {
                        backgroundColor: "var(--brand-color, #2563eb)",
                        color: "var(--brand-contrast, #ffffff)",
                      }
                    : undefined
                }
                className={cn(
                  "rounded-lg px-3.5 py-1.5 text-xs font-bold transition-all",
                  active
                    ? "shadow-xs"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                )}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className={cn(
            alertClass("error"),
            "flex items-center justify-between gap-3 rounded-xl font-semibold"
          )}
        >
          <span>{error}</span>
          <button
            type="button"
            className={button("secondary", "sm")}
            onClick={() => {
              setLoading(true);
              void load();
            }}
          >
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center rounded-2xl border border-slate-200 bg-white py-14 text-indigo-600 shadow-xs">
          <Loader2 className="h-7 w-7 animate-spin" />
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              title="Overdue follow-ups"
              value={formatNumber(metrics.overdueCount)}
              subtitle={`${formatNumber(metrics.unscheduledCount)} without next follow-up`}
              icon={AlertTriangle}
              tone={metrics.overdueCount > 0 ? "danger" : "amber"}
              href="/leads"
            />
            <KpiCard
              title="Completed follow-ups"
              value={formatNumber(metrics.completedInWindowCount)}
              subtitle={`${formatNumber(metrics.callCount)} calls in selected window`}
              icon={CheckCircle2}
              tone="success"
              href="/leads"
            />
            <KpiCard
              title="Confirmed bookings"
              value={formatNumber(metrics.confirmedBookingsCount)}
              subtitle={`${formatNumber(bookings.length)} total bookings`}
              icon={CalendarCheck}
              tone="info"
              href="/bookings"
            />
            <KpiCard
              title="Total leads"
              value={formatNumber(leads.length)}
              subtitle={`${formatNumber(metrics.closedLeadsCount)} closed`}
              icon={PhoneCall}
              tone="purple"
              href="/pipeline"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-slate-200/80 bg-white p-3 shadow-xs">
            <span className="px-2 text-xs font-extrabold uppercase tracking-wider text-slate-400">
              Quick Actions:
            </span>
            <Link
              href="/leads"
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-rose-600 to-red-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:brightness-110"
            >
              <PhoneCall className="h-3.5 w-3.5" /> Work overdue leads
            </Link>
            <Link
              href="/pipeline"
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/80 px-3.5 py-2 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100"
            >
              <Columns3 className="h-4 w-4" /> Pipeline board
            </Link>
            <Link
              href="/inbox"
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50/80 px-3.5 py-2 text-xs font-bold text-sky-700 transition hover:bg-sky-100"
            >
              <MessageSquare className="h-4 w-4" /> Inbox
            </Link>
            <Link
              href="/ai-knowledge"
              className="inline-flex items-center gap-1.5 rounded-xl border border-purple-200 bg-purple-50/80 px-3.5 py-2 text-xs font-bold text-purple-700 transition hover:bg-purple-100"
            >
              <Bot className="h-4 w-4" /> AI Knowledge
            </Link>
            <Link
              href="/team"
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3.5 py-2 text-xs font-bold text-emerald-700 transition hover:bg-emerald-100"
            >
              <Users className="h-4 w-4" /> Team &amp; theme
            </Link>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <section className="overflow-hidden rounded-2xl border border-rose-200/80 bg-white shadow-xs">
              <div className="flex items-center justify-between border-b border-rose-100 bg-gradient-to-r from-rose-50/90 via-white to-white px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
                  <h2 className="text-sm font-extrabold tracking-tight text-slate-900">
                    Priority overdue follow-ups
                  </h2>
                </div>
                <Link
                  href="/leads"
                  className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1 text-xs font-bold text-rose-700 transition hover:bg-rose-100"
                >
                  View all <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              <div className="p-5">
                {metrics.overdueItems.length === 0 ? (
                  <p
                    className={cn(
                      emptyStateClass,
                      "rounded-xl bg-rose-50/40 font-semibold text-slate-600"
                    )}
                  >
                    No overdue follow-ups right now.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {metrics.overdueItems.map(({ lead, followUp }) => (
                      <li
                        key={followUp.id}
                        className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="truncate text-sm font-bold text-slate-900">{lead.name}</p>
                            <StatusBadge status={lead.status} />
                          </div>
                          <p className="mt-0.5 text-xs font-semibold text-slate-500">
                            {formatPhoneDisplay(lead.phone)}
                          </p>
                        </div>
                        <span className={cn(badgeClass("red"), "font-bold")}>
                          {formatOverdueBy(followUp, now)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            <section className="overflow-hidden rounded-2xl border border-sky-200/80 bg-white shadow-xs">
              <div className="flex items-center justify-between border-b border-sky-100 bg-gradient-to-r from-sky-50/90 via-white to-white px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-sky-500" />
                  <h2 className="text-sm font-extrabold tracking-tight text-slate-900">
                    Scheduled for today
                  </h2>
                </div>
                <Link
                  href="/leads"
                  className="inline-flex items-center gap-1 rounded-lg bg-sky-50 px-2.5 py-1 text-xs font-bold text-sky-700 transition hover:bg-sky-100"
                >
                  Open leads <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              <div className="p-5">
                {metrics.dueTodayItems.length === 0 ? (
                  <p
                    className={cn(
                      emptyStateClass,
                      "rounded-xl bg-sky-50/40 font-semibold text-slate-600"
                    )}
                  >
                    No remaining follow-ups scheduled for today.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {metrics.dueTodayItems.map(({ followUp, lead }) => (
                      <li
                        key={followUp.id}
                        className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-slate-900">
                            {lead?.name ?? "Lead"}
                          </p>
                          <p className="mt-0.5 text-xs font-semibold text-slate-500">
                            {(followUp.channel ?? "call").toUpperCase()} ·{" "}
                            {formatDateTime(followUp.scheduled_at)}
                          </p>
                        </div>
                        <span className={cn(badgeClass("blue"), "font-bold")}>
                          <Clock className="mr-1 h-3 w-3" />
                          {formatRelativeTime(followUp.scheduled_at, now)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <section className="overflow-hidden rounded-2xl border border-emerald-200/80 bg-white shadow-xs">
              <div className="flex items-center justify-between border-b border-emerald-100 bg-gradient-to-r from-emerald-50/90 via-white to-white px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                  <h2 className="text-sm font-extrabold tracking-tight text-slate-900">
                    Confirmed bookings
                  </h2>
                </div>
                <Link
                  href="/bookings"
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700 transition hover:bg-emerald-100"
                >
                  Manage <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              <div className="p-5">
                {metrics.upcomingBookings.length === 0 ? (
                  <p
                    className={cn(
                      emptyStateClass,
                      "rounded-xl bg-emerald-50/40 font-semibold text-slate-600"
                    )}
                  >
                    No confirmed bookings yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {metrics.upcomingBookings.map((b) => (
                      <li
                        key={b.id}
                        className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-slate-900">
                            {b.customer_name}
                          </p>
                          <p className="mt-0.5 text-xs font-semibold text-slate-500">
                            {formatDateTime(b.booking_time)}
                          </p>
                        </div>
                        <span className={cn(badgeClass("green"), "font-bold")}>
                          {b.meeting_type ?? "meeting"}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            <section className="overflow-hidden rounded-2xl border border-purple-200/80 bg-white shadow-xs">
              <div className="flex items-center justify-between border-b border-purple-100 bg-gradient-to-r from-purple-50/90 via-white to-white px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-purple-500" />
                  <h2 className="text-sm font-extrabold tracking-tight text-slate-900">
                    Recent activity
                  </h2>
                </div>
                <span className="inline-flex items-center gap-1 rounded-lg bg-purple-50 px-2.5 py-1 text-[11px] font-bold text-purple-700">
                  <Activity className="h-3.5 w-3.5" /> Live log
                </span>
              </div>
              <div className="p-5">
                {activities.length === 0 ? (
                  <p
                    className={cn(
                      emptyStateClass,
                      "rounded-xl bg-purple-50/40 font-semibold text-slate-600"
                    )}
                  >
                    Activity logs will appear here as your team works leads.
                  </p>
                ) : (
                  <ul className="space-y-3">
                    {activities.slice(0, 6).map((act) => (
                      <li
                        key={act.id}
                        className="rounded-xl border border-slate-100 bg-slate-50/60 px-3.5 py-2.5 text-xs"
                      >
                        <p className="font-bold text-slate-800">{act.description}</p>
                        <p className="mt-1 font-semibold text-slate-500">
                          {act.actor_name ? `${act.actor_name} · ` : ""}
                          {formatRelativeTime(act.created_at, now)}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}

function KpiCard({
  title,
  value,
  subtitle,
  icon: Icon,
  tone,
  href,
}: {
  title: string;
  value: string;
  subtitle: string;
  icon: typeof AlertTriangle;
  tone: "danger" | "amber" | "success" | "info" | "purple";
  href: string;
}) {
  const styles =
    tone === "danger"
      ? {
          card: "border-rose-200/90 bg-gradient-to-br from-white via-white to-rose-50/70 hover:border-rose-300",
          bar: "bg-gradient-to-r from-rose-500 to-red-500",
          icon: "bg-rose-100 text-rose-700 ring-1 ring-rose-200",
          value: "text-rose-700",
        }
      : tone === "amber"
        ? {
            card: "border-amber-200/90 bg-gradient-to-br from-white via-white to-amber-50/70 hover:border-amber-300",
            bar: "bg-gradient-to-r from-amber-500 to-orange-500",
            icon: "bg-amber-100 text-amber-700 ring-1 ring-amber-200",
            value: "text-slate-900",
          }
        : tone === "success"
          ? {
              card: "border-emerald-200/90 bg-gradient-to-br from-white via-white to-emerald-50/70 hover:border-emerald-300",
              bar: "bg-gradient-to-r from-emerald-500 to-teal-500",
              icon: "bg-emerald-100 text-emerald-700 ring-1 ring-emerald-200",
              value: "text-emerald-700",
            }
          : tone === "info"
            ? {
                card: "border-sky-200/90 bg-gradient-to-br from-white via-white to-sky-50/70 hover:border-sky-300",
                bar: "bg-gradient-to-r from-sky-500 to-blue-600",
                icon: "bg-sky-100 text-sky-700 ring-1 ring-sky-200",
                value: "text-sky-700",
              }
            : {
                card: "border-purple-200/90 bg-gradient-to-br from-white via-white to-purple-50/70 hover:border-purple-300",
                bar: "bg-gradient-to-r from-purple-500 to-indigo-600",
                icon: "bg-purple-100 text-purple-700 ring-1 ring-purple-200",
                value: "text-purple-700",
              };

  return (
    <Link
      href={href}
      className={cn(
        "group relative block overflow-hidden rounded-2xl border p-5 shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md",
        styles.card
      )}
    >
      <span aria-hidden="true" className={cn("absolute inset-x-0 top-0 h-1.5", styles.bar)} />
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-slate-500">{title}</p>
          <p className={cn("mt-1.5 text-3xl font-extrabold tracking-tight", styles.value)}>
            {value}
          </p>
        </div>
        <span
          className={cn(
            "inline-flex h-10 w-10 items-center justify-center rounded-xl transition-transform group-hover:scale-105",
            styles.icon
          )}
        >
          <Icon className="h-5 w-5" />
        </span>
      </div>
      <p className="mt-2.5 text-xs font-semibold text-slate-600">{subtitle}</p>
    </Link>
  );
}
