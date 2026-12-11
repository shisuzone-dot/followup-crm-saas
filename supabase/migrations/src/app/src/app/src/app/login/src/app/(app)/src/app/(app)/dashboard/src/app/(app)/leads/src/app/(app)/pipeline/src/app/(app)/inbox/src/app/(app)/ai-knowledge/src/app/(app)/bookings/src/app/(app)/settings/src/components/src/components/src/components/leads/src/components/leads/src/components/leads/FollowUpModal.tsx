"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, MessageCircle, Pause, Phone, Play, RotateCcw, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { LEAD_STATUSES, type Channel, type FollowUp, type Lead, type LeadStatus } from "@/lib/types";
import { formatDateTime, formatDuration, toLocalInputValue, toWhatsAppNumber } from "@/lib/utils";
import { btnPrimary, btnSecondary, inputClass } from "@/lib/ui";
import { useBusiness } from "../BusinessProvider";

type Preset = "2h" | "3d" | "1w" | "custom";

const PRESETS: { value: Preset; label: string }[] = [
  { value: "2h", label: "In 2 hours" },
  { value: "3d", label: "In 3 days" },
  { value: "1w", label: "Next week" },
  { value: "custom", label: "Custom" },
];

function presetDate(preset: Exclude<Preset, "custom">): Date {
  const d = new Date();
  if (preset === "2h") d.setHours(d.getHours() + 2);
  if (preset === "3d") d.setDate(d.getDate() + 3);
  if (preset === "1w") d.setDate(d.getDate() + 7);
  return d;
}

