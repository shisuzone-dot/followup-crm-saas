"use client";

import {
  Fragment,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { Business, TeamMember } from "@/lib/types";
import { slugify } from "@/lib/utils";
import { alertClass, btnPrimary, cardClass, inputClass, labelClass } from "@/lib/ui";

export const DEFAULT_PRIMARY_COLOR = "#2563eb";
const STORAGE_KEY = "followup-crm:active-business-id";
const STORAGE_WHATSAPP_KEY = "followup-crm:signup-whatsapp";
const STORAGE_NAME_KEY = "followup-crm:signup-name";

/* -------------------------------------------------------------------------- */
/*  Color + storage helpers (all browser-only access is wrapped in try/catch)  */
/* -------------------------------------------------------------------------- */

/** Returns a valid #rgb / #rrggbb color, or the default blue. */
export function sanitizeColor(value: string | null | undefined): string {
  const v = value?.trim();
  return v && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(v) ? v : DEFAULT_PRIMARY_COLOR;
}

/** Dark or white text color that stays readable on top of the given background. */
function readableTextColor(hex: string): string {
  let h = hex.replace("#", "");
  if (h.length === 3) {
    h = h
      .split("")
      .map((c) => c + c)
      .join("");
  }
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6 ? "#0f172a" : "#ffffff";
}

function brandStyle(color: string, contrast: string): CSSProperties {
  return { "--brand-color": color, "--brand-contrast": contrast } as CSSProperties;
}

function readStoredBusinessId(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredBusinessId(id: string | null): void {
  try {
    if (id) window.localStorage.setItem(STORAGE_KEY, id);
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage unavailable (private mode etc.) — ignore */
  }
}

function readStoredString(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

/* -------------------------------------------------------------------------- */
/*  Context                                                                   */
/* -------------------------------------------------------------------------- */

export type BusinessContextValue = {
  /** The currently active business. */
  business: Business;
  /** Every business the signed-in user owns or belongs to. */
  businesses: Business[];
  /** The user's team_members row in the active business (null for an owner without one). */
  member: TeamMember | null;
  userId: string;
  userEmail: string;
  actorName: string;
  /** Validated primary color (#rrggbb) of the active business. */
  primaryColor: string;
  /** Readable text color to place on top of primaryColor. */
  primaryTextColor: string;
  /** Switches the active business (remembered in this browser). */
  switchBusiness: (businessId: string) => void;
  /** Creates another business owned by the user and switches to it. Returns an error message or null. */
  createBusiness: (
    businessName: string,
    ownerName: string,
    ownerWhatsapp?: string
  ) => Promise<string | null>;
  /** Reloads businesses and team membership from Supabase. */
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
};

const BusinessContext = createContext<BusinessContextValue | null>(null);

export function useBusiness(): BusinessContextValue {
  const ctx = useContext(BusinessContext);
  if (!ctx) throw new Error("useBusiness must be used inside <BusinessProvider>");
  return ctx;
}

/** Same as useBusiness, but returns null instead of throwing outside the provider. */
export function useOptionalBusiness(): BusinessContextValue | null {
  return useContext(BusinessContext);
}

type State =
  | { status: "loading" }
  | { status: "onboarding"; userId: string; email: string }
  | {
      status: "ready";
      userId: string;
      email: string;
      businesses: Business[];
      members: TeamMember[];
      activeId: string;
    }
  | { status: "error"; message: string };

/* -------------------------------------------------------------------------- */
/*  Data helpers                                                              */
/* -------------------------------------------------------------------------- */

async function createBusinessWithOwner(
  userId: string,
  email: string,
  businessName: string,
  ownerName: string,
  ownerWhatsapp?: string
): Promise<{ businessId: string | null; error: string | null }> {
  const slug = `${slugify(businessName)}-${Math.random().toString(36).slice(2, 6)}`;
  const cleanWhatsapp =
    (ownerWhatsapp?.trim() || readStoredString(STORAGE_WHATSAPP_KEY).trim()) || null;
  const cleanOwnerName =
    (ownerName.trim() || readStoredString(STORAGE_NAME_KEY).trim()) || email.split("@")[0] || "Owner";

  const now = new Date();
  const trialEndsAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const twoHoursLater = new Date(now.getTime() + 2 * 60 * 60 * 1000).toISOString();

  // Check if any business already exists in the system so new signups can be tracked in the first/master workspace
  const { data: existingAll } = await supabase
    .from("businesses")
    .select("id, name, owner_id, created_at")
    .order("created_at", { ascending: true })
    .limit(1);
  const masterBusiness = existingAll?.[0] ?? null;

  const insertPayload: Record<string, unknown> = {
    owner_id: userId,
    name: businessName.trim(),
    slug,
    owner_whatsapp: cleanWhatsapp,
    subscription_status: masterBusiness ? "trial" : "active",
    plan_name: masterBusiness ? "30-Day Free Trial" : "SaaS Owner Pro",
    trial_ends_at: trialEndsAt,
  };

  let { data: biz, error: bizErr } = await supabase
    .from("businesses")
    .insert(insertPayload)
    .select("*")
    .single();

  if (bizErr) {
    const fallback = await supabase
      .from("businesses")
      .insert({ owner_id: userId, name: businessName.trim(), slug })
      .select("*")
      .single();
    biz = fallback.data;
    bizErr = fallback.error;
  }

  if (bizErr || !biz) {
    return { businessId: null, error: bizErr?.message ?? "Could not create the business." };
  }

  const { error: memErr } = await supabase.from("team_members").insert({
    business_id: biz.id,
    user_id: userId,
    email,
    name: cleanOwnerName,
    role: "admin",
    status: "active",
  });
  if (memErr) return { businessId: biz.id as string, error: memErr.message };

  if (masterBusiness && masterBusiness.id !== biz.id) {
    await supabase.from("leads").insert({
      business_id: masterBusiness.id,
      name: `${cleanOwnerName} (${businessName.trim()})`,
      phone: cleanWhatsapp || "No WhatsApp",
      source: "whatsapp",
      status: "New Lead",
      next_followup_at: twoHoursLater,
      notes: `30-day free trial signup for "${businessName.trim()}" (${email || "no email"}). Call or message on WhatsApp to fix onboarding meeting.`,
    });
  }

  return { businessId: biz.id as string, error: null };
}

/* -------------------------------------------------------------------------- */
/*  Provider                                                                  */
/* -------------------------------------------------------------------------- */

export default function BusinessProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [state, setState] = useState<State>({ status: "loading" });
  const sessionRef = useRef<{ userId: string; email: string } | null>(null);

  const loadWorkspace = useCallback(
    async (userId: string, email: string, preferredId?: string | null) => {
      const [memberRes, ownedRes] = await Promise.all([
        supabase.from("team_members").select("*").eq("user_id", userId),
        supabase.from("businesses").select("*").eq("owner_id", userId),
      ]);
      const firstError = memberRes.error ?? ownedRes.error;
      if (firstError) {
        setState({ status: "error", message: firstError.message });
        return;
      }

      const members = (memberRes.data ?? []) as TeamMember[];
      const byId = new Map<string, Business>();
      for (const b of (ownedRes.data ?? []) as Business[]) byId.set(b.id, b);

      const missingIds = members
        .map((m) => m.business_id)
        .filter((id): id is string => !!id && !byId.has(id));
      if (missingIds.length > 0) {
        const { data, error } = await supabase.from("businesses").select("*").in("id", missingIds);
        if (error) {
          setState({ status: "error", message: error.message });
          return;
        }
        for (const b of (data ?? []) as Business[]) byId.set(b.id, b);
      }

      const businesses = Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name));
      if (businesses.length === 0) {
        setState({ status: "onboarding", userId, email });
        return;
      }

      const wanted = preferredId ?? readStoredBusinessId();
      const active = businesses.find((b) => b.id === wanted) ?? businesses[0];
      setState({ status: "ready", userId, email, businesses, members, activeId: active.id });
    },
    []
  );

  useEffect(() => {
    let cancelled = false;

    (async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (cancelled) return;
      if (!session) {
        router.replace("/login");
        return;
      }
      const email = session.user.email ?? "";
      sessionRef.current = { userId: session.user.id, email };
      await loadWorkspace(session.user.id, email);
    })();

    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        sessionRef.current = null;
        router.replace("/login");
      }
    });

    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, [router, loadWorkspace]);

  useEffect(() => {
    if (state.status === "ready") writeStoredBusinessId(state.activeId);
  }, [state]);

  const switchBusiness = useCallback((businessId: string) => {
    setState((prev) => {
      if (prev.status !== "ready" || prev.activeId === businessId) return prev;
      if (!prev.businesses.some((b) => b.id === businessId)) return prev;
      return { ...prev, activeId: businessId };
    });
  }, []);

  const refresh = useCallback(async () => {
    const s = sessionRef.current;
    if (s) await loadWorkspace(s.userId, s.email);
  }, [loadWorkspace]);

  const createBusiness = useCallback(
    async (
      businessName: string,
      ownerName: string,
      ownerWhatsapp?: string
    ): Promise<string | null> => {
      const s = sessionRef.current;
      if (!s) return "You are not signed in.";
      if (!businessName.trim()) return "Business name is required.";
      const fallbackName = s.email.split("@")[0] || "Owner";
      const { businessId, error } = await createBusinessWithOwner(
        s.userId,
        s.email,
        businessName,
        ownerName.trim() || fallbackName,
        ownerWhatsapp
      );
      if (businessId) await loadWorkspace(s.userId, s.email, businessId);
      return error;
    },
    [loadWorkspace]
  );

  const signOut = useCallback(async () => {
    writeStoredBusinessId(null);
    await supabase.auth.signOut();
    router.replace("/login");
  }, [router]);

  const value = useMemo<BusinessContextValue | null>(() => {
    if (state.status !== "ready") return null;
    const business = state.businesses.find((b) => b.id === state.activeId) ?? state.businesses[0];
    const member = state.members.find((m) => m.business_id === business.id) ?? null;
    const primaryColor = sanitizeColor(business.primary_color);
    return {
      business,
      businesses: state.businesses,
      member,
      userId: state.userId,
      userEmail: state.email,
      actorName: member?.name || state.email.split("@")[0] || "Unknown",
      primaryColor,
      primaryTextColor: readableTextColor(primaryColor),
      switchBusiness,
      createBusiness,
      refresh,
      signOut,
    };
  }, [state, switchBusiness, createBusiness, refresh, signOut]);

  if (state.status === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center text-slate-500">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className={`max-w-md ${alertClass("error")}`}>
          <p className="font-semibold">Couldn&apos;t load your workspace</p>
          <p className="mt-1">{state.message}</p>
          <p className="mt-2">
            If this mentions a permission or RLS error, run
            <code className="mx-1 rounded bg-red-100 px-1">001_rls_policies.sql</code>
            in the Supabase SQL editor.
          </p>
        </div>
      </div>
    );
  }

  if (state.status === "onboarding" || !value) {
    return <Onboarding onCreate={createBusiness} />;
  }

  return (
    <BusinessContext.Provider value={value}>
      <div className="contents" style={brandStyle(value.primaryColor, value.primaryTextColor)}>
        <Fragment key={value.business.id}>{children}</Fragment>
      </div>
    </BusinessContext.Provider>
  );
}

