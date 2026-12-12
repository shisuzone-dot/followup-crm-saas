"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Bot, Loader2, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { AIKnowledgeItem } from "@/lib/types";
import { formatDateTime, formatNumber } from "@/lib/utils";
import {
  alertClass,
  badgeClass,
  btnSecondary,
  button,
  cn,
  emptyStateClass,
  inputClass,
  selectClass,
  textareaClass,
} from "@/lib/ui";
import { useBusiness } from "@/components/BusinessProvider";

type FormState = {
  question: string;
  answer: string;
  category: string;
};

const EMPTY_FORM: FormState = {
  question: "",
  answer: "",
  category: "General",
};

const CATEGORY_PRESETS = ["General", "Pricing", "Booking", "Services", "Policies"] as const;

function errorMessage(err: unknown): string {
  if (err && typeof err === "object" && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  return "Something went wrong.";
}

export default function AIKnowledgePage() {
  const { business, actorName } = useBusiness();
  const [items, setItems] = useState<AIKnowledgeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const noticeTimer = useRef<number | null>(null);

  const flash = useCallback((message: string) => {
    setNotice(message);
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 3500);
  }, []);

  useEffect(
    () => () => {
      if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    },
    []
  );

  const load = useCallback(async () => {
    setError(null);
    const { data, error: fetchErr } = await supabase
      .from("ai_knowledge")
      .select("*")
      .eq("business_id", business.id)
      .order("created_at", { ascending: false })
      .limit(1000);

    if (fetchErr) {
      setError(fetchErr.message);
    } else {
      setItems((data ?? []) as AIKnowledgeItem[]);
    }
    setLoading(false);
  }, [business.id]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  function startEdit(item: AIKnowledgeItem) {
    setError(null);
    setEditingId(item.id);
    setForm({
      question: item.question,
      answer: item.answer,
      category: item.category?.trim() || "General",
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function cancelEdit() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setError(null);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    setError(null);

    const question = form.question.trim();
    const answer = form.answer.trim();
    const category = form.category.trim() || "General";

    if (!question) {
      setError("Question is required.");
      return;
    }
    if (!answer) {
      setError("Answer is required.");
      return;
    }

    setSaving(true);
    try {
      if (editingId) {
        const { data: updated, error: updErr } = await supabase
          .from("ai_knowledge")
          .update({ question, answer, category })
          .eq("id", editingId)
          .eq("business_id", business.id)
          .select("*")
          .single();
        if (updErr || !updated) throw updErr ?? new Error("Could not update Q&A item.");

        setItems((prev) => prev.map((it) => (it.id === editingId ? (updated as AIKnowledgeItem) : it)));
        setEditingId(null);
        setForm(EMPTY_FORM);
        flash("AI knowledge Q&A updated.");
      } else {
        const { data: created, error: insErr } = await supabase
          .from("ai_knowledge")
          .insert({
            business_id: business.id,
            question,
            answer,
            category,
          })
          .select("*")
          .single();
        if (insErr || !created) throw insErr ?? new Error("Could not add Q&A item.");

        setItems((prev) => [created as AIKnowledgeItem, ...prev]);
        setForm(EMPTY_FORM);
        flash("New Q&A added to AI knowledge base.");
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(item: AIKnowledgeItem) {
    if (deletingId === item.id) return;
    if (!window.confirm(`Delete question: "${item.question}"?`)) return;

    setError(null);
    setDeletingId(item.id);
    try {
      const { error: delErr } = await supabase
        .from("ai_knowledge")
        .delete()
        .eq("id", item.id)
        .eq("business_id", business.id);
      if (delErr) throw delErr;

      setItems((prev) => prev.filter((it) => it.id !== item.id));
      if (editingId === item.id) cancelEdit();
      flash(`Q&A removed by ${actorName}.`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setDeletingId(null);
    }
  }

  const categories = useMemo(() => {
    const set = new Set<string>(CATEGORY_PRESETS);
    for (const item of items) {
      if (item.category?.trim()) set.add(item.category.trim());
    }
    return Array.from(set);
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      const cat = item.category?.trim() || "General";
      if (categoryFilter !== "all" && cat !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.question.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q) ||
        cat.toLowerCase().includes(q)
      );
    });
  }, [items, search, categoryFilter]);

  return (
    <div className="space-y-6">
      {/* VIP AI Knowledge Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-purple-100/90 bg-gradient-to-r from-white via-purple-50/50 to-indigo-50/50 p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="mb-1 inline-flex items-center gap-1.5 rounded-full bg-purple-600/10 px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-purple-700">
            <Bot className="h-3.5 w-3.5 text-purple-600" /> Smart Auto-Reply Brain
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            AI Knowledge
          </h1>
          <p className="mt-0.5 text-sm font-semibold text-slate-600">
            {loading
              ? "Loading…"
              : `${formatNumber(items.length)} trained Q&A item${items.length === 1 ? "" : "s"} for ${business.name}`}
          </p>
        </div>

        <span className="inline-flex items-center gap-1.5 self-start rounded-xl border border-purple-200 bg-purple-50 px-3.5 py-1.5 text-xs font-extrabold text-purple-700 sm:self-auto">
          {formatNumber(items.length)} Q&amp;A Entries
        </span>
      </div>

      {/* Add / Edit Q&A form */}
      <section className="overflow-hidden rounded-2xl border border-purple-200/80 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-purple-100 bg-gradient-to-r from-purple-50/90 via-white to-white px-5 py-3.5">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-purple-500" />
            <h2 className="flex items-center gap-2 text-sm font-extrabold tracking-tight text-slate-900">
              <Bot className="h-4 w-4 text-purple-600" />
              {editingId ? "Edit Q&A item" : "Add business Q&A"}
            </h2>
          </div>
          {editingId && (
            <button type="button" onClick={cancelEdit} className={button("ghost", "sm")}>
              <X className="h-3.5 w-3.5" /> Cancel edit
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-4 p-5">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label htmlFor="qa-question" className="mb-1.5 block text-xs font-extrabold uppercase tracking-wide text-slate-600">
                Customer question *
              </label>
              <input
                id="qa-question"
                className={cn(inputClass, "rounded-xl border-slate-200 bg-slate-50/60 font-semibold focus:bg-white")}
                placeholder="e.g., What is your office timing or booking process?"
                value={form.question}
                onChange={(e) => setForm((f) => ({ ...f, question: e.target.value }))}
                disabled={saving}
              />
            </div>

            <div>
              <label htmlFor="qa-category" className="mb-1.5 block text-xs font-extrabold uppercase tracking-wide text-slate-600">
                Category
              </label>
              <select
                id="qa-category"
                className={cn(selectClass, "rounded-xl border-slate-200 bg-slate-50/60 font-bold text-slate-700")}
                value={form.category}
                onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                disabled={saving}
              >
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="qa-answer" className="mb-1.5 block text-xs font-extrabold uppercase tracking-wide text-slate-600">
              AI reply / answer *
            </label>
            <textarea
              id="qa-answer"
              rows={3}
              className={cn(textareaClass, "rounded-xl border-slate-200 bg-slate-50/60 font-medium focus:bg-white")}
              placeholder="Write a clear, helpful answer the AI can use when replying to leads…"
              value={form.answer}
              onChange={(e) => setForm((f) => ({ ...f, answer: e.target.value }))}
              disabled={saving}
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            {editingId && (
              <button type="button" onClick={cancelEdit} className={btnSecondary} disabled={saving}>
                Cancel
              </button>
            )}
            <button
              type="submit"
              style={{
                backgroundColor: "var(--brand-color, #2563eb)",
                color: "var(--brand-contrast, #ffffff)",
              }}
              className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold shadow-xs transition hover:brightness-110 disabled:opacity-50"
              disabled={saving}
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : editingId ? null : (
                <Plus className="h-4 w-4" />
              )}
              {editingId ? "Save changes" : "Add to knowledge base"}
            </button>
          </div>
        </form>
      </section>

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

      {/* Search & category filter */}
      <div className="flex flex-col gap-2.5 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-xs sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-purple-600" />
          <input
            type="search"
            aria-label="Search Q&A"
            className={cn(inputClass, "rounded-xl border-slate-200 bg-slate-50/60 pl-10 font-semibold focus:bg-white")}
            placeholder="Search questions, answers, or categories"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <select
          aria-label="Filter by category"
          className={cn(selectClass, "rounded-xl border-slate-200 bg-slate-50/60 font-bold text-slate-700 sm:w-44")}
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
        >
          <option value="all">All categories</option>
          {categories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="flex justify-center rounded-2xl border border-slate-200 bg-white py-14 text-purple-600 shadow-xs">
          <Loader2 className="h-7 w-7 animate-spin" />
        </div>
      ) : filtered.length === 0 ? (
        <p className={cn(emptyStateClass, "rounded-2xl border border-slate-200 bg-white p-8 font-semibold")}>
          {items.length === 0
            ? "No Q&A items yet. Add common customer questions and answers above."
            : "No matching Q&A items found."}
        </p>
      ) : (
        <ul className="space-y-3">
          {filtered.map((item) => {
            const cat = item.category?.trim() || "General";
            const busy = deletingId === item.id;
            return (
              <li
                key={item.id}
                className="flex flex-col gap-3 rounded-2xl border border-l-4 border-slate-200/90 border-l-purple-500 bg-white p-4 shadow-2xs transition-all hover:-translate-y-0.5 hover:border-purple-200 hover:shadow-md sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-extrabold tracking-tight text-slate-900 sm:text-base">
                      {item.question}
                    </h3>
                    <span className={cn(badgeClass("indigo"), "font-bold")}>{cat}</span>
                  </div>
                  <p className="mt-1.5 whitespace-pre-line text-sm font-medium text-slate-600">
                    {item.answer}
                  </p>
                  {item.created_at && (
                    <p className="mt-2 text-xs font-semibold text-slate-400">
                      Added {formatDateTime(item.created_at)}
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => startEdit(item)}
                    disabled={saving || busy}
                    aria-label={`Edit ${item.question}`}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(item)}
                    disabled={saving || busy}
                    aria-label={`Delete ${item.question}`}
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
  );
}
