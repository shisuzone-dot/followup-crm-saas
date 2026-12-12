"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Flame,
  Loader2,
  MessageCircle,
  Phone,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { LEAD_STATUSES, type FollowUp, type Lead, type LeadStatus } from "@/lib/types";
import {
  formatDateTime,
  formatNumber,
  formatOverdueBy,
  formatPhoneDisplay,
  formatRelativeTime,
  getLeadFollowUpState,
  isFollowUpDueToday,
  normalizePhone,
  toWhatsAppNumber,
  type LeadFollowUpState,
} from "@/lib/utils";
import {
  alertClass,
  badgeClass,
  button,
  cn,
  emptyStateClass,
  inputClass,
  selectClass,
} from "@/lib/ui";
import { useBusiness } from "@/components/BusinessProvider";
import AddLeadForm from "@/components/leads/AddLeadForm";
import FollowUpModal from "@/components/leads/FollowUpModal";
import StatusBadge from "@/components/leads/StatusBadge";

type Tab = "overdue" | "upcoming" | "all";
type StatusFilter = "all" | LeadStatus;
type Row = { lead: Lead; next: FollowUp | null; state: LeadFollowUpState };

function timeOf(iso: string | null | undefined): number {
  if (!iso) return 0;
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? 0 : t;
}

function nextTime(row: Row): number {
  return timeOf(row.next?.scheduled_at);
}

function matchesSearch(lead: Lead, search: string): boolean {
  const q = search.trim().toLowerCase();
  if (!q) return true;
  if (lead.name.toLowerCase().includes(q)) return true;
  if ((lead.email ?? "").toLowerCase().includes(q)) return true;
  if (lead.phone.toLowerCase().includes(q)) return true;
  const qDigits = normalizePhone(search).replace(/\D/g, "");
  return qDigits.length >= 3 && lead.phone.replace(/\D/g, "").includes(qDigits);
}

