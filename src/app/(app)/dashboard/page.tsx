"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CalendarCheck,
  CheckCircle2,
  Clock,
  Columns3,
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
import {
  alertClass,
  badgeClass,
  btnSecondary,
  button,
  cardClass,
  cn,
  emptyStateClass,
  pageTitleClass,
  sectionTitleClass,
} from "@/lib/ui";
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
      range === "today" ? 24 * 60 * 60 * 1000 : range === "7d" ? 7 * 24 * 60 * 60 * 1000 : 30 * 24 * 60 * 60 * 1000;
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
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className={pageTitleClass}>Overview</h1>
          <p className="text-sm text-slate-500">
            {business.name} · Follow-up health, pipeline &amp; bookings
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 self-start">
          {(
            [
              { value: "today", label: "Today" },
              { value: "7d", label: "7 days" },
              { value: "30d", label: "30 days" },
            ] as const
          ).map((item) => (
            <button
              key={item.value}
              type="button"
              onClick={() => setRange(item.value)}
              className={cn(
                "rounded-md px-3 py-1 text-xs font-medium transition-colors",
                range === item.value
                  ? "bg-[var(--brand-color,#2563eb)] text-[var(--brand-contrast,#ffffff)]"
                  : "text-slate-600 hover:bg-slate-100"
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div role="alert" className={cn(alertClass("error"), "flex items-center justify-between gap-3")}>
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
        <div className="flex justify-center py-12 text-slate-400">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : (
        <>
          {/* KPI cards */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              title="Overdue follow-ups"
              value={formatNumber(metrics.overdueCount)}
              subtitle={`${formatNumber(metrics.unscheduledCount)} without next follow-up`}
              icon={AlertTriangle}
              tone={metrics.overdueCount > 0 ? "danger" : "neutral"}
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
              tone="neutral"
              href="/pipeline"
            />
          </div>

          {/* Quick shortcuts */}
          <div className="flex flex-wrap gap-2">
            <Link href="/leads" className={button("primary", "sm")}>
              <PhoneCall className="h-3.5 w-3.5" /> Work overdue leads
            </Link>
            <Link href="/pipeline" className={btnSecondary}>
              <Columns3 className="h-4 w-4" /> Pipeline board
            </Link>
            <Link href="/inbox" className={btnSecondary}>
              <MessageSquare className="h-4 w-4" /> Inbox
            </Link>
            <Link href="/ai-knowledge" className={btnSecondary}>
              <Bot className="h-4 w-4" /> AI Knowledge
            </Link>
            <Link href="/team" className={btnSecondary}>
              <Users className="h-4 w-4" /> Team &amp; theme
            </Link>
          </div>

          {/* Overdue & Due today */}
          <div className="grid gap-4 lg:grid-cols-2">
            <section className={cardClass}>
              <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                <h2 className="text-sm font-semibold text-slate-900">Priority overdue follow-ups</h2>
                <Link href="/leads" className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900">
                  View all <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              <div className="p-4">
                {metrics.overdueItems.length === 0 ? (
                  <p className={emptyStateClass}>No overdue follow-ups right now.</p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {metrics.overdueItems.map(({ lead, followUp }) => (
                      <li key={followUp.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="truncate text-sm font-medium text-slate-900">{lead.name}</p>
                            <StatusBadge status={lead.status} />
                          </div>
                          <p className="text-xs text-slate-500">{formatPhoneDisplay(lead.phone)}</p>
                        </div>
                        <span className={badgeClass("red")}>{formatOverdueBy(followUp, now)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            <section className={cardClass}>
              <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                <h2 className="text-sm font-semibold text-slate-900">Scheduled for today</h2>
                <Link href="/leads" className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900">
                  Open leads <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              <div className="p-4">
                {metrics.dueTodayItems.length === 0 ? (
                  <p className={emptyStateClass}>No remaining follow-ups scheduled for today.</p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {metrics.dueTodayItems.map(({ followUp, lead }) => (
                      <li key={followUp.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-900">
                            {lead?.name ?? "Lead"}
                          </p>
                          <p className="text-xs text-slate-500">
                            {(followUp.channel ?? "call").toUpperCase()} · {formatDateTime(followUp.scheduled_at)}
                          </p>
                        </div>
                        <span className={badgeClass("blue")}>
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

          {/* Upcoming bookings & Recent activity */}
          <div className="grid gap-4 lg:grid-cols-2">
            <section className={cardClass}>
              <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                <h2 className="text-sm font-semibold text-slate-900">Confirmed bookings</h2>
                <Link href="/bookings" className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900">
                  Manage <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              <div className="p-4">
                {metrics.upcomingBookings.length === 0 ? (
                  <p className={emptyStateClass}>No confirmed bookings yet.</p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {metrics.upcomingBookings.map((b) => (
                      <li key={b.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-900">{b.customer_name}</p>
                          <p className="text-xs text-slate-500">{formatDateTime(b.booking_time)}</p>
                        </div>
                        <span className={badgeClass("green")}>{b.meeting_type ?? "meeting"}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            <section className={cardClass}>
              <div className="border-b border-slate-200 px-4 py-3">
                <h2 className={sectionTitleClass}>Recent activity</h2>
              </div>
              <div className="p-4">
                {activities.length === 0 ? (
                  <p className={emptyStateClass}>Activity logs will appear here as your team works leads.</p>
                ) : (
                  <ul className="space-y-2.5">
                    {activities.slice(0, 6).map((act) => (
                      <li key={act.id} className="text-xs">
                        <p className="text-slate-800">{act.description}</p>
                        <p className="mt-0.5 text-slate-400">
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
  tone: "danger" | "success" | "info" | "neutral";
  href: string;
}) {
  const iconTone =
    tone === "danger"
      ? "bg-red-50 text-red-600"
      : tone === "success"
        ? "bg-green-50 text-green-700"
        : tone === "info"
          ? "bg-blue-50 text-blue-700"
          : "bg-slate-100 text-slate-700";

  return (
    <Link
      href={href}
      className="block rounded-xl border border-slate-200 bg-white p-4 transition-shadow hover:shadow-sm"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-medium text-slate-500">{title}</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900">{value}</p>
        </div>
        <span className={cn("inline-flex h-9 w-9 items-center justify-center rounded-lg", iconTone)}>
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <p className="mt-2 text-xs text-slate-500">{subtitle}</p>
    </Link>
  );
}
