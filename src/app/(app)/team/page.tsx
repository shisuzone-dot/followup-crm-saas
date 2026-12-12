"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Loader2, Palette, Plus, Trash2, UserPlus, Users, Webhook } from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { TeamMember, TeamRole } from "@/lib/types";
import { formatDateTime, formatNumber } from "@/lib/utils";
import {
  alertClass,
  badgeClass,
  button,
  cn,
  emptyStateClass,
  inputClass,
  selectClass,
} from "@/lib/ui";
import { DEFAULT_PRIMARY_COLOR, sanitizeColor, useBusiness } from "@/components/BusinessProvider";

function errorMessage(err: unknown): string {
  if (err && typeof err === "object" && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  return "Something went wrong.";
}

export default function TeamPage() {
  const { business, refresh, actorName } = useBusiness();
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<TeamRole>("sales_executive");
  const [adding, setAdding] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const [primaryColor, setPrimaryColor] = useState(() => sanitizeColor(business.primary_color));
  const [discordUrl, setDiscordUrl] = useState(business.discord_webhook_url ?? "");
  const [savingSettings, setSavingSettings] = useState(false);

  const noticeTimer = useRef<number | null>(null);

  useEffect(() => {
    setPrimaryColor(sanitizeColor(business.primary_color));
    setDiscordUrl(business.discord_webhook_url ?? "");
  }, [business.id, business.primary_color, business.discord_webhook_url]);

  const flash = useCallback((msg: string) => {
    setNotice(msg);
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 3500);
  }, []);

  useEffect(
    () => () => {
      if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    },
    []
  );

  const loadMembers = useCallback(async () => {
    setError(null);
    const { data, error: fetchErr } = await supabase
      .from("team_members")
      .select("*")
      .eq("business_id", business.id)
      .order("created_at", { ascending: true });

    if (fetchErr) {
      setError(fetchErr.message);
    } else {
      setMembers((data ?? []) as TeamMember[]);
    }
    setLoading(false);
  }, [business.id]);

  useEffect(() => {
    setLoading(true);
    void loadMembers();
  }, [loadMembers]);

  async function handleAddMember(e: FormEvent) {
    e.preventDefault();
    if (adding) return;
    setError(null);

    const trimmedName = name.trim();
    const trimmedEmail = email.trim().toLowerCase();

    if (!trimmedName) {
      setError("Member name is required.");
      return;
    }
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError("Enter a valid email address.");
      return;
    }

    setAdding(true);
    try {
      const { data: created, error: insErr } = await supabase
        .from("team_members")
        .insert({
          business_id: business.id,
          user_id: null,
          name: trimmedName,
          email: trimmedEmail,
          role,
          status: "invited",
        })
        .select("*")
        .single();

      if (insErr || !created) throw insErr ?? new Error("Could not add team member.");

      setMembers((prev) => [...prev, created as TeamMember]);
      setName("");
      setEmail("");
      setRole("sales_executive");
      flash(`${trimmedName} added to ${business.name}.`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setAdding(false);
    }
  }

  async function handleRoleChange(memberId: string, nextRole: TeamRole) {
    setError(null);
    const prevList = members;
    setMembers((prev) => prev.map((m) => (m.id === memberId ? { ...m, role: nextRole } : m)));

    try {
      const { error: updErr } = await supabase
        .from("team_members")
        .update({ role: nextRole })
        .eq("id", memberId)
        .eq("business_id", business.id);
      if (updErr) throw updErr;
      flash("Team member role updated.");
    } catch (err) {
      setMembers(prevList);
      setError(errorMessage(err));
    }
  }

  async function handleRemoveMember(member: TeamMember) {
    if (removingId === member.id) return;
    if (!window.confirm(`Remove ${member.name} (${member.email}) from ${business.name}?`)) return;

    setError(null);
    setRemovingId(member.id);
    try {
      const { error: delErr } = await supabase
        .from("team_members")
        .delete()
        .eq("id", member.id)
        .eq("business_id", business.id);
      if (delErr) throw delErr;

      setMembers((prev) => prev.filter((m) => m.id !== member.id));
      flash(`${member.name} removed by ${actorName}.`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setRemovingId(null);
    }
  }

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    if (savingSettings) return;
    setError(null);
    setSavingSettings(true);

    const safeColor = sanitizeColor(primaryColor);
    const trimmedWebhook = discordUrl.trim() || null;

    try {
      const { error: updErr } = await supabase
        .from("businesses")
        .update({
          primary_color: safeColor,
          discord_webhook_url: trimmedWebhook,
        })
        .eq("id", business.id);

      if (updErr) throw updErr;

      await refresh();
      flash("Workspace branding & notification settings saved.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSavingSettings(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* VIP Team Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-indigo-100/90 bg-gradient-to-r from-white via-indigo-50/50 to-purple-50/50 p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="mb-1 inline-flex items-center gap-1.5 rounded-full bg-indigo-600/10 px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-indigo-700">
            <Users className="h-3.5 w-3.5 text-indigo-600" /> Team &amp; Workspace Settings
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            Team &amp; Settings
          </h1>
          <p className="mt-0.5 text-sm font-semibold text-slate-600">
            {loading
              ? "Loading…"
              : `${formatNumber(members.length)} team member${members.length === 1 ? "" : "s"} in ${business.name}`}
          </p>
        </div>

        <span className="inline-flex items-center gap-1.5 self-start rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-1.5 text-xs font-extrabold text-indigo-700 sm:self-auto">
          {formatNumber(members.length)} Members
        </span>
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
              void loadMembers();
            }}
          >
            Retry
          </button>
        </div>
      )}

      {/* Invite / add team member */}
      <section className="overflow-hidden rounded-2xl border border-sky-200/80 bg-white shadow-xs">
        <div className="flex items-center gap-2 border-b border-sky-100 bg-gradient-to-r from-sky-50/90 via-white to-white px-5 py-3.5">
          <span className="h-2.5 w-2.5 rounded-full bg-sky-500" />
          <h2 className="flex items-center gap-2 text-sm font-extrabold tracking-tight text-slate-900">
            <UserPlus className="h-4 w-4 text-sky-600" /> Invite team member
          </h2>
        </div>

        <form onSubmit={handleAddMember} noValidate className="grid gap-4 p-5 sm:grid-cols-4">
          <div>
            <label htmlFor="tm-name" className="mb-1.5 block text-xs font-extrabold uppercase tracking-wide text-slate-600">
              Name *
            </label>
            <input
              id="tm-name"
              className={cn(inputClass, "rounded-xl border-slate-200 bg-slate-50/60 font-semibold focus:bg-white")}
              placeholder="Full name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={adding}
            />
          </div>

          <div>
            <label htmlFor="tm-email" className="mb-1.5 block text-xs font-extrabold uppercase tracking-wide text-slate-600">
              Email *
            </label>
            <input
              id="tm-email"
              type="email"
              className={cn(inputClass, "rounded-xl border-slate-200 bg-slate-50/60 font-semibold focus:bg-white")}
              placeholder="member@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={adding}
            />
          </div>

          <div>
            <label htmlFor="tm-role" className="mb-1.5 block text-xs font-extrabold uppercase tracking-wide text-slate-600">
              Role
            </label>
            <select
              id="tm-role"
              className={cn(selectClass, "rounded-xl border-slate-200 bg-slate-50/60 font-bold text-slate-700")}
              value={role}
              onChange={(e) => setRole(e.target.value as TeamRole)}
              disabled={adding}
            >
              <option value="sales_executive">Sales Executive</option>
              <option value="admin">Admin</option>
            </select>
          </div>

          <div className="flex items-end">
            <button
              type="submit"
              style={{
                backgroundColor: "var(--brand-color, #2563eb)",
                color: "var(--brand-contrast, #ffffff)",
              }}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-extrabold shadow-xs transition hover:brightness-110 disabled:opacity-50"
              disabled={adding}
            >
              {adding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              Add member
            </button>
          </div>
        </form>
      </section>

      {/* Team list */}
      <section className="overflow-hidden rounded-2xl border border-indigo-200/80 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-indigo-100 bg-gradient-to-r from-indigo-50/90 via-white to-white px-5 py-3.5">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-indigo-500" />
            <h2 className="flex items-center gap-2 text-sm font-extrabold tracking-tight text-slate-900">
              <Users className="h-4 w-4 text-indigo-600" /> Team members ({formatNumber(members.length)})
            </h2>
          </div>
        </div>

        <div className="p-4 sm:p-5">
          {loading ? (
            <div className="flex justify-center py-10 text-indigo-600">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
          ) : members.length === 0 ? (
            <p className={cn(emptyStateClass, "rounded-xl bg-slate-50/70 font-semibold text-slate-600")}>
              No team members found for this workspace yet.
            </p>
          ) : (
            <ul className="space-y-3">
              {members.map((m) => {
                const currentRole: TeamRole = m.role ?? "sales_executive";
                const busy = removingId === m.id;
                return (
                  <li
                    key={m.id}
                    className="flex flex-col gap-3 rounded-xl border border-l-4 border-slate-200/90 border-l-indigo-500 bg-white p-4 shadow-2xs transition-all hover:border-indigo-200 hover:shadow-sm sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-extrabold tracking-tight text-slate-900 sm:text-base">
                          {m.name}
                        </span>
                        <span className={cn(badgeClass(m.status === "active" ? "green" : "amber"), "font-bold")}>
                          {m.status ?? "invited"}
                        </span>
                      </div>
                      <p className="mt-0.5 text-sm font-semibold text-slate-600">{m.email}</p>
                      {m.created_at && (
                        <p className="mt-0.5 text-xs font-medium text-slate-400">
                          Added {formatDateTime(m.created_at)}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <select
                        aria-label={`Role for ${m.name}`}
                        className={cn(selectClass, "w-40 rounded-xl border-slate-200 bg-slate-50/70 py-1.5 text-xs font-bold text-slate-700")}
                        value={currentRole}
                        disabled={busy}
                        onChange={(e) => void handleRoleChange(m.id, e.target.value as TeamRole)}
                      >
                        <option value="sales_executive">Sales Executive</option>
                        <option value="admin">Admin</option>
                      </select>

                      <button
                        type="button"
                        onClick={() => void handleRemoveMember(m)}
                        disabled={busy}
                        aria-label={`Remove ${m.name}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
                      >
                        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>

      {/* Branding & Discord webhook settings */}
      <section className="overflow-hidden rounded-2xl border border-purple-200/80 bg-white shadow-xs">
        <div className="flex items-center gap-2 border-b border-purple-100 bg-gradient-to-r from-purple-50/90 via-white to-white px-5 py-3.5">
          <span className="h-2.5 w-2.5 rounded-full bg-purple-500" />
          <h2 className="flex items-center gap-2 text-sm font-extrabold tracking-tight text-slate-900">
            <Palette className="h-4 w-4 text-purple-600" /> Brand theme &amp; notifications
          </h2>
        </div>

        <form onSubmit={handleSaveSettings} className="space-y-4 p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="biz-color" className="mb-1.5 block text-xs font-extrabold uppercase tracking-wide text-slate-600">
                Primary brand color
              </label>
              <div className="flex items-center gap-2.5">
                <input
                  id="biz-color"
                  type="color"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  disabled={savingSettings}
                  className="h-10 w-14 cursor-pointer rounded-xl border border-slate-300 bg-white p-1"
                />
                <input
                  type="text"
                  aria-label="Hex color value"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  disabled={savingSettings}
                  className={cn(inputClass, "rounded-xl border-slate-200 bg-slate-50/60 font-mono text-xs font-bold focus:bg-white")}
                  placeholder={DEFAULT_PRIMARY_COLOR}
                />
              </div>
            </div>

            <div>
              <label htmlFor="biz-webhook" className="mb-1.5 block text-xs font-extrabold uppercase tracking-wide text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <Webhook className="h-3.5 w-3.5 text-purple-600" /> Discord webhook URL (optional)
                </span>
              </label>
              <input
                id="biz-webhook"
                type="url"
                value={discordUrl}
                onChange={(e) => setDiscordUrl(e.target.value)}
                disabled={savingSettings}
                className={cn(inputClass, "rounded-xl border-slate-200 bg-slate-50/60 font-semibold focus:bg-white")}
                placeholder="https://discord.com/api/webhooks/..."
              />
            </div>
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="submit"
              style={{
                backgroundColor: "var(--brand-color, #2563eb)",
                color: "var(--brand-contrast, #ffffff)",
              }}
              className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-extrabold shadow-xs transition hover:brightness-110 disabled:opacity-50"
              disabled={savingSettings}
            >
              {savingSettings && <Loader2 className="h-4 w-4 animate-spin" />}
              Save workspace settings
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