function sourceLabel(source: string): string {
  const s = source.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export default function LeadsPage() {
  const { business } = useBusiness();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [pending, setPending] = useState<FollowUp[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("overdue");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [now, setNow] = useState(() => Date.now());
  const [active, setActive] = useState<{ lead: Lead; pending: FollowUp | null } | null>(null);
  const noticeTimer = useRef<number | null>(null);

  const load = useCallback(async () => {
    const [leadsRes, fuRes] = await Promise.all([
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
    ]);

    const firstError = leadsRes.error ?? fuRes.error;
    if (firstError) {
      setError(firstError.message);
    } else {
      setError(null);
      setLeads((leadsRes.data ?? []) as Lead[]);
      setPending((fuRes.data ?? []) as FollowUp[]);
    }
    setNow(Date.now());
    setLoading(false);
  }, [business.id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(
    () => () => {
      if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    },
    []
  );

  const flash = useCallback((message: string) => {
    setNotice(message);
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 3500);
  }, []);

  const nextByLead = useMemo(() => {
    const map = new Map<string, FollowUp>();
    for (const f of pending) {
      if (!f.lead_id) continue;
      const current = map.get(f.lead_id);
      if (!current || timeOf(f.scheduled_at) < timeOf(current.scheduled_at)) map.set(f.lead_id, f);
    }
    return map;
  }, [pending]);

  const rows = useMemo<Row[]>(
    () =>
      leads.map((lead) => {
        const next = nextByLead.get(lead.id) ?? null;
        return { lead, next, state: getLeadFollowUpState(lead.status, next, now) };
      }),
    [leads, nextByLead, now]
  );

  const attentionTotal = useMemo(
    () => rows.filter((r) => r.state === "overdue" || r.state === "unscheduled").length,
    [rows]
  );

  const filtersActive = search.trim() !== "" || statusFilter !== "all";

  const filteredRows = useMemo(
    () =>
      rows.filter(
        (r) =>
          (statusFilter === "all" || (r.lead.status ?? "New Lead") === statusFilter) &&
          matchesSearch(r.lead, search)
      ),
    [rows, search, statusFilter]
  );

  const groups = useMemo(() => {
    const overdue = filteredRows.filter((r) => r.state === "overdue").sort((a, b) => nextTime(a) - nextTime(b));
    const unscheduled = filteredRows
      .filter((r) => r.state === "unscheduled")
      .sort((a, b) => timeOf(a.lead.created_at) - timeOf(b.lead.created_at));
    const upcoming = filteredRows.filter((r) => r.state === "upcoming").sort((a, b) => nextTime(a) - nextTime(b));
    const dueToday = upcoming.filter((r) => r.next !== null && isFollowUpDueToday(r.next, now));
    const later = upcoming.filter((r) => r.next === null || !isFollowUpDueToday(r.next, now));
    return { overdue, unscheduled, dueToday, later, upcomingCount: upcoming.length };
  }, [filteredRows, now]);

  const attentionCount = groups.overdue.length + groups.unscheduled.length;

  function openLead(lead: Lead) {
    setActive({ lead, pending: nextByLead.get(lead.id) ?? null });
  }

  function renderRows(list: Row[]): ReactNode {
    return list.map((r) => <LeadRow key={r.lead.id} row={r} now={now} onOpen={() => openLead(r.lead)} />);
  }

  function clearFilters() {
    setSearch("");
    setStatusFilter("all");
  }

  const emptyText = (fallback: string) => (filtersActive ? "No leads match your filters." : fallback);

  return (
    <div className="space-y-6">
      {/* VIP Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-indigo-100/90 bg-gradient-to-r from-white via-indigo-50/50 to-purple-50/50 p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="mb-1 inline-flex items-center gap-1.5 rounded-full bg-indigo-600/10 px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-indigo-700">
            <Sparkles className="h-3.5 w-3.5 text-indigo-600" /> Lead &amp; Follow-Up Queue
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            Leads &amp; Overdue
          </h1>
          <p className="mt-0.5 text-sm font-semibold text-slate-600">
            {loading
              ? "Loading…"
              : `${formatNumber(leads.length)} lead${leads.length === 1 ? "" : "s"} · ${formatNumber(attentionTotal)} need attention`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-extrabold text-rose-700">
            <Flame className="h-3.5 w-3.5" /> {formatNumber(groups.overdue.length)} Overdue
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-extrabold text-amber-800">
            {formatNumber(groups.unscheduled.length)} Unscheduled
          </span>
        </div>
      </div>

      {/* Add Lead Form Container */}
      <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs sm:p-5">
        <AddLeadForm
          onCreated={(lead) => {
            flash(`${lead.name} added.`);
            void load();
          }}
          onOpenExisting={openLead}
        />
      </div>

      {notice && (
        <p role="status" className={cn(alertClass("success"), "rounded-xl font-bold shadow-2xs")}>
          {notice}
        </p>
      )}
      {error && (
        <div role="alert" className={cn(alertClass("error"), "flex items-center justify-between gap-3 rounded-xl font-semibold")}>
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

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col gap-2.5 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-xs sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-indigo-500" />
          <input
            type="search"
            aria-label="Search leads"
            className={cn(inputClass, "rounded-xl border-slate-200 bg-slate-50/60 pl-10 font-semibold focus:bg-white")}
            placeholder="Search name, phone or email"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          aria-label="Filter by status"
          className={cn(selectClass, "rounded-xl border-slate-200 bg-slate-50/60 font-bold text-slate-700 sm:w-48")}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
        >
          <option value="all">All statuses</option>
          {LEAD_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        {filtersActive && (
          <button
            type="button"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-200"
            onClick={clearFilters}
          >
            <X className="h-3.5 w-3.5" /> Clear
          </button>
        )}
      </div>

      {/* Colorful Tabs */}
      <div
        role="tablist"
        aria-label="Lead views"
        className="flex gap-2 overflow-x-auto rounded-2xl border border-slate-200/80 bg-white p-2 shadow-xs"
      >
        <TabButton
          active={tab === "overdue"}
          onClick={() => setTab("overdue")}
          count={attentionCount}
          tone="rose"
        >
          Overdue &amp; needs follow-up
        </TabButton>
        <TabButton
          active={tab === "upcoming"}
          onClick={() => setTab("upcoming")}
          count={groups.upcomingCount}
          tone="sky"
        >
          Upcoming
        </TabButton>
        <TabButton
          active={tab === "all"}
          onClick={() => setTab("all")}
          count={filteredRows.length}
          tone="indigo"
        >
          All leads
        </TabButton>
      </div>

      {loading ? (
        <div className="flex justify-center rounded-2xl border border-slate-200 bg-white py-14 text-indigo-600 shadow-xs">
          <Loader2 className="h-7 w-7 animate-spin" />
        </div>
      ) : tab === "overdue" ? (
        <div className="space-y-6">
          <Section
            title="Overdue follow-ups"
            count={groups.overdue.length}
            tone="rose"
            empty={emptyText("Nothing overdue. Nice work.")}
          >
            {renderRows(groups.overdue)}
          </Section>
          <Section
            title="No follow-up scheduled"
            count={groups.unscheduled.length}
            tone="amber"
            empty={emptyText("Every open lead has a follow-up scheduled.")}
          >
            {renderRows(groups.unscheduled)}
          </Section>
        </div>
      ) : tab === "upcoming" ? (
        <div className="space-y-6">
          <Section
            title="Due today"
            count={groups.dueToday.length}
            tone="sky"
            empty={emptyText("Nothing else due today.")}
          >
            {renderRows(groups.dueToday)}
          </Section>
          <Section
            title="Later"
            count={groups.later.length}
            tone="indigo"
            empty={emptyText("No upcoming follow-ups scheduled.")}
          >
            {renderRows(groups.later)}
          </Section>
        </div>
      ) : (
        <Section
          title="All leads"
          count={filteredRows.length}
          tone="purple"
          empty={leads.length === 0 ? "No leads yet. Add your first one above." : emptyText("No leads found.")}
        >
          {renderRows(filteredRows)}
        </Section>
      )}

      {active && (
        <FollowUpModal
          lead={active.lead}
          pending={active.pending}
          onClose={() => setActive(null)}
          onSaved={() => {
            const name = active.lead.name;
            setActive(null);
            flash(`Follow-up saved for ${name}.`);
            void load();
          }}
        />
      )}
    </div>
  );
}

function TabButton({
  active,
  onClick,
  count,
  tone,
  children,
}: {
  active: boolean;
  onClick: () => void;
  count: number;
  tone: "rose" | "sky" | "indigo";
  children: ReactNode;
}) {
  const activeStyle =
    tone === "rose"
      ? "bg-gradient-to-r from-rose-600 to-red-600 text-white shadow-xs"
      : tone === "sky"
        ? "bg-gradient-to-r from-sky-600 to-blue-600 text-white shadow-xs"
        : "bg-gradient-to-r from-indigo-600 to-purple-600 text-white shadow-xs";

  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-xl px-4 py-2 text-xs font-extrabold transition-all",
        active ? activeStyle : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
      )}
    >
      <span>{children}</span>
      <span
        className={cn(
          "ml-2 rounded-full px-2 py-0.5 text-[11px] font-extrabold",
          active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-700"
        )}
      >
        {formatNumber(count)}
      </span>
    </button>
  );
}

function Section({
  title,
  count,
  tone,
  empty,
  children,
}: {
  title: string;
  count: number;
  tone: "rose" | "amber" | "sky" | "indigo" | "purple";
  empty: string;
  children: ReactNode;
}) {
  const headerTone =
    tone === "rose"
      ? "border-rose-200/90 bg-gradient-to-r from-rose-50/90 via-white to-white text-rose-900"
      : tone === "amber"
        ? "border-amber-200/90 bg-gradient-to-r from-amber-50/90 via-white to-white text-amber-900"
        : tone === "sky"
          ? "border-sky-200/90 bg-gradient-to-r from-sky-50/90 via-white to-white text-sky-900"
          : tone === "indigo"
            ? "border-indigo-200/90 bg-gradient-to-r from-indigo-50/90 via-white to-white text-indigo-900"
            : "border-purple-200/90 bg-gradient-to-r from-purple-50/90 via-white to-white text-purple-900";

  const dotTone =
    tone === "rose"
      ? "bg-rose-500"
      : tone === "amber"
        ? "bg-amber-500"
        : tone === "sky"
          ? "bg-sky-500"
          : tone === "indigo"
            ? "bg-indigo-500"
            : "bg-purple-500";

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
      <div className={cn("flex items-center justify-between border-b px-5 py-3.5", headerTone)}>
        <div className="flex items-center gap-2.5">
          <span className={cn("h-2.5 w-2.5 rounded-full", dotTone)} />
          <h2 className="text-sm font-extrabold tracking-tight">{title}</h2>
        </div>
        <span className="rounded-lg bg-white/90 px-2.5 py-0.5 text-xs font-extrabold text-slate-800 shadow-2xs ring-1 ring-slate-200/70">
          {formatNumber(count)}
        </span>
      </div>
      <div className="p-4 sm:p-5">
        {count === 0 ? (
          <p className={cn(emptyStateClass, "rounded-xl bg-slate-50/70 font-semibold text-slate-600")}>
            {empty}
          </p>
        ) : (
          <ul className="space-y-3">{children}</ul>
        )}
      </div>
    </section>
  );
}

function Timing({ row, now }: { row: Row; now: number }) {
  const { next, state } = row;
  if (state === "overdue" && next) {
    return (
      <span className="font-bold text-rose-600">
        {formatOverdueBy(next, now)}
        <span className="font-semibold text-slate-500">
          {" "}
          · was due {formatDateTime(next.scheduled_at)} ({next.channel ?? "call"})
        </span>
      </span>
    );
  }
  if (state === "unscheduled") {
    return <span className="font-bold text-amber-700">No follow-up scheduled</span>;
  }
  if (state === "upcoming" && next) {
    return (
      <span className="font-semibold text-sky-700">
        Next: {formatDateTime(next.scheduled_at)} ({next.channel ?? "call"}) ·{" "}
        <span className="text-slate-500">{formatRelativeTime(next.scheduled_at, now)}</span>
      </span>
    );
  }
  return <span className="font-bold text-emerald-700">Closed</span>;
}

function LeadRow({ row, now, onOpen }: { row: Row; now: number; onOpen: () => void }) {
  const { lead } = row;
  const accentBorder =
    row.state === "overdue"
      ? "border-l-4 border-l-rose-500 border-rose-200/80 hover:border-rose-300"
      : row.state === "unscheduled"
        ? "border-l-4 border-l-amber-500 border-amber-200/80 hover:border-amber-300"
        : row.state === "upcoming"
          ? "border-l-4 border-l-sky-500 border-slate-200 hover:border-sky-300"
          : "border-l-4 border-l-emerald-500 border-slate-200 hover:border-emerald-300";

  return (
    <li
      className={cn(
        "flex flex-col gap-3.5 rounded-xl border bg-white p-4 shadow-2xs transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md sm:flex-row sm:items-center sm:justify-between",
        accentBorder
      )}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate text-base font-extrabold tracking-tight text-slate-900">
            {lead.name}
          </span>
          <StatusBadge status={lead.status} />
        </div>
        <p className="mt-1 text-sm font-semibold text-slate-600">
          {formatPhoneDisplay(lead.phone)}
          {lead.email ? ` · ${lead.email}` : ""}
          {lead.source ? ` · ${sourceLabel(lead.source)}` : ""}
        </p>
        <p className="mt-1.5 text-xs">
          <Timing row={row} now={now} />
        </p>
        {lead.last_contacted_at && (
          <p className="mt-0.5 text-xs font-medium text-slate-400">
            Last contacted {formatRelativeTime(lead.last_contacted_at, now)}
          </p>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <a
          href={`tel:${lead.phone}`}
          aria-label={`Call ${lead.name}`}
          className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-700 transition hover:bg-indigo-100"
        >
          <Phone className="h-4 w-4" />
        </a>
        <a
          href={`https://wa.me/${toWhatsAppNumber(lead.phone)}`}
          target="_blank"
          rel="noreferrer"
          aria-label={`WhatsApp ${lead.name}`}
          className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 transition hover:bg-emerald-100"
        >
          <MessageCircle className="h-4 w-4" />
        </a>
        <button
          type="button"
          style={{
            backgroundColor: "var(--brand-color, #2563eb)",
            color: "var(--brand-contrast, #ffffff)",
          }}
          className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold shadow-xs transition hover:brightness-110"
          onClick={onOpen}
        >
          Follow up
        </button>
      </div>
    </li>
  );
}
