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
      {/* VIP Inbox Header */}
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

      {/* Filter bar */}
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
          {/* Conversation list */}
          <div className="overflow-hidden rounded-2xl border border-sky-200/80 bg-white shadow-xs lg:col-span-5">
            <div className="flex items-center justify-between border-b border-sky-100 bg-gradient-to-r from-sky-50/90 via-white to-white px-4 py-3">
              <div className="flex items-center gap-2">
                <span className
