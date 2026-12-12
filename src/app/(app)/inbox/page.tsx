"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Bot, Loader2, MessageSquare, Search, Send, Sparkles } from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { AIKnowledgeItem, Lead } from "@/lib/types";
import { formatDateTime, formatNumber, formatPhoneDisplay, formatRelativeTime } from "@/lib/utils";
import {
  alertClass,
  badgeClass,
  btnPrimary,
  btnSecondary,
  button,
  cardClass,
  cn,
  emptyStateClass,
  inputClass,
  pageTitleClass,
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

    // `messages` table might not exist yet in a fresh schema; handle gracefully if missing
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

    // Fallback preview from lead notes/status if no message rows exist yet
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

  async function handleSendReply(e: FormEvent) {
    e.preventDefault();
    if (!activeLead || sending) return;
    const text = replyText.trim();
    if (!text) return;

    setSending(true);
    setError(null);
    const nowIso = new Date().toISOString();

    try {
      const { data: inserted, error: msgErr } = await supabase
        .from("messages")
        .insert({
          business_id: business.id,
          lead_id: activeLead.id,
          channel: replyChannel,
          sender_type: "agent",
          sender_name: actorName,
          body: text,
        })
        .select("*")
        .single();

      if (msgErr) throw msgErr;

      if (inserted) {
        setMessages((prev) => [...prev, inserted as InboxMessage]);
      }

      await supabase
        .from("leads")
        .update({ last_contacted_at: nowIso })
        .eq("id", activeLead.id)
        .eq("business_id", business.id);

      await supabase.from("activity_logs").insert({
        business_id: business.id,
        lead_id: activeLead.id,
        actor_name: actorName,
        action_type: "inbox_reply_sent",
        description: `Sent ${replyChannel} reply to ${activeLead.name}: ${text}`,
      });

      setReplyText("");
      flash(`Reply sent to ${activeLead.name}.`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className={pageTitleClass}>Inbox</h1>
        <p className="text-sm text-slate-500">
          {loading
            ? "Loading…"
            : `${formatNumber(filteredLeads.length)} conversation${filteredLeads.length === 1 ? "" : "s"} · WhatsApp & Facebook`}
        </p>
      </div>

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

      {/* Filter bar */}
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            aria-label="Search conversations"
            className={cn(inputClass, "pl-9")}
            placeholder="Search by lead name, phone or message"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <select
          aria-label="Filter by channel"
          className={cn(selectClass, "sm:w-44")}
          value={channelFilter}
          onChange={(e) => setChannelFilter(e.target.value as ChannelFilter)}
        >
          <option value="all">All channels</option>
          <option value="whatsapp">WhatsApp</option>
          <option value="facebook">Facebook</option>
        </select>
      </div>

      {loading ? (
        <div className="flex justify-center py-12 text-slate-400">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : leads.length === 0 ? (
        <p className={emptyStateClass}>No leads yet. Add leads first to start messaging in Inbox.</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-12">
          {/* Conversation list */}
          <div className={cn(cardClass, "overflow-hidden lg:col-span-5")}>
            <div className="border-b border-slate-200 px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Conversations ({formatNumber(filteredLeads.length)})
            </div>

            {filteredLeads.length === 0 ? (
              <p className="p-6 text-center text-sm text-slate-500">No conversations match your filter.</p>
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
                          "w-full px-4 py-3 text-left transition-colors",
                          isSelected ? "bg-slate-100" : "hover:bg-slate-50"
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-medium text-slate-900">{lead.name}</span>
                          <span className={badgeClass(ch === "whatsapp" ? "green" : "blue")}>{ch}</span>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500">{formatPhoneDisplay(lead.phone)}</p>
                        <p className="mt-1 line-clamp-1 text-xs text-slate-600">{lastMsg}</p>
                        {lead.last_contacted_at && (
                          <p className="mt-1 text-[11px] text-slate-400">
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

          {/* Chat thread & reply box */}
          <div className={cn(cardClass, "flex min-h-[420px] flex-col justify-between lg:col-span-7")}>
            {!activeLead ? (
              <div className="flex flex-1 items-center justify-center p-6 text-sm text-slate-500">
                Select a conversation on the left to view messages.
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="font-semibold text-slate-900">{activeLead.name}</h2>
                      <StatusBadge status={activeLead.status} />
                    </div>
                    <p className="text-xs text-slate-500">{formatPhoneDisplay(activeLead.phone)}</p>
                  </div>

                  <select
                    aria-label="Reply channel"
                    className={cn(selectClass, "w-36 py-1.5 text-xs")}
                    value={replyChannel}
                    onChange={(e) => setReplyChannel(e.target.value as "whatsapp" | "facebook")}
                    disabled={sending}
                  >
                    <option value="whatsapp">WhatsApp</option>
                    <option value="facebook">Facebook</option>
                  </select>
                </div>

                <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50/50 p-4">
                  {activeThread.length === 0 ? (
                    <div className="flex h-full flex-col items-center justify-center py-10 text-center text-slate-400">
                      <MessageSquare className="mb-2 h-6 w-6" />
                      <p className="text-sm text-slate-500">No messages recorded yet.</p>
                      <p className="mt-1 text-xs">Send a quick reply or use an AI Q&amp;A snippet below.</p>
                    </div>
                  ) : (
                    activeThread.map((m) => {
                      const outgoing = m.sender_type === "agent" || m.sender_type === "ai";
                      return (
                        <div
                          key={m.id}
                          className={cn(
                            "max-w-[85%] rounded-xl px-3.5 py-2.5 text-sm shadow-xs",
                            outgoing
                              ? "ml-auto bg-[var(--brand-color,#2563eb)] text-[var(--brand-contrast,#ffffff)]"
                              : "border border-slate-200 bg-white text-slate-800"
                          )}
                        >
                          <div className="mb-1 flex items-center justify-between gap-3 text-[11px] opacity-80">
                            <span>{m.sender_name || (outgoing ? actorName : activeLead.name)}</span>
                            <span>{m.channel}</span>
                          </div>
                          <p className="whitespace-pre-line">{m.body}</p>
                          <p className="mt-1 text-right text-[10px] opacity-75">
                            {formatDateTime(m.created_at)}
                          </p>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Quick templates & AI Q&A helpers */}
                <div className="space-y-2 border-t border-slate-200 bg-white p-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500">
                      <Sparkles className="h-3.5 w-3.5" /> Quick replies:
                    </span>
                    {QUICK_TEMPLATES.map((tpl, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setReplyText(tpl)}
                        className={button("secondary", "sm")}
                      >
                        Template {idx + 1}
                      </button>
                    ))}
                  </div>

                  {knowledge.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500">
                        <Bot className="h-3.5 w-3.5" /> AI Q&amp;A:
                      </span>
                      {knowledge.slice(0, 4).map((qa) => (
                        <button
                          key={qa.id}
                          type="button"
                          onClick={() => setReplyText(qa.answer)}
                          className={cn(btnSecondary, "max-w-[220px] truncate px-2.5 py-1 text-xs")}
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
                      className={cn(textareaClass, "min-h-[44px] flex-1")}
                      placeholder={`Write a ${replyChannel} message to ${activeLead.name}…`}
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      disabled={sending}
                    />
                    <button
                      type="submit"
                      className={cn(btnPrimary, "self-end")}
                      disabled={sending || !replyText.trim()}
                    >
                      {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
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
