"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Loader2, MessageCircle, Pause, Phone, Play, RotateCcw, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { LEAD_STATUSES, type Channel, type FollowUp, type Lead, type LeadStatus } from "@/lib/types";
import {
  addDays,
  addHours,
  formatDateTime,
  formatDuration,
  formatOverdueBy,
  formatPhoneDisplay,
  formatRelativeTime,
  isClosedStatus,
  toLocalInputValue,
  toWhatsAppNumber,
} from "@/lib/utils";
import {
  alertClass,
  btnPrimary,
  btnSecondary,
  button,
  cn,
  inputClass,
  labelClass,
  modalBodyClass,
  modalFooterClass,
  modalHeaderClass,
  modalOverlayClass,
  modalPanelClass,
  modalTitleClass,
  selectClass,
  textareaClass,
} from "@/lib/ui";
import { useBusiness } from "@/components/BusinessProvider";

type Preset = "2h" | "3d" | "1w" | "custom";

const PRESETS: { value: Preset; label: string }[] = [
  { value: "2h", label: "In 2 hours" },
  { value: "3d", label: "In 3 days" },
  { value: "1w", label: "Next week" },
  { value: "custom", label: "Custom" },
];

const CHANNEL_OPTIONS: { value: Channel; label: string }[] = [
  { value: "call", label: "Call" },
  { value: "whatsapp", label: "WhatsApp" },
];

type LogRow = {
  business_id: string;
  lead_id: string;
  actor_name: string;
  action_type: string;
  description: string;
};

function presetDate(preset: Exclude<Preset, "custom">): Date {
  const now = new Date();
  if (preset === "2h") return addHours(now, 2);
  if (preset === "3d") return addDays(now, 3);
  return addDays(now, 7);
}

