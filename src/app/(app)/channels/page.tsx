"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  CheckCircle2,
  ExternalLink,
  Facebook,
  Instagram,
  KeyRound,
  Link2,
  Loader2,
  MessageCircle,
  PhoneCall,
  Radio,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Unplug,
} from "lucide-react";
import { useBusiness } from "@/components/BusinessProvider";
import { alertClass, button, cardClass, cn, inputClass, labelClass } from "@/lib/ui";

type ChannelId = "whatsapp" | "facebook_page" | "messenger" | "instagram";
type ChannelStatus = "connected" | "needs_setup" | "reconnect";

type ChannelConfig = {
  id: ChannelId;
  name: string;
  subtitle: string;
  badgeText: string;
  status: ChannelStatus;
  identifierLabel: string;
  identifierPlaceholder: string;
  identifierValue: string;
  tokenLabel: string;
  tokenPlaceholder: string;
  tokenValue: string;
  webhookPath: string;
  aiAutoReply: boolean;
  lastSyncedAt: string | null;
};

const STORAGE_PREFIX = "followup-crm:channels:";

function defaultChannels(ownerWhatsapp?: string | null): Record<ChannelId, ChannelConfig> {
  const cleanWa = (ownerWhatsapp ?? "").trim();
  return {
    whatsapp: {
      id: "whatsapp",
      name: "WhatsApp",
      subtitle: "WhatsApp Cloud API for instant leads, follow-ups & AI replies",
      badgeText: cleanWa ? "Number Ready" : "Cloud API",
      status: "needs_setup",
      identifierLabel: "WhatsApp Phone Number ID / Business Number",
      identifierPlaceholder: cleanWa || "e.g., +88017XXXXXXXX or Phone Number ID",
      identifierValue: cleanWa,
      tokenLabel: "Permanent Access Token",
      tokenPlaceholder: "EAA...",
      tokenValue: "",
      webhookPath: "/api/webhooks/whatsapp",
      aiAutoReply: true,
      lastSyncedAt: null,
    },
    facebook_page: {
      id: "facebook_page",
      name: "Facebook Page",
      subtitle: "Capture ad & organic page inquiries directly into your CRM",
      badgeText: "Meta Page",
      status: "needs_setup",
      identifierLabel: "Facebook Page ID",
      identifierPlaceholder: "e.g., 104829104829104",
      identifierValue: "",
      tokenLabel: "Page Access Token",
      tokenPlaceholder: "EAA...",
      tokenValue: "",
      webhookPath: "/api/webhooks/meta",
      aiAutoReply: true,
      lastSyncedAt: null,
    },
    messenger: {
      id: "messenger",
      name: "Messenger",
      subtitle: "Unified inbox chat & automated Q&A replies for page visitors",
      badgeText: "Live Inbox",
      status: "needs_setup",
      identifierLabel: "Messenger Page / App ID",
      identifierPlaceholder: "e.g., Page ID or Messenger Handle",
      identifierValue: "",
      tokenLabel: "Webhook Verify / Page Token",
      tokenPlaceholder: "Paste token...",
      tokenValue: "",
      webhookPath: "/api/webhooks/meta",
      aiAutoReply: true,
      lastSyncedAt: null,
    },
    instagram: {
      id: "instagram",
      name: "Instagram",
      subtitle: "Turn Instagram DM & story replies into tracked sales leads",
      badgeText: "IG Business",
      status: "needs_setup",
      identifierLabel: "Instagram Business Account ID / @handle",
      identifierPlaceholder: "e.g., @yourbrand or IG Account ID",
      identifierValue: "",
      tokenLabel: "Instagram / Meta Access Token",
      tokenPlaceholder: "IGAA... or EAA...",
      tokenValue: "",
      webhookPath: "/api/webhooks/meta",
      aiAutoReply: false,
      lastSyncedAt: null,
    },
  };
}

function readStoredChannels(
  businessId: string,
  ownerWhatsapp?: string | null
): Record<ChannelId, ChannelConfig> {
  const base = defaultChannels(ownerWhatsapp);
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${businessId}`);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<Record<ChannelId, Partial<ChannelConfig>>>;
    (Object.keys(base) as ChannelId[]).forEach((key) => {
      const saved = parsed[key];
      if (saved) {
        base[key] = {
          ...base[key],
          ...saved,
          id: key,
          name: base[key].name,
          subtitle: base[key].subtitle,
          webhookPath: base[key].webhookPath,
        };
      }
    });
    return base;
  } catch {
    return base;
  }
}

function writeStoredChannels(businessId: string, data: Record<ChannelId, ChannelConfig>): void {
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${businessId}`, JSON.stringify(data));
  } catch {
    // ignore storage errors
  }
}

function ChannelIcon({ id }: { id: ChannelId }) {
  if (id === "whatsapp") {
    return (
      <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 ring-1 ring-emerald-200">
        <MessageCircle className="h-5 w-5" />
      </span>
    );
  }
  if (id === "facebook_page") {
    return (
      <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-blue-100 text-blue-700 ring-1 ring-blue-200">
        <Facebook className="h-5 w-5" />
      </span>
    );
  }
  if (id === "messenger") {
    return (
      <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700 ring-1 ring-indigo-200">
        <Radio className="h-5 w-5" />
      </span>
    );
  }
  return (
    <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-pink-100 text-pink-700 ring-1 ring-pink-200">
      <Instagram className="h-5 w-5" />
    </span>
  );
}

