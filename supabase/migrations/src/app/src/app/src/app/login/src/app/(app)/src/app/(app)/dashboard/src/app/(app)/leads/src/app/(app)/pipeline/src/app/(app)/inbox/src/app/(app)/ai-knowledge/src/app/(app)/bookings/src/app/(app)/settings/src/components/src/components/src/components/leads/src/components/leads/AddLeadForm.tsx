"use client";

import { useState } from "react";
import { AlertTriangle, ChevronDown, Loader2, Plus } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { LEAD_STATUSES, type Lead, type LeadStatus } from "@/lib/types";
import { isValidPhone, normalizePhone } from "@/lib/utils";
import { btnPrimary, btnSecondary, inputClass } from "@/lib/ui";
import { useBusiness } from "../BusinessProvider";
import StatusBadge from "./StatusBadge";

type Props = {
  onCreated: (lead: Lead) => void;
  onOpenExisting: (lead: Lead) => void;
};

const EMPTY = { name: "", phone: "", email: "", notes: "", status: "New Lead" as LeadStatus };

export default function AddLeadForm({ onCreated, onOpenExisting }: Props) {
  const { business, member, actorName } = useBusiness();
  const [open, setOpen] = useState(true);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState<Lead | null>(null);

  const set = <K extends keyof typeof EMPTY>(key: K, value: (typeof EMPTY)[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  async function findByPhone(phone: string) {
    return supabase
      .from("leads")
      .select("*")
      .eq("business_id", business.id)
      .eq("phone", phone)
      .maybeSingle();
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setDuplicate(null);

    const name = form.name.trim();
    const phone = normalizePhone(form.phone);
    if (!name) return setError("Name is required.");
    if (!isValidPhone(phone)) return setError("Enter a valid phone number.");

    setBusy(true);

    // 1) Friendly pre-check
    const { data: existing, error: lookupErr } = await findByPhone(phone);
    if (lookupErr) {
      setBusy(false);
      return setError(lookupErr.message);
    }
    if (existing) {
      setDuplicate(existing as Lead);
      setBusy(false);
      return;
    }

    // 2) Insert (the unique index on business_id + phone is the real guard)
    const { data: lead, error: insertErr } = await supabase
      .from("leads")
      .insert({
        business_id: business.id,
        assigned_to: member?.id ?? null,
        name,
        phone,
        email: form.email.trim() || null,
        notes: form.notes.trim() || null,
        status: form.status,
        source: "manual",
      })
      .select("*")
      .single();

    if (insertErr || !lead) {
      if (insertErr?.code === "23505") {
        // Someone else added the same number between our check and insert
        const { data: again } = await findByPhone(phone);
        if (again) setDuplicate(again as Lead);
        else setError("A lead with this phone number already exists.");
      } else {
        setError(insertErr?.message ?? "Could not add the lead.");
      }
      setBusy(false);
      return;
    }

    await supabase.from("activity_logs").insert({
      business_id: business.id,
      lead_id: lead.id,
      actor_name: actorName,
      action_type: "lead_created",
      description: `Lead added manually (status: ${form.status})`,
    });

    setForm(EMPTY);
    setBusy(false);
    onCreated(lead as Lead);
  }

  return (
    <section className="rounded-xl border bg-white">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between px-4 py-3 text-left"
      >
        <span className="flex items-center gap-2 font-medium">
          <Plus className="h-4 w-4" /> Add lead
        </span>
        <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <form onSubmit={submit} className="space-y-3 border-t p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Name *</label>
              <input className={inputClass} value={form.name} onChange={(e) => set("name", e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Phone *</label>
              <input
                className={inputClass}
                inputMode="tel"
                placeholder="01XXXXXXXXX or +8801XXXXXXXXX"
                value={form.phone}
                onChange={(e) => {
                  set("phone", e.target.value);
                  setDuplicate(null);
                }}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Email</label>
              <input type="email" className={inputClass} value={form.email} onChange={(e) => set("email", e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Status</label>
              <select
                className={inputClass}
                value={form.status}
                onChange={(e) => set("status", e.target.value as LeadStatus)}
              >
                {LEAD_STATUSES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">Notes</label>
            <textarea rows={2} className={inputClass} value={form.notes} onChange={(e) => set("notes", e.target.value)} />
          </div>

          {error && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}

          {duplicate && (
            <div className="flex flex-col gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-medium">This phone number is already in your CRM.</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-2">
                    {duplicate.name} · {duplicate.phone} <StatusBadge status={duplicate.status} />
                  </p>
                </div>
              </div>
              <button type="button" className={btnSecondary} onClick={() => onOpenExisting(duplicate)}>
                Open follow-up
              </button>
            </div>
          )}

          <div className="flex justify-end">
            <button className={btnPrimary} disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} Add lead
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
