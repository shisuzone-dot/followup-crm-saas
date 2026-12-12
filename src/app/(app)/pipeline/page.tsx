"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Columns3,
  Loader2,
  MessageCircle,
  Phone,
  Search,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { PIPELINE_STAGES, type FollowUp, type Lead, type PipelineColumn, type PipelineStage } from "@/lib/types";
import {
  formatNumber,
  formatOverdueBy,
  formatPhoneDisplay,
  formatRelativeTime,
  getLeadFollowUpState,
  isLeadStatus,
  normalizePhone,
  toWhatsAppNumber,
  type LeadFollowUpState,
} from "@/lib/utils";
import {
  alertClass,
  badgeClass,
  button,
  cn,
  inputClass,
  selectClass,
} from "@/lib/ui";
import { useBusiness } from "@/components/BusinessProvider";
import StatusBadge from "@/components/leads/StatusBadge";

type LeadInfo = { next: FollowUp | null; state: LeadFollowUpState };

const STATE_RANK: Record<LeadFollowUpState, number> = {
  overdue: 0,
  unscheduled: 1,
  upcoming: 2,
  closed: 3,
};

const STAGE_ACCENTS = [
  "from-sky-500 to-blue-600",
  "from-indigo-500 to-violet-600",
  "from-purple-500 to-fuchsia-600",
  "from-amber-500 to-orange-600",
  "from-teal-500 to-emerald-600",
  "from-emerald-500 to-green-600",
] as const;

function timeOf(iso: string | null | undefined): number {
  if (!iso) return 0;
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? 0 : t;
}