/* -------------------------------------------------------------------------- */
/*  First-time business setup                                                 */
/* -------------------------------------------------------------------------- */

function Onboarding({
  onCreate,
}: {
  onCreate: (
    businessName: string,
    ownerName: string,
    ownerWhatsapp?: string
  ) => Promise<string | null>;
}) {
  const [businessName, setBusinessName] = useState("");
  const [yourName, setYourName] = useState(() => readStoredString(STORAGE_NAME_KEY));
  const [whatsapp, setWhatsapp] = useState(() => readStoredString(STORAGE_WHATSAPP_KEY));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!businessName.trim() || !yourName.trim()) {
      setError("Please fill in your business name and your name.");
      return;
    }
    if (whatsapp.replace(/\D/g, "").length < 8) {
      setError("Please enter a valid WhatsApp number.");
      return;
    }
    setBusy(true);
    setError(null);
    const message = await onCreate(businessName, yourName, whatsapp.trim());
    if (message) setError(message);
    setBusy(false);
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <form onSubmit={submit} className={`w-full max-w-md space-y-4 p-6 shadow-sm ${cardClass}`}>
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Set up your business</h1>
          <p className="text-sm text-slate-500">
            30-day free trial setup for your CRM workspace.
          </p>
        </div>
        <div>
          <label className={labelClass}>Business name</label>
          <input
            className={inputClass}
            value={businessName}
            onChange={(e) => setBusinessName(e.target.value)}
            placeholder="e.g., Pahari Homes"
          />
        </div>
        <div>
          <label className={labelClass}>Your name</label>
          <input
            className={inputClass}
            value={yourName}
            onChange={(e) => setYourName(e.target.value)}
            placeholder="Your full name"
          />
        </div>
        <div>
          <label className={labelClass}>WhatsApp number *</label>
          <input
            type="tel"
            required
            className={inputClass}
            value={whatsapp}
            onChange={(e) => setWhatsapp(e.target.value)}
            placeholder="+88017XXXXXXXX"
          />
        </div>
        {error && <p className={alertClass("error")}>{error}</p>}
        <button className={`${btnPrimary} w-full`} disabled={busy}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} Start 30-day free trial
        </button>
      </form>
    </div>
  );
}