function StatusPill({ status }: { status: ChannelStatus }) {
  if (status === "connected") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
        <CheckCircle2 className="h-3.5 w-3.5" /> Connected
      </span>
    );
  }
  if (status === "reconnect") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-bold text-rose-700 ring-1 ring-inset ring-rose-600/20">
        <ShieldAlert className="h-3.5 w-3.5" /> Reconnect
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-bold text-amber-800 ring-1 ring-inset ring-amber-600/20">
      <KeyRound className="h-3.5 w-3.5" /> Needs Setup
    </span>
  );
}

export default function ChannelsPage() {
  const { business, primaryColor, primaryTextColor } = useBusiness();
  const [channels, setChannels] = useState<Record<ChannelId, ChannelConfig>>(() =>
    readStoredChannels(business.id, business.owner_whatsapp)
  );
  const [activeEditId, setActiveEditId] = useState<ChannelId | null>("whatsapp");
  const [savingId, setSavingId] = useState<ChannelId | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const flash = useCallback((msg: string) => {
    setNotice(msg);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setNotice(null), 3500);
  }, []);

  useEffect(() => {
    setChannels(readStoredChannels(business.id, business.owner_whatsapp));
    setError(null);
    setNotice(null);
  }, [business.id, business.owner_whatsapp]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    []
  );

  const orderedList = useMemo(
    () => [
      channels.whatsapp,
      channels.facebook_page,
      channels.messenger,
      channels.instagram,
    ],
    [channels]
  );

  const connectedCount = useMemo(
    () => orderedList.filter((c) => c.status === "connected").length,
    [orderedList]
  );

  const updateField = useCallback(
    <K extends keyof ChannelConfig>(id: ChannelId, field: K, value: ChannelConfig[K]) => {
      setChannels((prev) => {
        const next: Record<ChannelId, ChannelConfig> = {
          ...prev,
          [id]: {
            ...prev[id],
            [field]: value,
          },
        };
        writeStoredChannels(business.id, next);
        return next;
      });
    },
    [business.id]
  );

  async function handleConnectSubmit(e: FormEvent, id: ChannelId) {
    e.preventDefault();
    setError(null);
    const current = channels[id];
    const cleanIdVal = current.identifierValue.trim();
    const cleanTokenVal = current.tokenValue.trim();

    if (!cleanIdVal) {
      setError(`${current.name}: Please enter ${current.identifierLabel}.`);
      return;
    }

    setSavingId(id);
    await new Promise((resolve) => window.setTimeout(resolve, 250));

    const nowIso = new Date().toISOString();
    setChannels((prev) => {
      const next: Record<ChannelId, ChannelConfig> = {
        ...prev,
        [id]: {
          ...prev[id],
          identifierValue: cleanIdVal,
          tokenValue: cleanTokenVal,
          status: "connected",
          lastSyncedAt: nowIso,
        },
      };
      writeStoredChannels(business.id, next);
      return next;
    });

    setSavingId(null);
    setActiveEditId(null);
    flash(`${current.name} is now connected for ${business.name}.`);
  }

  function handleDisconnect(id: ChannelId) {
    setError(null);
    const targetName = channels[id].name;
    setChannels((prev) => {
      const next: Record<ChannelId, ChannelConfig> = {
        ...prev,
        [id]: {
          ...prev[id],
          status: "needs_setup",
          lastSyncedAt: null,
        },
      };
      writeStoredChannels(business.id, next);
      return next;
    });
    flash(`${targetName} disconnected.`);
  }

  function handleMarkReconnect(id: ChannelId) {
    setError(null);
    const targetName = channels[id].name;
    setChannels((prev) => {
      const next: Record<ChannelId, ChannelConfig> = {
        ...prev,
        [id]: {
          ...prev[id],
          status: "reconnect",
        },
      };
      writeStoredChannels(business.id, next);
      return next;
    });
    setActiveEditId(id);
    flash(`${targetName} marked for token refresh / reconnect.`);
  }

  function handleCopyWebhook(path: string) {
    const origin =
      typeof window !== "undefined" && window.location.origin
        ? window.location.origin
        : "";
    const fullUrl = `${origin}${path}`;
    try {
      void navigator.clipboard?.writeText(fullUrl);
      flash(`Webhook URL copied: ${fullUrl}`);
    } catch {
      flash(`Webhook path: ${path}`);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-700">
            <Link2 className="h-3.5 w-3.5" /> Multi-Channel Inbox &amp; Leads
          </div>
          <h1 className="mt-1.5 text-2xl font-extrabold tracking-tight text-slate-900">
            Connect Channels
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Connect <strong>WhatsApp</strong>, <strong>Facebook Page</strong>,{" "}
            <strong>Messenger</strong>, and <strong>Instagram</strong> for{" "}
            <span className="font-semibold text-slate-900">{business.name}</span>.
          </p>
        </div>

        <div className="flex items-center gap-3 self-start sm:self-center">
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-right">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Active Channels
            </p>
            <p className="text-lg font-extrabold text-slate-900">{connectedCount} / 4</p>
          </div>
        </div>
      </div>

      {notice && (
        <div role="status" className={alertClass("info")}>
          {notice}
        </div>
      )}

      {error && (
        <div role="alert" className={alertClass("error")}>
          {error}
        </div>
      )}

      <div className="grid gap-5 md:grid-cols-2">
        {orderedList.map((ch) => {
          const isEditing = activeEditId === ch.id;
          const isSaving = savingId === ch.id;
          const idInputId = `${ch.id}-identifier`;
          const tokenInputId = `${ch.id}-token`;
          const aiToggleId = `${ch.id}-ai-reply`;

          return (
            <section key={ch.id} className={cn(cardClass, "flex flex-col justify-between p-5")}>
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3.5">
                    <ChannelIcon id={ch.id} />
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-extrabold text-slate-900">{ch.name}</h2>
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">
                          {ch.badgeText}
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600">{ch.subtitle}</p>
                    </div>
                  </div>

                  <StatusPill status={ch.status} />
                </div>

                <div className="mt-4 rounded-xl border border-slate-100 bg-slate-50/80 p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-500">Account / ID:</span>
                    <span className="truncate font-bold text-slate-800">
                      {ch.identifierValue || "Not configured yet"}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-500">Webhook Route:</span>
                    <button
                      type="button"
                      onClick={() => handleCopyWebhook(ch.webhookPath)}
                      className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-indigo-700 hover:underline"
                    >
                      {ch.webhookPath}
                      <ExternalLink className="h-3 w-3" />
                    </button>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-500">AI Knowledge Auto-Reply:</span>
                    <label
                      htmlFor={aiToggleId}
                      className="inline-flex cursor-pointer items-center gap-1.5 font-bold text-slate-700"
                    >
                      <input
                        id={aiToggleId}
                        type="checkbox"
                        checked={ch.aiAutoReply}
                        onChange={(e) => updateField(ch.id, "aiAutoReply", e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-slate-300"
                      />
                      <Sparkles className="h-3.5 w-3.5 text-purple-600" />
                      {ch.aiAutoReply ? "Enabled" : "Off"}
                    </label>
                  </div>
                </div>

                {isEditing && (
                  <form
                    onSubmit={(e) => void handleConnectSubmit(e, ch.id)}
                    className="mt-4 space-y-3 rounded-xl border border-indigo-100 bg-indigo-50/30 p-3.5"
                  >
                    <div>
                      <label htmlFor={idInputId} className={labelClass}>
                        {ch.identifierLabel}
                      </label>
                      <input
                        id={idInputId}
                        type="text"
                        className={inputClass}
                        placeholder={ch.identifierPlaceholder}
                        value={ch.identifierValue}
                        onChange={(e) => updateField(ch.id, "identifierValue", e.target.value)}
                      />
                    </div>

                    <div>
                      <label htmlFor={tokenInputId} className={labelClass}>
                        {ch.tokenLabel}
                      </label>
                      <input
                        id={tokenInputId}
                        type="password"
                        className={inputClass}
                        placeholder={ch.tokenPlaceholder}
                        value={ch.tokenValue}
                        onChange={(e) => updateField(ch.id, "tokenValue", e.target.value)}
                      />
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        className={button("ghost", "sm")}
                        onClick={() => setActiveEditId(null)}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={isSaving}
                        style={{
                          backgroundColor: primaryColor,
                          color: primaryTextColor,
                        }}
                        className={cn(button("primary", "sm"), "border-0")}
                      >
                        {isSaving ? (
                          <>
                            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> Saving...
                          </>
                        ) : (
                          "Save & Connect"
                        )}
                      </button>
                    </div>
                  </form>
                )}
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3.5">
                <button
                  type="button"
                  className={button("secondary", "sm")}
                  onClick={() => setActiveEditId(isEditing ? null : ch.id)}
                >
                  {isEditing
                    ? "Hide Setup"
                    : ch.status === "connected"
                      ? "Configure"
                      : ch.status === "reconnect"
                        ? "Reconnect Now"
                        : "Connect"}
                </button>

                <div className="flex items-center gap-1.5">
                  {ch.status === "connected" ? (
                    <>
                      <button
                        type="button"
                        className={button("ghost", "sm")}
                        onClick={() => handleMarkReconnect(ch.id)}
                      >
                        <RefreshCw className="mr-1 h-3.5 w-3.5" /> Refresh Token
                      </button>
                      <button
                        type="button"
                        className={button("ghost", "sm")}
                        onClick={() => handleDisconnect(ch.id)}
                      >
                        <Unplug className="mr-1 h-3.5 w-3.5" /> Disconnect
                      </button>
                    </>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
                      <PhoneCall className="h-3 w-3" /> Ready for setup
                    </span>
                  )}
                </div>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