function stageOf(lead: Lead): PipelineStage {
  return isLeadStatus(lead.status) ? lead.status : "New Lead";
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

export default function PipelinePage() {
  const { business, actorName } = useBusiness();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [pending, setPending] = useState<FollowUp[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [movingIds, setMovingIds] = useState<Set<string>>(() => new Set());
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overStage, setOverStage] = useState<PipelineStage | null>(null);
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
    noticeTimer.current = window.setTimeout(() => setNotice(null), 3000);
  }, []);

  const infoByLead = useMemo(() => {
    const nextByLead = new Map<string, FollowUp>();
    for (const f of pending) {
      if (!f.lead_id) continue;
      const current = nextByLead.get(f.lead_id);
      if (!current || timeOf(f.scheduled_at) < timeOf(current.scheduled_at)) nextByLead.set(f.lead_id, f);
    }
    const map = new Map<string, LeadInfo>();
    for (const lead of leads) {
      const next = nextByLead.get(lead.id) ?? null;
      map.set(lead.id, { next, state: getLeadFollowUpState(lead.status, next, now) });
    }
    return map;
  }, [leads, pending, now]);

  const columns = useMemo<PipelineColumn[]>(() => {
    const byStage = new Map<PipelineStage, Lead[]>(
      PIPELINE_STAGES.map((s): [PipelineStage, Lead[]] => [s, []])
    );
    for (const lead of leads) {
      if (!matchesSearch(lead, search)) continue;
      byStage.get(stageOf(lead))?.push(lead);
    }
    return PIPELINE_STAGES.map((stage) => {
      const list = byStage.get(stage) ?? [];
      list.sort(
        (a, b) =>
          STATE_RANK[infoByLead.get(a.id)?.state ?? "upcoming"] -
          STATE_RANK[infoByLead.get(b.id)?.state ?? "upcoming"]
      );
      return { stage, leads: list };
    });
  }, [leads, search, infoByLead]);

  const visibleCount = columns.reduce((sum, c) => sum + c.leads.length, 0);

  const moveLead = useCallback(
    async (leadId: string, stage: PipelineStage) => {
      const lead = leads.find((l) => l.id === leadId);
      if (!lead || movingIds.has(leadId)) return;
      const previous = stageOf(lead);
      if (previous === stage) return;

      setError(null);
      setMovingIds((prev) => new Set(prev).add(leadId));
      setLeads((prev) => prev.map((l) => (l.id === leadId ? { ...l, status: stage } : l)));

      try {
        const { error: updateError } = await supabase
          .from("leads")
          .update({ status: stage })
          .eq("id", leadId)
          .eq("business_id", business.id);
        if (updateError) throw updateError;

        await supabase.from("activity_logs").insert({
          business_id: business.id,
          lead_id: leadId,
          actor_name: actorName,
          action_type: "status_changed",
          description: `Status changed from ${previous} to ${stage} (pipeline)`,
        });
        flash(`${lead.name} moved to ${stage}.`);
      } catch (err) {
        setLeads((prev) => prev.map((l) => (l.id === leadId ? { ...l, status: lead.status } : l)));
        const message =
          err && typeof err === "object" && "message" in err
            ? String((err as { message: unknown }).message)
            : "Could not move the lead.";
        setError(message);
      } finally {
        setMovingIds((prev) => {
          const next = new Set(prev);
          next.delete(leadId);
          return next;
        });
      }
    },
    [leads, movingIds, business.id, actorName, flash]
  );

  return (
    <div className="space-y-6">
      {/* VIP Pipeline Header */}
      <div className="flex flex-col gap-4 rounded-2xl border border-indigo-100/90 bg-gradient-to-r from-white via-indigo-50/50 to-sky-50/50 p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="mb-1 inline-flex items-center gap-1.5 rounded-full bg-indigo-600/10 px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-indigo-700">
            <Columns3 className="h-3.5 w-3.5 text-indigo-600" /> Visual Deal Stages
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            Pipeline
          </h1>
          <p className="mt-0.5 text-sm font-semibold text-slate-600">
            {loading
              ? "Loading…"
              : `${formatNumber(visibleCount)} lead${visibleCount === 1 ? "" : "s"} across ${PIPELINE_STAGES.length} stages · drag a card or use the arrows to move it`}
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-indigo-500" />
          <input
            type="search"
            aria-label="Search leads"
            className={cn(inputClass, "rounded-xl border-slate-200 bg-white pl-10 font-semibold shadow-2xs")}
            placeholder="Search name, phone or email"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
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
            Reload
          </button>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center rounded-2xl border border-slate-200 bg-white py-14 text-indigo-600 shadow-xs">
          <Loader2 className="h-7 w-7 animate-spin" />
        </div>
      ) : (
        <div className="overflow-x-auto pb-4">
          <div className="flex items-start gap-4">
            {columns.map((column, colIdx) => {
              const isOver = overStage === column.stage;
              const topGradient = STAGE_ACCENTS[colIdx % STAGE_ACCENTS.length];
              return (
                <section
                  key={column.stage}
                  aria-label={`${column.stage} stage`}
                  onDragOver={(e) => {
                    if (!draggingId) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    if (overStage !== column.stage) setOverStage(column.stage);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOverStage(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const id = e.dataTransfer.getData("text/plain") || draggingId;
                    setOverStage(null);
                    setDraggingId(null);
                    if (id) void moveLead(id, column.stage);
                  }}
                  className={cn(
                    "relative flex w-72 shrink-0 flex-col overflow-hidden rounded-2xl border bg-gradient-to-b from-slate-50/90 to-slate-100/80 shadow-xs transition-all",
                    isOver
                      ? "border-indigo-500 ring-2 ring-indigo-400/70"
                      : "border-slate-200/90"
                  )}
                >
                  <span aria-hidden="true" className={cn("h-1.5 w-full bg-gradient-to-r", topGradient)} />
                  <header className="flex items-center justify-between border-b border-slate-200/70 bg-white/80 px-3.5 py-3">
                    <StatusBadge status={column.stage} />
                    <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-xs font-extrabold text-slate-700">
                      {formatNumber(column.leads.length)}
                    </span>
                  </header>

                  <ul className="max-h-[70vh] min-h-[4rem] space-y-2.5 overflow-y-auto p-2.5">
                    {column.leads.length === 0 ? (
                      <li className="rounded-xl border border-dashed border-slate-300/90 bg-white/60 p-5 text-center text-xs font-bold text-slate-400">
                        No leads
                      </li>
                    ) : (
                      column.leads.map((lead) => (
                        <PipelineCard
                          key={lead.id}
                          lead={lead}
                          stage={column.stage}
                          info={infoByLead.get(lead.id) ?? { next: null, state: "upcoming" }}
                          now={now}
                          busy={movingIds.has(lead.id)}
                          dragging={draggingId === lead.id}
                          onMove={(stage) => {
                            void moveLead(lead.id, stage);
                          }}
                          onDragStart={setDraggingId}
                          onDragEnd={() => {
                            setDraggingId(null);
                            setOverStage(null);
                          }}
                        />
                      ))
                    )}
                  </ul>
                </section>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function PipelineCard({
  lead,
  stage,
  info,
  now,
  busy,
  dragging,
  onMove,
  onDragStart,
  onDragEnd,
}: {
  lead: Lead;
  stage: PipelineStage;
  info: LeadInfo;
  now: number;
  busy: boolean;
  dragging: boolean;
  onMove: (stage: PipelineStage) => void;
  onDragStart: (leadId: string) => void;
  onDragEnd: () => void;
}) {
  const index = PIPELINE_STAGES.indexOf(stage);
  const previousStage: PipelineStage | null = index > 0 ? PIPELINE_STAGES[index - 1] : null;
  const nextStage: PipelineStage | null = index < PIPELINE_STAGES.length - 1 ? PIPELINE_STAGES[index + 1] : null;

  return (
    <li
      draggable={!busy}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", lead.id);
        e.dataTransfer.effectAllowed = "move";
        onDragStart(lead.id);
      }}
      onDragEnd={onDragEnd}
      className={cn(
        "rounded-xl border border-slate-200/90 bg-white p-3.5 shadow-2xs transition-all hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-md",
        !busy && "cursor-grab active:cursor-grabbing",
        dragging && "opacity-50",
        busy && "opacity-70"
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-extrabold tracking-tight text-slate-900">
            {lead.name}
          </p>
          <p className="mt-0.5 text-xs font-semibold text-slate-500">
            {formatPhoneDisplay(lead.phone)}
          </p>
        </div>
        {busy ? (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo-500" />
        ) : (
          <div className="flex shrink-0 items-center gap-1">
            <a
              href={`tel:${lead.phone}`}
              aria-label={`Call ${lead.name}`}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 transition hover:bg-indigo-100"
            >
              <Phone className="h-3.5 w-3.5" />
            </a>
            <a
              href={`https://wa.me/${toWhatsAppNumber(lead.phone)}`}
              target="_blank"
              rel="noreferrer"
              aria-label={`WhatsApp ${lead.name}`}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 transition hover:bg-emerald-100"
            >
              <MessageCircle className="h-3.5 w-3.5" />
            </a>
          </div>
        )}
      </div>

      <div className="mt-2.5">
        {info.state === "overdue" && info.next && (
          <span className={cn(badgeClass("red"), "font-bold")}>
            {formatOverdueBy(info.next, now)}
          </span>
        )}
        {info.state === "unscheduled" && (
          <span className={cn(badgeClass("amber"), "font-bold")}>No follow-up</span>
        )}
        {info.state === "upcoming" && info.next && (
          <span className={cn(badgeClass("slate"), "font-bold")}>
            Next {formatRelativeTime(info.next.scheduled_at, now)}
          </span>
        )}
      </div>

      <div className="mt-3 flex items-center gap-1.5 pt-1">
        <button
          type="button"
          onClick={() => previousStage && onMove(previousStage)}
          disabled={!previousStage || busy}
          aria-label={`Move ${lead.name} to the previous stage`}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 transition hover:bg-slate-100 disabled:opacity-40"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <select
          aria-label={`Move ${lead.name} to stage`}
          className={cn(selectClass, "rounded-lg py-1 text-xs font-bold text-slate-700")}
          value={stage}
          onChange={(e) => onMove(e.target.value as PipelineStage)}
          disabled={busy}
        >
          {PIPELINE_STAGES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => nextStage && onMove(nextStage)}
          disabled={!nextStage || busy}
          aria-label={`Move ${lead.name} to the next stage`}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 transition hover:bg-slate-100 disabled:opacity-40"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </li>
  );
}