function errorMessage(err: unknown): string {
  if (err && typeof err === "object" && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  return "Something went wrong while saving.";
}

type Props = {
  lead: Lead;
  pending: FollowUp | null; // the pending follow-up being completed (if any)
  onClose: () => void;
  onSaved: () => void;
};

export default function FollowUpModal({ lead, pending, onClose, onSaved }: Props) {
  const { business, member, actorName } = useBusiness();

  // ---- Timer (timestamp-based, so it stays accurate even if the tab is throttled)
  const [running, setRunning] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const startedAtRef = useRef<number | null>(null);
  const accumulatedRef = useRef(0);

  const totalMs = () =>
    accumulatedRef.current + (startedAtRef.current ? Date.now() - startedAtRef.current : 0);

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setElapsedMs(totalMs()), 250);
    return () => clearInterval(id);
  }, [running]);

  function startTimer() {
    startedAtRef.current = Date.now();
    setRunning(true);
  }
  function pauseTimer() {
    if (startedAtRef.current) accumulatedRef.current += Date.now() - startedAtRef.current;
    startedAtRef.current = null;
    setRunning(false);
    setElapsedMs(accumulatedRef.current);
  }
  function resetTimer() {
    startedAtRef.current = null;
    accumulatedRef.current = 0;
    setRunning(false);
    setElapsedMs(0);
  }

  // ---- Form state
  const [contactChannel, setContactChannel] = useState<Channel>(pending?.channel ?? "call");
  const [outcome, setOutcome] = useState("");
  const [status, setStatus] = useState<LeadStatus>(lead.status ?? "New Lead");
  const [preset, setPreset] = useState<Preset>("3d");
  const [customAt, setCustomAt] = useState(() => toLocalInputValue(presetDate("3d")));
  const [nextChannel, setNextChannel] = useState<Channel>("call");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const needsNext = status !== "Closed";
  const dirty = outcome.trim().length > 0 || elapsedMs > 0 || running;

  function requestClose() {
    if (saving) return;
    if (dirty && !window.confirm("Discard this follow-up? The timer and notes will be lost.")) return;
    onClose();
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && requestClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ---- Save
  async function save() {
    setError(null);
    const note = outcome.trim();
    if (!note) return setError("Please write a short outcome note.");

    let nextAt: Date | null = null;
    if (needsNext) {
      nextAt = preset === "custom" ? new Date(customAt) : presetDate(preset);
      if (Number.isNaN(nextAt.getTime())) return setError("Choose a valid next follow-up date and time.");
      if (nextAt.getTime() <= Date.now()) return setError("The next follow-up must be in the future.");
    }

    setSaving(true);
    const durationSeconds = Math.round(totalMs() / 1000);
    const nowIso = new Date().toISOString();
    const assignedTo = lead.assigned_to ?? member?.id ?? null;

    try {
      // 1) Record the interaction in follow_ups
      if (pending) {
        const { error: e } = await supabase
          .from("follow_ups")
          .update({
            status: "completed",
            completed_at: nowIso,
            call_duration_seconds: durationSeconds,
            outcome_note: note,
            channel: contactChannel,
          })
          .eq("id", pending.id);
        if (e) throw e;
      } else {
        const { error: e } = await supabase.from("follow_ups").insert({
          business_id: business.id,
          lead_id: lead.id,
          assigned_to: assignedTo,
          channel: contactChannel,
          scheduled_at: nowIso,
          status: "completed",
          completed_at: nowIso,
          call_duration_seconds: durationSeconds,
          outcome_note: note,
        });
        if (e) throw e;
      }

      // 2) Schedule the next follow-up
      if (nextAt) {
        const { error: e } = await supabase.from("follow_ups").insert({
          business_id: business.id,
          lead_id: lead.id,
          assigned_to: assignedTo,
          channel: nextChannel,
          scheduled_at: nextAt.toISOString(),
          status: "pending",
        });
        if (e) throw e;
      }

      // 3) Update the lead
      const { error: leadErr } = await supabase
        .from("leads")
        .update({ status, last_contacted_at: nowIso })
        .eq("id", lead.id)
        .eq("business_id", business.id);
      if (leadErr) throw leadErr;

      // 4) Activity log
      const verb = contactChannel === "call" ? "Call" : "WhatsApp";
      const logs = [
        {
          business_id: business.id,
          lead_id: lead.id,
          actor_name: actorName,
          action_type: contactChannel === "call" ? "call_completed" : "whatsapp_completed",
          description: `${verb}${durationSeconds > 0 ? ` (${formatDuration(durationSeconds)})` : ""}: ${note}`,
        },
      ];
      if (status !== lead.status) {
        logs.push({
          business_id: business.id,
          lead_id: lead.id,
          actor_name: actorName,
          action_type: "status_changed",
          description: `Status changed from ${lead.status ?? "New Lead"} to ${status}`,
        });
      }
      if (nextAt) {
        logs.push({
          business_id: business.id,
          lead_id: lead.id,
          actor_name: actorName,
          action_type: "follow_up_scheduled",
          description: `Next ${nextChannel} follow-up scheduled for ${formatDateTime(nextAt.toISOString())}`,
        });
      }
      const { error: logErr } = await supabase.from("activity_logs").insert(logs);
      if (logErr) throw logErr;

      onSaved();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4">
      <div className="flex max-h-[95vh] w-full max-w-lg flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl">
        {/* Header */}
        <div className="flex items-start justify-between border-b p-4">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold">{lead.name}</h2>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-600">
              <span>{lead.phone}</span>
              <a
                href={`tel:${lead.phone}`}
                className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 hover:bg-slate-200"
              >
                <Phone className="h-3 w-3" /> Call
              </a>
              <a
                href={`https://wa.me/${toWhatsAppNumber(lead.phone)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-md bg-green-100 px-2 py-0.5 text-green-800 hover:bg-green-200"
              >
                <MessageCircle className="h-3 w-3" /> WhatsApp
              </a>
            </div>
            {lead.notes && <p className="mt-2 line-clamp-2 text-xs text-slate-500">{lead.notes}</p>}
          </div>
          <button onClick={requestClose} aria-label="Close" className="rounded-lg p-1 hover:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-5 overflow-y-auto p-4">
          {/* Timer */}
          <div className="rounded-xl bg-slate-900 p-4 text-center text-white">
            <p className="font-mono text-4xl tabular-nums">{formatDuration(elapsedMs / 1000)}</p>
            <div className="mt-3 flex justify-center gap-2">
              {running ? (
                <button
                  onClick={pauseTimer}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-1.5 text-sm font-medium text-slate-900"
                >
                  <Pause className="h-4 w-4" /> Pause
                </button>
              ) : (
                <button
                  onClick={startTimer}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-green-500 px-4 py-1.5 text-sm font-medium text-slate-900"
                >
                  <Play className="h-4 w-4" /> {elapsedMs > 0 ? "Resume" : "Start call timer"}
                </button>
              )}
              <button
                onClick={resetTimer}
                disabled={elapsedMs === 0 && !running}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-sm disabled:opacity-40"
              >
                <RotateCcw className="h-4 w-4" /> Reset
              </button>
            </div>
          </div>

          {/* Contacted via */}
          <Field label="Contacted via">
            <Segmented<Channel>
              value={contactChannel}
              onChange={setContactChannel}
              options={[
                { value: "call", label: "Call" },
                { value: "whatsapp", label: "WhatsApp" },
              ]}
            />
          </Field>

          {/* Outcome */}
          <Field label="Outcome note *">
            <textarea
              rows={3}
              className={inputClass}
              placeholder="What happened on this call / chat?"
              value={outcome}
              onChange={(e) => setOutcome(e.target.value)}
            />
          </Field>

          {/* Status */}
          <Field label="Lead status">
            <select className={inputClass} value={status} onChange={(e) => setStatus(e.target.value as LeadStatus)}>
              {LEAD_STATUSES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </Field>

          {/* Next follow-up */}
          {needsNext ? (
            <div className="space-y-3">
              <Field label="Next follow-up">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {PRESETS.map((p) => (
                    <button
                      key={p.value}
                      type="button"
                      onClick={() => setPreset(p.value)}
                      className={`rounded-lg border px-2 py-2 text-sm font-medium ${
                        preset === p.value
                          ? "border-blue-600 bg-blue-50 text-blue-700"
                          : "border-slate-300 text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </Field>
              {preset === "custom" && (
                <input
                  type="datetime-local"
                  className={inputClass}
                  min={toLocalInputValue(new Date())}
                  value={customAt}
                  onChange={(e) => setCustomAt(e.target.value)}
                />
              )}
              <Field label="Follow up via">
                <Segmented<Channel>
                  value={nextChannel}
                  onChange={setNextChannel}
                  options={[
                    { value: "call", label: "Call" },
                    { value: "whatsapp", label: "WhatsApp" },
                  ]}
                />
              </Field>
            </div>
          ) : (
            <p className="rounded-lg bg-green-50 p-3 text-sm text-green-800">
              Closed leads don&apos;t need a next follow-up.
            </p>
          )}

          {error && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
        </div>

        {/* Footer */}
        <div className="flex justify-end gap-2 border-t p-4">
          <button className={btnSecondary} onClick={requestClose} disabled={saving}>
            Cancel
          </button>
          <button
            className={btnPrimary}
            disabled={saving}
            onClick={async () => {
              if (running) pauseTimer();
              await save();
            }}
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save follow-up
          </button>
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="mb-1.5 block text-sm font-medium text-slate-700">{label}</label>
      {children}
    </div>
  );
}

function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
}) {
  return (
    <div className="inline-flex rounded-lg border border-slate-300 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={`rounded-md px-4 py-1.5 text-sm font-medium ${
            value === o.value ? "bg-blue-600 text-white" : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
