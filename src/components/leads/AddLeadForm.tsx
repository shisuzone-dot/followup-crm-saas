"use client";

import { useId, useState, type FormEvent } from "react";
import { AlertTriangle, ChevronDown, Loader2, Plus } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { LEAD_STATUSES, type Lead, type LeadStatus } from "@/lib/types";
import { isValidPhone, normalizePhone } from "@/lib/utils";
import {
  alertClass,
  btnPrimary,
  btnSecondary,
  cardClass,
  cn,
  helpTextClass,
  inputClass,
  labelClass,
  selectClass,
  textareaClass,
} from "@/lib/ui";
import { useBusiness } from "@/components/BusinessProvider";
import StatusBadge from "./StatusBadge";

type Props = {
  /** Called after a lead has been created. */
  onCreated: (lead: Lead) => void;
  /** Called when the user chooses to open the follow-up of an already existing lead (duplicate phone). */
  onOpenExisting: (lead: Lead) => void;
  defaultOpen?: boolean;
};

type FormState = {
  name: string;
  phone: string;
  email: string;
  source: string;
  status: LeadStatus;
  notes: string;
};

const SOURCE_OPTIONS = [
  { value: "manual", label: "Manual entry" },
  { value: "facebook", label: "Facebook" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "website", label: "Website" },
  { value: "referral", label: "Referral" },
  { value: "walk_in", label: "Walk-in" },
  { value: "other", label: "Other" },
] as const;

const EMPTY: FormState = {
  name: "",
  phone: "",
  email: "",
  source: "manual",
  status: "New Lead",
  notes: "",
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sourceLabel(value: string): string {
  return SOURCE_OPTIONS.find((s) => s.value === value)?.label ?? value;
}

export default function AddLeadForm({ onCreated, onOpenExisting, defaultOpen = true }: Props) {
  const { business, member, actorName } = useBusiness();
  const uid = useId();
  const [open, setOpen] = useState(defaultOpen);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState<Lead | null>(null);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  const normalizedPhone = normalizePhone(form.phone);
  const showNormalized = normalizedPhone !== "" && normalizedPhone !== form.phone.trim();

  async function findByPhone(phone: string) {
    return supabase
      .from("leads")
      .select("*")
      .eq("business_id", business.id)
      .eq("phone", phone)
      .maybeSingle();
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setDuplicate(null);

    const name = form.name.trim();
    const phone = normalizePhone(form.phone);
    const email = form.email.trim();

    if (!name) return setError("Name is required.");
    if (!isValidPhone(phone)) return setError("Enter a valid phone number.");
    if (email && !EMAIL_RE.test(email)) return setError("Enter a valid email address or leave it empty.");

    setBusy(true);
    try {
      // 1) Friendly duplicate pre-check on the normalized number
      const { data: existing, error: lookupErr } = await findByPhone(phone);
      if (lookupErr) {
        setError(lookupErr.message);
        return;
      }
      if (existing) {
        setDuplicate(existing as Lead);
        return;
      }

      // 2) Insert. The unique index on (business_id, phone) is the real guard against races.
      const { data: lead, error: insertErr } = await supabase
        .from("leads")
        .insert({
          business_id: business.id,
          assigned_to: member?.id ?? null,
          name,
          phone,
          email: email || null,
          notes: form.notes.trim() || null,
          status: form.status,
          source: form.source,
        })
        .select("*")
        .single();

      if (insertErr || !lead) {
        if (insertErr?.code === "23505") {
          const { data: again } = await findByPhone(phone);
          if (again) setDuplicate(again as Lead);
          else setError("A lead with this phone number already exists.");
        } else {
          setError(insertErr?.message ?? "Could not add the lead.");
        }
        return;
      }

      // 3) Activity log (the lead already exists, so a log failure must not block the flow)
      await supabase.from("activity_logs").insert({
        business_id: business.id,
        lead_id: lead.id,
        actor_name: actorName,
        action_type: "lead_created",
        description: `Lead added (source: ${sourceLabel(form.source)}, status: ${form.status})`,
      });

      setForm(EMPTY);
      onCreated(lead as Lead);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={cardClass}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between px-4 py-3 text-left"
      >
        <span className="flex items-center gap-2 font-medium text-slate-900">
          <Plus className="h-4 w-4" /> Add lead
        </span>
        <ChevronDown className={cn("h-4 w-4 text-slate-500 transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <form onSubmit={handleSubmit} noValidate className="space-y-3 border-t border-slate-200 p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor={`${uid}-name`} className={labelClass}>
                Name *
              </label>
              <input
                id={`${uid}-name`}
                className={inputClass}
                autoComplete="off"
                value={form.name}
                onChange={(e) => update("name", e.target.value)}
                disabled={busy}
              />
            </div>

            <div>
              <label htmlFor={`${uid}-phone`} className={labelClass}>
                Phone *
              </label>
              <input
                id={`${uid}-phone`}
                className={inputClass}
                inputMode="tel"
                autoComplete="off"
                placeholder="01XXXXXXXXX or +8801XXXXXXXXX"
                value={form.phone}
                onChange={(e) => {
                  update("phone", e.target.value);
                  setDuplicate(null);
                }}
                disabled={busy}
              />
              {showNormalized && <p className={helpTextClass}>Will be saved as {normalizedPhone}</p>}
            </div>

            <div>
              <label htmlFor={`${uid}-email`} className={labelClass}>
                Email
              </label>
              <input
                id={`${uid}-email`}
                type="email"
                inputMode="email"
                autoComplete="off"
                className={inputClass}
                value={form.email}
                onChange={(e) => update("email", e.target.value)}
                disabled={busy}
              />
            </div>

            <div>
              <label htmlFor={`${uid}-source`} className={labelClass}>
                Source
              </label>
              <select
                id={`${uid}-source`}
                className={selectClass}
                value={form.source}
                onChange={(e) => update("source", e.target.value)}
                disabled={busy}
              >
                {SOURCE_OPTIONS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor={`${uid}-status`} className={labelClass}>
                Status
              </label>
              <select
                id={`${uid}-status`}
                className={selectClass}
                value={form.status}
                onChange={(e) => update("status", e.target.value as LeadStatus)}
                disabled={busy}
              >
                {LEAD_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor={`${uid}-notes`} className={labelClass}>
              Notes
            </label>
            <textarea
              id={`${uid}-notes`}
              rows={2}
              className={textareaClass}
              value={form.notes}
              onChange={(e) => update("notes", e.target.value)}
              disabled={busy}
            />
          </div>

          {error && (
            <p role="alert" className={alertClass("error")}>
              {error}
            </p>
          )}

          {duplicate && (
            <div
              role="alert"
              className={cn(
                alertClass("warning"),
                "flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
              )}
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-medium">This phone number is already in your CRM.</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-2">
                    <span>
                      {duplicate.name} · {duplicate.phone}
                    </span>
                    <StatusBadge status={duplicate.status} />
                  </p>
                </div>
              </div>
              <button type="button" className={btnSecondary} onClick={() => onOpenExisting(duplicate)}>
                Open follow-up
              </button>
            </div>
          )}

          <div className="flex justify-end">
            <button type="submit" className={btnPrimary} disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} Add lead
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
