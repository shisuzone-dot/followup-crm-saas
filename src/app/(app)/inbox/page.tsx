"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Bot, Loader2, MessageSquare, Search, Send, Sparkles } from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { AIKnowledgeItem, Lead } from "@/lib/types";
import { formatDateTime, formatNumber, formatPhoneDisplay, formatRelativeTime } from "@/lib/utils";
import {
  alertClass,
  badgeClass,
  button,
  cn,
  emptyStateClass,
  inputClass,
  selectClass,
  textareaClass,
} from "@/lib/ui";
import { useBusiness } from "@/components/BusinessProvider";
import StatusBadge from "@/components/leads/StatusBadge";

type ChannelFilter = "all" | "whatsapp" | "facebook";

type InboxMessage = {
  id: string;
  business_id: string;
  lead_id: string | null;
  channel: "whatsapp" | "facebook" | string;
  sender_type: "customer" | "agent" | "ai" | string;
  sender_name: string | null;
  body: string;
  created_at: string;
};

const QUICK_TEMPLATES = [
  "Assalamu Alaikum! Thanks for reaching out. How can we help you today?",
  "We have received your message. Would you like to book a quick call or office visit?",
  "Could you please share your preferred date and time for a meeting or visit?",
] as const;

function errorMessage(err: unknown): string {
  if (err && typeof err === "object" && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  return "Something went wrong.";
}

function normalizeChannel(source: string | null | undefined): "whatsapp" | "facebook" {
  return source?.toLowerCase() === "facebook" ? "facebook" : "whatsapp";
}

export default function InboxPage() {
  const { business, actorName } = useBusiness();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [messages, setMessages] = useState<InboxMessage[]>([]);
  const [knowledge, setKnowledge] = useState<AIKnowledgeItem[]>([]);
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>("all");
  const [search, setSearch] = useState("");
  const [replyText, setReplyText] = useState("");
  const [replyChannel, setReplyChannel] = useState<"whatsapp" | "facebook">("whatsapp");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [generatingAi, setGeneratingAi] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<number | null>(null);

  const flash = useCallback((msg: string) => {
    setNotice(msg);
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 3000);
  }, []);

  useEffect(
    () => () => {
      if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    },
    []
  );

  const load = useCallback(async () => {
    setError(null);
    const [leadsRes, msgRes, qaRes] = await Promise.all([
      supabase
        .from("leads")
        .select("*")
        .eq("business_id", business.id)
        .order("last_contacted_at", { ascending: false, nullsFirst: false })
        .limit(1000),
      supabase
        .from("messages")
        .select("*")
        .eq("business_id", business.id)
        .order("created_at", { ascending: true })
        .limit(2000),
      supabase
        .from("ai_knowledge")
        .select("*")
        .eq("business_id", business.id)
        .limit(200),
    ]);

    if (leadsRes.error) {
      setError(leadsRes.error.message);
    } else {
      const loadedLeads = (leadsRes.data ?? []) as Lead[];
      setLeads(loadedLeads);
      setSelectedLeadId((prev) => prev ?? loadedLeads[0]?.id ?? null);
    }

    if (!msgRes.error && msgRes.data) {
      setMessages(msgRes.data as InboxMessage[]);
    } else {
      setMessages([]);
    }

    if (!qaRes.error && qaRes.data) {
      setKnowledge(qaRes.data as AIKnowledgeItem[]);
    }

    setLoading(false);
  }, [business.id]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  const messagesByLead = useMemo(() => {
    const map = new Map<string, InboxMessage[]>();
    for (const m of messages) {
      if (!m.lead_id) continue;
      const list = map.get(m.lead_id) ?? [];
      list.push(m);
      map.set(m.lead_id, list);
    }
    return map;
  }, [messages]);

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((lead) => {
      const ch = normalizeChannel(lead.source);
      if (channelFilter !== "all" && ch !== channelFilter) return false;
      if (!q) return true;
      const leadMsgs = messagesByLead.get(lead.id) ?? [];
      const hasMsgMatch = leadMsgs.some((m) => m.body.toLowerCase().includes(q));
      return (
        lead.name.toLowerCase().includes(q) ||
        lead.phone.toLowerCase().includes(q) ||
        (lead.notes ?? "").toLowerCase().includes(q) ||
        hasMsgMatch
      );
    });
  }, [leads, search, channelFilter, messagesByLead]);

  const activeLead = useMemo(
    () => filteredLeads.find((l) => l.id === selectedLeadId) ?? leads.find((l) => l.id === selectedLeadId) ?? null,
    [filteredLeads, leads, selectedLeadId]
  );

  useEffect(() => {
    if (activeLead) {
      setReplyChannel(normalizeChannel(activeLead.source));
    }
  }, [activeLead]);

  const activeThread = useMemo(() => {
    if (!activeLead) return [];
    const thread = messagesByLead.get(activeLead.id) ?? [];
    if (thread.length > 0) return thread;

    const fallback: InboxMessage[] = [];
    if (activeLead.notes) {
      fallback.push({
        id: `note-${activeLead.id}`,
        business_id: business.id,
        lead_id: activeLead.id,
        channel: normalizeChannel(activeLead.source),
        sender_type: "customer",
        sender_name: activeLead.name,
        body: activeLead.notes,
        created_at: activeLead.created_at ?? new Date().toISOString(),
      });
    }
    return fallback;
  }, [activeLead, messagesByLead, business.id]);

  async function handleGenerateAiReply() {
    if (!activeLead || generatingAi) return;
    setError(null);
    setGeneratingAi(true);

    const lastCustomerMsg =
      [...activeThread].reverse().find((m) => m.sender_type === "customer")?.body ??
      activeThread[activeThread.length - 1]?.body ??
      replyText.trim() ??
      `Hello, I am ${activeLead.name} and I am interested in your services.`;

    try {
      const res = await fetch("/api/ai-reply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: `Customer (${activeLead.name}) says: ${lastCustomerMsg}`,
          businessName: business.name,
          knowledge: knowledge.map((it) => ({
            question: it.question,
            answer: it.answer,
            category: it.category ?? "General",
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || "Could not generate AI reply.");
      }
      if (data?.reply) {
        setReplyText(data.reply);
        flash("AI reply drafted! Review and click Send.");
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setGeneratingAi(false);
    }
  }

  async function handleSendReply(e: FormEvent) {
    e.preventDefault();
    if (!activeLead || sending) return;
    const text = replyText.trim();
    if (!text) return;

    setSending(true);
    setError(null);
    const nowIso = new Date().toISOString();

    try {
      const res = await fetch("/api/messages/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId: business.id,
          leadId: activeLead.id,
          recipient: activeLead.phone,
          text,
          senderName: actorName,
          channel: replyChannel,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "Failed to send message");
      }

      if (data?.message) {
        setMessages((prev) => [...prev, data.message as InboxMessage]);
      } else {
        await load();
      }

      setLeads((prev) =>
        prev.map((l) => (l.id === activeLead.id ? { ...l, last_contacted_at: nowIso } : l))
      );

      setReplyText("");

      if (data?.liveSent) {
        flash(`Live ${replyChannel} reply sent to ${activeLead.name}.`);
      } else if (data?.providerError) {
        flash(`Saved in Inbox (API note: ${data.providerError}).`);
      } else {
        flash(
          `Saved in Inbox for ${activeLead.name} (add token in Vercel env for live delivery).`
        );
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-2xl border border-sky-100/90 bg-gradient-to-r from-white via-sky-50/50 to-indigo-50/50 p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="mb-1 inline-flex items-center gap-1.5 rounded-full bg-sky-600/10 px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-sky-700">
            <MessageSquare className="h-3.5 w-3.5 text-sky-600" /> Omni-Channel Inbox
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            Inbox
          </h1>
          <p className="mt-0.5 text-sm font-semibold text-slate-600">
            {loading
              ? "Loading…"
              : `${formatNumber(filteredLeads.length)} conversation${filteredLeads.length === 1 ? "" : "s"} · WhatsApp & Facebook`}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-extrabold text-emerald-700">
            WhatsApp Ready
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-extrabold text-sky-700">
            Facebook Ready
          </span>
        </div>
      </div>

      {notice && (
        <p role="status" className={cn(alertClass("success"), "rounded-xl font-bold shadow-2xs")}>
          {notice}
        </p>
      )}

      {error && (
        <div
          role="alert"
          className={cn(
            alertClass("error"),
            "flex items-center justify-between gap-3 rounded-xl font-semibold"
          )}
        >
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

      <div className="flex flex-col gap-2.5 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-xs sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-sky-600" />
          <input
            type="search"
            aria-label="Search conversations"
            className={cn(
              inputClass,
              "rounded-xl border-slate-200 bg-slate-50/60 pl-10 font-semibold focus:bg-white"
            )}
            placeholder="Search by lead name, phone or message"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <select
          aria-label="Filter by channel"
          className={cn(
            selectClass,
            "rounded-xl border-slate-200 bg-slate-50/60 font-bold text-slate-700 sm:w-44"
          )}
          value={channelFilter}
          onChange={(e) => setChannelFilter(e.target.value as ChannelFilter)}
        >
          <option value="all">All channels</option>
          <option value="whatsapp">WhatsApp</option>
          <option value="facebook">Facebook</option>
        </select>
      </div>

      {loading ? (
        <div className="flex justify-center rounded-2xl border border-slate-200 bg-white py-14 text-sky-600 shadow-xs">
          <Loader2 className="h-7 w-7 animate-spin" />
        </div>
      ) : leads.length === 0 ? (
        <p
          className={cn(
            emptyStateClass,
            "rounded-2xl border border-slate-200 bg-white p-8 font-semibold"
          )}
        >
          No leads yet. Add leads first to start messaging in Inbox.
        </p>
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="overflow-hidden rounded-2xl border border-sky-200/80 bg-white shadow-xs lg:col-span-5">
            <div className="flex items-center justify-between border-b border-sky-100 bg-gradient-to-r from-sky-50/90 via-white to-white px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-sky-500" />
                <span className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
                  Conversations ({formatNumber(filteredLeads.length)})
                </span>
              </div>
            </div>

            {filteredLeads.length === 0 ? (
              <p className="p-6 text-center text-sm font-semibold text-slate-500">
                No conversations match your filter.
              </p>
            ) : (
              <ul className="max-h-[65vh] divide-y divide-slate-100 overflow-y-auto">
                {filteredLeads.map((lead) => {
                  const isSelected = activeLead?.id === lead.id;
                  const ch = normalizeChannel(lead.source);
                  const thread = messagesByLead.get(lead.id) ?? [];
                  const lastMsg = thread[thread.length - 1]?.body ?? lead.notes ?? "Tap to open chat";

                  return (
                    <li key={lead.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedLeadId(lead.id)}
                        className={cn(
                          "w-full border-l-4 px-4 py-3.5 text-left transition-all",
                          isSelected
                            ? "border-l-indigo-600 bg-indigo-50/70"
                            : "border-l-transparent hover:bg-slate-50"
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-extrabold text-slate-900">
                            {lead.name}
                          </span>
                          <span
                            className={cn(
                              badgeClass(ch === "whatsapp" ? "green" : "blue"),
                              "font-bold"
                            )}
                          >
                            {ch}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs font-semibold text-slate-500">
                          {formatPhoneDisplay(lead.phone)}
                        </p>
                        <p className="mt-1 line-clamp-1 text-xs font-medium text-slate-700">
                          {lastMsg}
                        </p>
                        {lead.last_contacted_at && (
                          <p className="mt-1 text-[11px] font-semibold text-slate-400">
                            {formatRelativeTime(lead.last_contacted_at)}
                          </p>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="flex min-h-[440px] flex-col justify-between overflow-hidden rounded-2xl border border-indigo-200/80 bg-white shadow-xs lg:col-span-7">
            {!activeLead ? (
              <div className="flex flex-1 items-center justify-center p-6 text-sm font-semibold text-slate-500">
                Select a conversation on the left to view messages.
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-100 bg-gradient-to-r from-indigo-50/70 via-white to-white px-4 py-3.5">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-extrabold tracking-tight text-slate-900">
                        {activeLead.name}
                      </h2>
                      <StatusBadge status={activeLead.status} />
                    </div>
                    <p className="mt-0.5 text-xs font-semibold text-slate-500">
                      {formatPhoneDisplay(activeLead.phone)}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleGenerateAiReply()}
                      disabled={generatingAi || sending}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 px-3 py-1.5 text-xs font-extrabold text-white shadow-xs transition hover:brightness-110 disabled:opacity-50"
                    >
                      {generatingAi ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Bot className="h-3.5 w-3.5" />
                      )}
                      Generate AI Reply
                    </button>

                    <select
                      aria-label="Reply channel"
                      className={cn(
                        selectClass,
                        "w-32 rounded-xl border-slate-200 bg-white py-1.5 text-xs font-bold text-slate-700"
                      )}
                      value={replyChannel}
                      onChange={(e) => setReplyChannel(e.target.value as "whatsapp" | "facebook")}
                      disabled={sending}
                    >
                      <option value="whatsapp">WhatsApp</option>
                      <option value="facebook">Facebook</option>
                    </select>
                  </div>
                </div>

                <div className="flex-1 space-y-3 overflow-y-auto bg-gradient-to-b from-slate-50/80 to-indigo-50/20 p-4">
                  {activeThread.length === 0 ? (
                    <div className="flex h-full flex-col items-center justify-center py-10 text-center text-slate-400">
                      <div className="mb-2.5 flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
                        <MessageSquare className="h-5 w-5" />
                      </div>
                      <p className="text-sm font-bold text-slate-600">No messages recorded yet.</p>
                      <p className="mt-1 text-xs font-medium text-slate-400">
                        Click &ldquo;Generate AI Reply&rdquo; or use a quick template below.
                      </p>
                    </div>
                  ) : (
                    activeThread.map((m) => {
                      const outgoing = m.sender_type === "agent" || m.sender_type === "ai";
                      return (
                        <div
                          key={m.id}
                          style={
                            outgoing
                              ? {
                                  backgroundColor: "var(--brand-color, #2563eb)",
                                  color: "var(--brand-contrast, #ffffff)",
                                }
                              : undefined
                          }
                          className={cn(
                            "max-w-[85%] rounded-2xl px-4 py-2.5 text-sm shadow-xs",
                            outgoing
                              ? "ml-auto font-medium"
                              : "border border-slate-200/90 bg-white font-medium text-slate-800"
                          )}
                        >
                          <div className="mb-1 flex items-center justify-between gap-3 text-[11px] font-bold opacity-85">
                            <span>
                              {m.sender_name || (outgoing ? actorName : activeLead.name)}
                            </span>
                            <span className="uppercase">{m.channel}</span>
                          </div>
                          <p className="whitespace-pre-line">{m.body}</p>
                          <p className="mt-1 text-right text-[10px] font-semibold opacity-75">
                            {formatDateTime(m.created_at)}
                          </p>
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="space-y-2.5 border-t border-slate-200/80 bg-white p-3.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-xs font-extrabold text-indigo-700">
                      <Sparkles className="h-3.5 w-3.5" /> Quick replies:
                    </span>
                    {QUICK_TEMPLATES.map((tpl, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setReplyText(tpl)}
                        className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-2.5 py-1 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100"
                      >
                        Template {idx + 1}
                      </button>
                    ))}
                  </div>

                  {knowledge.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 text-xs font-extrabold text-purple-700">
                        <Bot className="h-3.5 w-3.5" /> AI Q&amp;A:
                      </span>
                      {knowledge.slice(0, 4).map((qa) => (
                        <button
                          key={qa.id}
                          type="button"
                          onClick={() => setReplyText(qa.answer)}
                          className="max-w-[220px] truncate rounded-lg border border-purple-200 bg-purple-50/70 px-2.5 py-1 text-xs font-bold text-purple-700 transition hover:bg-purple-100"
                          title={qa.question}
                        >
                          {qa.question}
                        </button>
                      ))}
                    </div>
                  )}

                  <form onSubmit={handleSendReply} className="flex gap-2 pt-1">
                    <textarea
                      rows={2}
                      className={cn(
                        textareaClass,
                        "min-h-[46px] flex-1 rounded-xl border-slate-200 bg-slate-50/60 font-medium focus:bg-white"
                      )}
                      placeholder={`Write a ${replyChannel} message to ${activeLead.name}…`}
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      disabled={sending}
                    />
                    <button
                      type="submit"
                      style={{
                        backgroundColor: "var(--brand-color, #2563eb)",
                        color: "var(--brand-contrast, #ffffff)",
                      }}
                      className="inline-flex shrink-0 items-center gap-1.5 self-end rounded-xl px-4 py-2.5 text-xs font-extrabold shadow-xs transition hover:brightness-110 disabled:opacity-50"
                      disabled={sending || !replyText.trim()}
                    >
                      {sending ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Send className="h-4 w-4" />
                      )}
                      Send
                    </button>
                  </form>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
