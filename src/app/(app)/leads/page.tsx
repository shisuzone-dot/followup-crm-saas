"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Loader2, MessageCircle, Phone, Search } from "lucide-react";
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
  btnIcon,
  btnPrimary,
  btnSecondary,
  button,
  cn,
  emptyStateClass,
  inputClass,
  pageTitleClass,
  sectionTitleClass,
  selectClass,
  tabClass,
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

  // Keep "overdue by" labels fresh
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

  // Earliest pending follow-up per lead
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
    <div className="space-y-5">
      <div>
        <h1 className={pageTitleClass}>Leads &amp; Overdue</h1>
        <p className="text-sm text-slate-500">
          {loading
            ? "Loading…"
            : `${formatNumber(leads.length)} lead${leads.length === 1 ? "" : "s"} · ${formatNumber(attentionTotal)} need attention`}
        </p>
      </div>

      <AddLeadForm
        onCreated={(lead) => {
          flash(`${lead.name} added.`);
          void load();
        }}
        onOpenExisting={openLead}
      />

      {notice && (
        <p role="status" className={alertClass("success")}>
          {notice}
        </p>
      )}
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

      {/* Search & filter */}
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            aria-label="Search leads"
            className={cn(inputClass, "pl-9")}
            placeholder="Search name, phone or email"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          aria-label="Filter by status"
          className={cn(selectClass, "sm:w-48")}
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
          <button type="button" className={btnSecondary} onClick={clearFilters}>
            Clear
          </button>
        )}
      </div>

      {/* Tabs */}
      <div role="tablist" aria-label="Lead views" className="flex gap-1 overflow-x-auto border-b border-slate-200">
        <TabButton active={tab === "overdue"} onClick={() => setTab("overdue")} count={attentionCount} alert>
          Overdue &amp; needs follow-up
        </TabButton>
        <TabButton active={tab === "upcoming"} onClick={() => setTab("upcoming")} count={groups.upcomingCount}>
          Upcoming
        </TabButton>
        <TabButton active={tab === "all"} onClick={() => setTab("all")} count={filteredRows.length}>
          All leads
        </TabButton>
      </div>

      {loading ? (
        <div className="flex justify-center py-12 text-slate-400">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : tab === "overdue" ? (
        <div className="space-y-6">
          <Section title="Overdue follow-ups" count={groups.overdue.length} empty={emptyText("Nothing overdue. Nice work.")}>
            {renderRows(groups.overdue)}
          </Section>
          <Section
            title="No follow-up scheduled"
            count={groups.unscheduled.length}
            empty={emptyText("Every open lead has a follow-up scheduled.")}
          >
            {renderRows(groups.unscheduled)}
          </Section>
        </div>
      ) : tab === "upcoming" ? (
        <div className="space-y-6">
          <Section title="Due today" count={groups.dueToday.length} empty={emptyText("Nothing else due today.")}>
            {renderRows(groups.dueToday)}
          </Section>
          <Section title="Later" count={groups.later.length} empty={emptyText("No upcoming follow-ups scheduled.")}>
            {renderRows(groups.later)}
          </Section>
        </div>
      ) : (
        <Section
          title="All leads"
          count={filteredRows.length}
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
  alert = false,
  children,
}: {
  active: boolean;
  onClick: () => void;
  count: number;
  alert?: boolean;
  children: ReactNode;
}) {
  return (
    <button type="button" role="tab" aria-selected={active} onClick={onClick} className={cn(tabClass(active), "whitespace-nowrap")}>
      {children}
      <span className={cn(badgeClass(alert && count > 0 ? "red" : "slate"), "ml-2")}>{formatNumber(count)}</span>
    </button>
  );
}

function Section({
  title,
  count,
  empty,
  children,
}: {
  title: string;
  count: number;
  empty: string;
  children: ReactNode;
}) {
  return (
    <section>
      <h2 className={cn(sectionTitleClass, "mb-2")}>
        {title} · {formatNumber(count)}
      </h2>
      {count === 0 ? <p className={emptyStateClass}>{empty}</p> : <ul className="space-y-2">{children}</ul>}
    </section>
  );
}

function Timing({ row, now }: { row: Row; now: number }) {
  const { next, state } = row;
  if (state === "overdue" && next) {
    return (
      <span className="text-red-600">
        {formatOverdueBy(next, now)}
        <span className="text-slate-500">
          {" "}
          · was due {formatDateTime(next.scheduled_at)} ({next.channel ?? "call"})
        </span>
      </span>
    );
  }
  if (state === "unscheduled") return <span className="text-amber-700">No follow-up scheduled</span>;
  if (state === "upcoming" && next) {
    return (
      <span className="text-slate-500">
        Next: {formatDateTime(next.scheduled_at)} ({next.channel ?? "call"}) · {formatRelativeTime(next.scheduled_at, now)}
      </span>
    );
  }
  return <span className="text-green-700">Closed</span>;
}

function LeadRow({ row, now, onOpen }: { row: Row; now: number; onOpen: () => void }) {
  const { lead } = row;
  return (
    <li className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate font-medium text-slate-900">{lead.name}</span>
          <StatusBadge status={lead.status} />
        </div>
        <p className="mt-0.5 text-sm text-slate-600">
          {formatPhoneDisplay(lead.phone)}
          {lead.email ? ` · ${lead.email}` : ""}
          {lead.source ? ` · ${sourceLabel(lead.source)}` : ""}
        </p>
        <p className="mt-1 text-xs">
          <Timing row={row} now={now} />
        </p>
        {lead.last_contacted_at && (
          <p className="mt-0.5 text-xs text-slate-400">Last contacted {formatRelativeTime(lead.last_contacted_at, now)}</p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <a href={`tel:${lead.phone}`} aria-label={`Call ${lead.name}`} className={btnIcon}>
          <Phone className="h-4 w-4" />
        </a>
        <a
          href={`https://wa.me/${toWhatsAppNumber(lead.phone)}`}
          target="_blank"
          rel="noreferrer"
          aria-label={`WhatsApp ${lead.name}`}
          className={cn(btnIcon, "text-green-700")}
        >
          <MessageCircle className="h-4 w-4" />
        </a>
        <button type="button" className={btnPrimary} onClick={onOpen}>
          Follow up
        </button>
      </div>
    </li>
  );
}
