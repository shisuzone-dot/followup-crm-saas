"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, MessageCircle, Phone, Search } from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { FollowUp, Lead } from "@/lib/types";
import { formatDateTime, humanizeMs, toWhatsAppNumber } from "@/lib/utils";
import { btnPrimary, inputClass } from "@/lib/ui";
import { useBusiness } from "@/components/BusinessProvider";
import AddLeadForm from "@/components/leads/AddLeadForm";
import FollowUpModal from "@/components/leads/FollowUpModal";
import StatusBadge from "@/components/leads/StatusBadge";

type LeadState = "overdue" | "unscheduled" | "upcoming" | "closed";
type Row = { lead: Lead; next: FollowUp | null; state: LeadState };

export default function LeadsPage() {
  const { business } = useBusiness();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [pending, setPending] = useState<FollowUp[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<"overdue" | "all">("overdue");
  const [search, setSearch] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [active, setActive] = useState<{ lead: Lead; pending: FollowUp | null } | null>(null);

  const load = useCallback(async () => {
    const [leadsRes, fuRes] = await Promise.all([
      supabase
        .from("leads")
        .select("*")
        .eq("business_id", business.id)
        .order("created_at", { ascending: false })
        .limit(1000),
      supabase
        .from("follow_ups")
        .select("*")
        .eq("business_id", business.id)
        .eq("status", "pending")
        .order("scheduled_at", { ascending: true })
        .limit(1000),
    ]);
    if (leadsRes.error || fuRes.error) {
      setError((leadsRes.error ?? fuRes.error)!.message);
    } else {
      setError(null);
      setLeads(leadsRes.data as Lead[]);
      setPending(fuRes.data as FollowUp[]);
    }
    setNow(Date.now());
    setLoading(false);
  }, [business.id]);

  useEffect(() => {
    load();
  }, [load]);

  // Keep "overdue by" labels fresh
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  const rows = useMemo<Row[]>(() => {
    const nextByLead = new Map<string, FollowUp>(); // pending is sorted ascending → first = earliest
    for (const f of pending) if (f.lead_id && !nextByLead.has(f.lead_id)) nextByLead.set(f.lead_id, f);

    return leads.map((lead) => {
      const next = nextByLead.get(lead.id) ?? null;
      let state: LeadState;
      if (lead.status === "Closed") state = "closed";
      else if (!next) state = "unscheduled";
      else if (new Date(next.scheduled_at).getTime() < now) state = "overdue";
      else state = "upcoming";
      return { lead, next, state };
    });
  }, [leads, pending, now]);

  const overdue = useMemo(
    () =>
      rows
        .filter((r) => r.state === "overdue")
        .sort((a, b) => a.next!.scheduled_at.localeCompare(b.next!.scheduled_at)),
    [rows]
  );
  const unscheduled = useMemo(
    () =>
      rows
        .filter((r) => r.state === "unscheduled")
        .sort((a, b) => (a.lead.created_at ?? "").localeCompare(b.lead.created_at ?? "")),
    [rows]
  );
  const filteredAll = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      ({ lead }) =>
        lead.name.toLowerCase().includes(q) ||
        lead.phone.includes(q) ||
        (lead.email ?? "").toLowerCase().includes(q)
    );
  }, [rows, search]);

  function flash(message: string) {
    setNotice(message);
    setTimeout(() => setNotice(null), 3500);
  }

  function openLead(lead: Lead) {
    const next = pending.find((f) => f.lead_id === lead.id) ?? null;
    setActive({ lead, pending: next });
  }

  const needsAttention = overdue.length + unscheduled.length;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold">Leads &amp; Overdue</h1>
        <p className="text-sm text-slate-500">
          {loading ? "Loading…" : `${needsAttention} lead${needsAttention === 1 ? "" : "s"} need attention`}
        </p>
      </div>

      <AddLeadForm
        onCreated={(lead) => {
          flash(`${lead.name} added.`);
          load();
        }}
        onOpenExisting={openLead}
      />

      {notice && <p className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{notice}</p>}
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {/* Tabs */}
      <div className="flex gap-1 border-b">
        <TabButton active={tab === "overdue"} onClick={() => setTab("overdue")}>
          Overdue &amp; needs follow-up
          {needsAttention > 0 && (
            <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">
              {needsAttention}
            </span>
          )}
        </TabButton>
        <TabButton active={tab === "all"} onClick={() => setTab("all")}>
          All leads
          <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{leads.length}</span>
        </TabButton>
      </div>

      {loading ? (
        <div className="flex justify-center py-12 text-slate-400">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : tab === "overdue" ? (
        <div className="space-y-6">
          <Section title="Overdue follow-ups" count={overdue.length} empty="Nothing overdue. Nice work.">
            {overdue.map((r) => (
              <LeadRow key={r.lead.id} row={r} now={now} onOpen={() => openLead(r.lead)} />
            ))}
          </Section>
          <Section
            title="No follow-up scheduled"
            count={unscheduled.length}
            empty="Every open lead has a follow-up scheduled."
          >
            {unscheduled.map((r) => (
              <LeadRow key={r.lead.id} row={r} now={now} onOpen={() => openLead(r.lead)} />
            ))}
          </Section>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              className={`${inputClass} pl-9`}
              placeholder="Search name, phone or email"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {filteredAll.length === 0 ? (
            <Empty text={leads.length === 0 ? "No leads yet. Add your first one above." : "No matches."} />
          ) : (
            <ul className="space-y-2">
              {filteredAll.map((r) => (
                <LeadRow key={r.lead.id} row={r} now={now} onOpen={() => openLead(r.lead)} />
              ))}
            </ul>
          )}
        </div>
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
            load();
          }}
        />
      )}
    </div>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${
        active ? "border-blue-600 text-blue-700" : "border-transparent text-slate-500 hover:text-slate-700"
      }`}
    >
      {children}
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
  children: React.ReactNode;
}) {
  return (
    <section>
      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">
        {title} · {count}
      </h2>
      {count === 0 ? <Empty text={empty} /> : <ul className="space-y-2">{children}</ul>}
    </section>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <p className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
      {text}
    </p>
  );
}

function LeadRow({ row, now, onOpen }: { row: Row; now: number; onOpen: () => void }) {
  const { lead, next, state } = row;

  let timing: React.ReactNode = null;
  if (state === "overdue" && next) {
    timing = (
      <span className="text-red-600">
        Overdue by {humanizeMs(now - new Date(next.scheduled_at).getTime())}
        <span className="text-slate-500"> · was due {formatDateTime(next.scheduled_at)} ({next.channel})</span>
      </span>
    );
  } else if (state === "unscheduled") {
    timing = <span className="text-amber-700">No follow-up scheduled</span>;
  } else if (state === "upcoming" && next) {
    timing = (
      <span className="text-slate-500">
        Next: {formatDateTime(next.scheduled_at)} ({next.channel}) · in{" "}
        {humanizeMs(new Date(next.scheduled_at).getTime() - now)}
      </span>
    );
  } else if (state === "closed") {
    timing = <span className="text-green-700">Closed</span>;
  }

  return (
    <li className="flex flex-col gap-3 rounded-xl border bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate font-medium">{lead.name}</span>
          <StatusBadge status={lead.status} />
        </div>
        <p className="mt-0.5 text-sm text-slate-600">
          {lead.phone}
          {lead.email ? ` · ${lead.email}` : ""}
        </p>
        <p className="mt-1 text-xs">{timing}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <a
          href={`tel:${lead.phone}`}
          aria-label={`Call ${lead.name}`}
          className="rounded-lg border border-slate-300 p-2 text-slate-600 hover:bg-slate-50"
        >
          <Phone className="h-4 w-4" />
        </a>
        <a
          href={`https://wa.me/${toWhatsAppNumber(lead.phone)}`}
          target="_blank"
          rel="noreferrer"
          aria-label={`WhatsApp ${lead.name}`}
          className="rounded-lg border border-slate-300 p-2 text-green-700 hover:bg-green-50"
        >
          <MessageCircle className="h-4 w-4" />
        </a>
        <button className={btnPrimary} onClick={onOpen}>
          Follow up
        </button>
      </div>
    </li>
  );
}