/** Supabase errors are plain objects (not Error instances), so read `.message` safely. */
function errorMessage(err: unknown): string {
  if (err && typeof err === "object" && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  return "Something went wrong while saving.";
}

type Props = {
  lead: Lead;
  /** The pending follow-up being completed, if the lead has one. */
  pending: FollowUp | null;
  onClose: () => void;
  onSaved: () => void;
};

export default function FollowUpModal({ lead, pending, onClose, onSaved }: Props) {
  const { business, member, actorName } = useBusiness();
  const uid = useId();

  /* ------------------------------ Call timer ------------------------------ */
  // Timestamp-based, so it stays accurate even when the browser throttles background tabs.
  const [running, setRunning] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const startedAtRef = useRef<number | null>(null);
  const accumulatedRef = useRef(0);

  function readTotalMs(): number {
    return accumulatedRef.current + (startedAtRef.current !== null ? Date.now() - startedAtRef.current : 0);
  }

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setElapsedMs(readTotalMs()), 250);
    return () => window.clearInterval(id);
  }, [running]);

  function startTimer() {
    startedAtRef.current = Date.now();
    setRunning(true);
  }

  function pauseTimer() {
    if (startedAtRef.current !== null) accumulatedRef.current += Date.now() - startedAtRef.current;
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

  /* ------------------------------ Form state ------------------------------ */
  const [contactChannel, setContactChannel] = useState<Channel>(pending?.channel ?? "call");
  const [outcome, setOutcome] = useState("");
  const [status, setStatus] = useState<LeadStatus>(lead.status ?? "New Lead");
  const [preset, setPreset] = useState<Preset>("3d");
  const [customAt, setCustomAt] = useState(() => toLocalInputValue(presetDate("3d")));
  const [nextChannel, setNextChannel] = useState<Channel>("call");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const needsNext = !isClosedStatus(status);
  const dirty = outcome.trim().length > 0 || elapsedMs > 0 || running;

  function resolveNextAt(): Date | null {
    if (!needsNext) return null;
    return preset === "custom" ? new Date(customAt) : presetDate(preset);
  }

  const previewDate = resolveNextAt();
  const previewValid = previewDate !== null && !Number.isNaN(previewDate.getTime());
  const overdueLabel = pending ? formatOverdueBy(pending) : "";

  /* ------------------------------ Closing -------------------------------- */
  function requestClose() {
    if (saving) return;
    if (dirty && !window.confirm("Discard this follow-up? The timer and notes will be lost.")) return;
    onClose();
  }

  // Escape closes the modal (re-registered every render so it always sees the latest state)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") requestClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  // Lock page scroll while the modal is open
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  /* -------------------------------- Save --------------------------------- */
  async function save() {
    if (saving) return;
    setError(null);

    const note = outcome.trim();
    if (!note) {
      setError("Please write a short outcome note.");
      return;
    }

    const nextAt = resolveNextAt();
    if (needsNext) {
      if (!nextAt || Number.isNaN(nextAt.getTime())) {
        setError("Choose a valid next follow-up date and time.");
        return;
      }
      if (nextAt.getTime() <= Date.now()) {
        setError("The next follow-up must be in the future.");
        return;
      }
    }

    if (running) pauseTimer();

    setSaving(true);
    const durationSeconds = Math.round(readTotalMs() / 1000);
    const nowIso = new Date().toISOString();
    const assignedTo = lead.assigned_to ?? member?.id ?? null;
    const previousStatus: LeadStatus = lead.status ?? "New Lead";

    try {
      // 1) Record this interaction in follow_ups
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
      const logs: LogRow[] = [
        {
          business_id: business.id,
          lead_id: lead.id,
          actor_name: actorName,
          action_type: contactChannel === "call" ? "call_completed" : "whatsapp_completed",
          description: `${verb}${durationSeconds > 0 ? ` (${formatDuration(durationSeconds)})` : ""}: ${note}`,
        },
      ];
      if (status !== previousStatus) {
        logs.push({
          business_id: business.id,
          lead_id: lead.id,
          actor_name: actorName,
          action_type: "status_changed",
          description: `Status changed from ${previousStatus} to ${status}`,
        });
      }
      if (nextAt) {
        logs.push({
          business_id: business.id,
          lead_id: lead.id,
          actor_name: actorName,
          action_type: "follow_up_scheduled",
          description: `Next ${nextChannel} follow-up scheduled for ${formatDateTime(nextAt)}`,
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

  /* -------------------------------- Render -------------------------------- */
  return (
    <div
      className={modalOverlayClass}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-labelledby={`${uid}-title`} className={modalPanelClass}>
        {/* Header */}
        <div className={modalHeaderClass}>
          <div className="min-w-0">
            <h2 id={`${uid}-title`} className={modalTitleClass}>
              {lead.name}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-600">
              <span>{formatPhoneDisplay(lead.phone)}</span>
              <a href={`tel:${lead.phone}`} className={button("secondary", "sm")}>
                <Phone className="h-3 w-3" /> Call
              </a>
              <a
                href={`https://wa.me/${toWhatsAppNumber(lead.phone)}`}
                target="_blank"
                rel="noreferrer"
                className={button("secondary", "sm")}
              >
                <MessageCircle className="h-3 w-3" /> WhatsApp
              </a>
            </div>
            {pending && (
              <p className="mt-2 text-xs text-slate-500">
                Scheduled {formatDateTime(pending.scheduled_at)} ({pending.channel ?? "call"})
                {overdueLabel && <span className="ml-1 font-medium text-red-600">· {overdueLabel}</span>}
              </p>
            )}
            {lead.last_contacted_at && (
              <p className="mt-0.5 text-xs text-slate-500">
                Last contacted {formatRelativeTime(lead.last_contacted_at)}
              </p>
            )}
            {lead.notes && <p className="mt-2 line-clamp-2 text-xs text-slate-500">{lead.notes}</p>}
          </div>
          <button
            type="button"
            onClick={requestClose}
            disabled={saving}
            aria-label="Close"
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className={modalBodyClass}>
          {/* Timer */}
          <div className="rounded-xl bg-slate-900 p-4 text-center text-white">
            <p className="font-mono text-4xl tabular-nums" aria-live="off">
              {formatDuration(elapsedMs / 1000)}
            </p>
            <div className="mt-3 flex justify-center gap-2">
              {running ? (
                <button
                  type="button"
                  onClick={pauseTimer}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-1.5 text-sm font-medium text-slate-900"
                >
                  <Pause className="h-4 w-4" /> Pause
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startTimer}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-green-500 px-4 py-1.5 text-sm font-medium text-slate-900"
                >
                  <Play className="h-4 w-4" /> {elapsedMs > 0 ? "Resume" : "Start call timer"}
                </button>
              )}
              <button
                type="button"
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
            <Segmented value={contactChannel} onChange={setContactChannel} options={CHANNEL_OPTIONS} disabled={saving} />
          </Field>

          {/* Outcome */}
          <div>
            <label htmlFor={`${uid}-outcome`} className={labelClass}>
              Outcome note *
            </label>
            <textarea
              id={`${uid}-outcome`}
              rows={3}
              className={textareaClass}
              placeholder="What happened on this call / chat?"
              value={outcome}
              onChange={(e) => setOutcome(e.target.value)}
              disabled={saving}
            />
          </div>

          {/* Status */}
          <div>
            <label htmlFor={`${uid}-status`} className={labelClass}>
              Lead status
            </label>
            <select
              id={`${uid}-status`}
              className={selectClass}
              value={status}
              onChange={(e) => setStatus(e.target.value as LeadStatus)}
              disabled={saving}
            >
              {LEAD_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          {/* Next follow-up */}
          {needsNext ? (
            <div className="space-y-3">
              <Field label="Next follow-up">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {PRESETS.map((p) => (
                    <button
                      key={p.value}
                      type="button"
                      aria-pressed={preset === p.value}
                      onClick={() => setPreset(p.value)}
                      disabled={saving}
                      className={cn(
                        "rounded-lg border px-2 py-2 text-sm font-medium transition-colors disabled:opacity-60",
                        preset === p.value
                          ? "border-[var(--brand-color,#2563eb)] bg-slate-50 text-slate-900 ring-1 ring-[var(--brand-color,#2563eb)]"
                          : "border-slate-300 text-slate-700 hover:bg-slate-50"
                      )}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </Field>

              {preset === "custom" && (
                <input
                  type="datetime-local"
                  aria-label="Custom follow-up date and time"
                  className={inputClass}
                  min={toLocalInputValue(new Date())}
                  value={customAt}
                  onChange={(e) => setCustomAt(e.target.value)}
                  disabled={saving}
                />
              )}

              {previewValid && previewDate && (
                <p className="text-xs text-slate-500">Scheduled for {formatDateTime(previewDate)}</p>
              )}

              <Field label="Follow up via">
                <Segmented value={nextChannel} onChange={setNextChannel} options={CHANNEL_OPTIONS} disabled={saving} />
              </Field>
            </div>
          ) : (
            <p className={alertClass("success")}>Closed leads don&apos;t need a next follow-up.</p>
          )}

          {error && (
            <p role="alert" className={alertClass("error")}>
              {error}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className={modalFooterClass}>
          <button type="button" className={btnSecondary} onClick={requestClose} disabled={saving}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} onClick={save} disabled={saving}>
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
      <span className={cn(labelClass, "mb-1.5")}>{label}</span>
      {children}
    </div>
  );
}

function Segmented<T extends string>({
  value,
  onChange,
  options,
  disabled,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  disabled?: boolean;
}) {
  return (
    <div className="inline-flex rounded-lg border border-slate-300 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          disabled={disabled}
          className={cn(
            "rounded-md px-4 py-1.5 text-sm font-medium transition-colors disabled:opacity-60",
            value === o.value
              ? "bg-[var(--brand-color,#2563eb)] text-[var(--brand-contrast,#ffffff)]"
              : "text-slate-600 hover:bg-slate-100"
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
