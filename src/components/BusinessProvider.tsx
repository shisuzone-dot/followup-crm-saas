"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { Loader2, Plus, Sparkles } from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { Business } from "@/lib/types";
import { alertClass, button, cn, inputClass } from "@/lib/ui";

const STORAGE_ACTIVE_KEY = "followup_crm_active_business_id";
const STORAGE_WHATSAPP_KEY = "followup_crm_signup_whatsapp";
const STORAGE_NAME_KEY = "followup_crm_signup_name";
const DEFAULT_BRAND_COLOR = "#2563eb";
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

type BusinessContextValue = {
  business: Business;
  businesses: Business[];
  selectBusiness: (id: string) => void;
  createBusiness: (name: string, whatsapp?: string) => Promise<Business | null>;
  updateBusiness: (
    patch: Partial<Pick<Business, "name" | "brand_color" | "discord_webhook_url" | "booking_slug">> &
      Record<string, unknown>
  ) => Promise<boolean>;
  refreshBusinesses: () => Promise<void>;
  userEmail: string | null;
  actorName: string;
  signOut: () => Promise<void>;
};

const BusinessContext = createContext<BusinessContextValue | null>(null);

export function normalizeBrandColor(raw: string | null | undefined): string {
  if (!raw) return DEFAULT_BRAND_COLOR;
  const trimmed = raw.trim();
  if (HEX_COLOR_RE.test(trimmed)) return trimmed.toLowerCase();
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) return `#${trimmed.toLowerCase()}`;
  return DEFAULT_BRAND_COLOR;
}

function contrastTextForHex(hex: string): string {
  const clean = normalizeBrandColor(hex).slice(1);
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const luminance = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return luminance > 0.45 ? "#0f172a" : "#ffffff";
}

function applyBrandColor(raw: string | null | undefined) {
  if (typeof document === "undefined") return;
  const hex = normalizeBrandColor(raw);
  const root = document.documentElement;
  root.style.setProperty("--brand-color", hex);
  root.style.setProperty("--brand-contrast", contrastTextForHex(hex));
}

function slugifyBusinessName(name: string): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${base || "business"}-${suffix}`;
}

function errorMessage(err: unknown): string {
  if (err && typeof err === "object" && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  return "Something went wrong.";
}

export function BusinessProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [userMetaName, setUserMetaName] = useState<string | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [newName, setNewName] = useState("");
  const [newWhatsapp, setNewWhatsapp] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const activeIdRef = useRef<string | null>(null);
  activeIdRef.current = activeId;

  useEffect(() => {
    if (typeof window !== "undefined") {
      const savedWa = window.localStorage.getItem(STORAGE_WHATSAPP_KEY);
      if (savedWa) setNewWhatsapp(savedWa);
    }
  }, []);

  useEffect(() => {
    let mounted = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      const session = data.session;
      setUserEmail(session?.user?.email ?? null);
      const metaName =
        typeof session?.user?.user_metadata?.full_name === "string"
          ? session.user.user_metadata.full_name
          : null;
      setUserMetaName(metaName);
      setAuthChecked(true);
      if (!session) {
        setLoading(false);
      }
    });

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      setUserEmail(session?.user?.email ?? null);
      const metaName =
        typeof session?.user?.user_metadata?.full_name === "string"
          ? session.user.user_metadata.full_name
          : null;
      setUserMetaName(metaName);
      setAuthChecked(true);
      if (!session) {
        setBusinesses([]);
        setActiveId(null);
        setLoading(false);
        if (pathname !== "/login") {
          router.replace("/login");
        }
      }
    });

    return () => {
      mounted = false;
      authListener.subscription.unsubscribe();
    };
  }, [pathname, router]);

  const fetchList = useCallback(async (): Promise<Business[]> => {
    const { data, error: fetchErr } = await supabase
      .from("businesses")
      .select("*")
      .order("created_at", { ascending: true });

    if (fetchErr) {
      throw fetchErr;
    }
    return (data ?? []) as Business[];
  }, []);

  const refreshBusinesses = useCallback(async () => {
    setError(null);
    try {
      const list = await fetchList();
      setBusinesses(list);

      if (list.length === 0) {
        setActiveId(null);
        return;
      }

      const saved = typeof window !== "undefined" ? window.localStorage.getItem(STORAGE_ACTIVE_KEY) : null;
      const candidate =
        (activeIdRef.current && list.some((b) => b.id === activeIdRef.current) ? activeIdRef.current : null) ??
        (saved && list.some((b) => b.id === saved) ? saved : null) ??
        list[0].id;

      setActiveId(candidate);
      if (typeof window !== "undefined") {
        window.localStorage.setItem(STORAGE_ACTIVE_KEY, candidate);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [fetchList]);

  useEffect(() => {
    if (!authChecked) return;
    if (!userEmail) {
      if (pathname !== "/login") {
        router.replace("/login");
      }
      return;
    }
    setLoading(true);
    void refreshBusinesses();
  }, [authChecked, userEmail, pathname, router, refreshBusinesses]);

  const activeBusiness = useMemo(
    () => businesses.find((b) => b.id === activeId) ?? businesses[0] ?? null,
    [businesses, activeId]
  );

  useEffect(() => {
    applyBrandColor(activeBusiness?.brand_color);
  }, [activeBusiness?.brand_color]);

  const selectBusiness = useCallback((id: string) => {
    setActiveId(id);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(STORAGE_ACTIVE_KEY, id);
    }
  }, []);

  const createBusiness = useCallback(
    async (rawName: string, rawWhatsapp?: string): Promise<Business | null> => {
      const trimmed = rawName.trim();
      if (!trimmed) return null;

      const existingList = await fetchList();
      const isFirstMasterBusiness = existingList.length === 0;
      const masterBusiness = existingList[0] ?? null;

      const savedWa = typeof window !== "undefined" ? window.localStorage.getItem(STORAGE_WHATSAPP_KEY) : "";
      const savedName = typeof window !== "undefined" ? window.localStorage.getItem(STORAGE_NAME_KEY) : "";
      const finalWhatsapp = (rawWhatsapp ?? newWhatsapp ?? savedWa ?? "").trim();
      const contactName = (userMetaName || savedName || userEmail || trimmed).trim();

      const now = new Date();
      const trialEndsAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
      const twoHoursLater = new Date(now.getTime() + 2 * 60 * 60 * 1000).toISOString();

      const payload: Record<string, unknown> = {
        name: trimmed,
        brand_color: DEFAULT_BRAND_COLOR,
        booking_slug: slugifyBusinessName(trimmed),
        owner_whatsapp: finalWhatsapp || null,
        subscription_status: isFirstMasterBusiness ? "active" : "trial",
        plan_name: isFirstMasterBusiness ? "SaaS Owner Pro" : "30-Day Free Trial",
        trial_ends_at: trialEndsAt,
      };

      let { data, error: insErr } = await supabase
        .from("businesses")
        .insert(payload)
        .select("*")
        .single();

      // Fallback if optional SaaS columns aren't present yet
      if (insErr) {
        const fallback = await supabase
          .from("businesses")
          .insert({
            name: trimmed,
            brand_color: DEFAULT_BRAND_COLOR,
            booking_slug: slugifyBusinessName(trimmed),
          })
          .select("*")
          .single();
        data = fallback.data;
        insErr = fallback.error;
      }

      if (insErr || !data) {
        throw insErr ?? new Error("Could not create business.");
      }

      const created = data as Business;

      // Push new trial signup into SaaS Owner's workspace as a Lead with a 2-hour follow-up
      if (!isFirstMasterBusiness && masterBusiness && masterBusiness.id !== created.id) {
        await supabase.from("leads").insert({
          business_id: masterBusiness.id,
          name: `${contactName} (${trimmed})`,
          phone: finalWhatsapp || "No WhatsApp",
          source: "whatsapp",
          status: "New Lead",
          next_followup_at: twoHoursLater,
          notes: `New 30-day free trial signup for "${trimmed}" (${userEmail ?? "user"}). Call & arrange onboarding meeting within 2 hours.`,
        });
      }

      const nextList = [...existingList, created];
      setBusinesses(nextList);
      setActiveId(created.id);
      if (typeof window !== "undefined") {
        window.localStorage.setItem(STORAGE_ACTIVE_KEY, created.id);
      }
      return created;
    },
    [fetchList, newWhatsapp, userEmail, userMetaName]
  );

  const updateBusiness = useCallback(
    async (
      patch: Partial<Pick<Business, "name" | "brand_color" | "discord_webhook_url" | "booking_slug">> &
        Record<string, unknown>
    ): Promise<boolean> => {
      if (!activeBusiness) return false;
      const cleanPatch: Record<string, unknown> = { ...patch };
      if (typeof cleanPatch.brand_color === "string") {
        cleanPatch.brand_color = normalizeBrandColor(cleanPatch.brand_color);
      }
      const { data, error: updErr } = await supabase
        .from("businesses")
        .update(cleanPatch)
        .eq("id", activeBusiness.id)
        .select("*")
        .single();
      if (updErr || !data) {
        throw updErr ?? new Error("Could not update business.");
      }
      const updated = data as Business;
      setBusinesses((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
      if (updated.brand_color) applyBrandColor(updated.brand_color);
      return true;
    },
    [activeBusiness]
  );

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(STORAGE_ACTIVE_KEY);
    }
    setBusinesses([]);
    setActiveId(null);
    router.replace("/login");
  }, [router]);

  const actorName = useMemo(() => {
    if (userMetaName && userMetaName.trim()) return userMetaName.trim();
    if (!userEmail) return "Team Member";
    const prefix = userEmail.split("@")[0] ?? "Team Member";
    return prefix.charAt(0).toUpperCase() + prefix.slice(1);
  }, [userEmail, userMetaName]);

  if (!authChecked || loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-indigo-600">
        <Loader2 className="h-7 w-7 animate-spin" />
      </div>
    );
  }

  if (!userEmail) {
    return <>{children}</>;
  }

  if (error) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <div role="alert" className={cn(alertClass("error"), "space-y-3 rounded-2xl p-5")}>
          <p className="font-bold">Could not load workspace</p>
          <p className="text-sm">{error}</p>
          <div className="flex gap-2">
            <button
              type="button"
              className={button("secondary", "sm")}
              onClick={() => {
                setLoading(true);
                void refreshBusinesses();
              }}
            >
              Retry
            </button>
            <button type="button" className={button("ghost", "sm")} onClick={() => void signOut()}>
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!activeBusiness) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 px-4 py-12">
        <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-7 shadow-2xl">
          <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-extrabold text-indigo-700">
            <Sparkles className="h-3.5 w-3.5" /> 30-Day Free Trial Ready
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            Set up your business workspace
          </h1>
          <p className="mt-1 text-sm font-medium text-slate-500">
            Enter your business name and WhatsApp number to launch your workspace with a 30-day free trial.
          </p>

          {createError && (
            <p role="alert" className={cn(alertClass("error"), "mt-4 rounded-xl text-xs font-bold")}>
              {createError}
            </p>
          )}

          <form
            className="mt-5 space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              if (creating) return;
              const nameVal = newName.trim();
              const waVal = newWhatsapp.trim();
              if (!nameVal) {
                setCreateError("Please enter a business name.");
                return;
              }
              if (waVal.replace(/\D/g, "").length < 8) {
                setCreateError("Please enter a valid WhatsApp number.");
                return;
              }
              setCreating(true);
              setCreateError(null);
              try {
                await createBusiness(nameVal, waVal);
                setNewName("");
              } catch (err) {
                setCreateError(errorMessage(err));
              } finally {
                setCreating(false);
              }
            }}
          >
            <div>
              <label
                htmlFor="setup-biz-name"
                className="mb-1.5 block text-xs font-extrabold uppercase tracking-wide text-slate-600"
              >
                Business Name *
              </label>
              <input
                id="setup-biz-name"
                type="text"
                required
                className={cn(inputClass, "rounded-xl font-semibold")}
                placeholder="e.g., Pahari Homes or Dhaka Fashion"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                disabled={creating}
              />
            </div>

            <div>
              <label
                htmlFor="setup-biz-whatsapp"
                className="mb-1.5 block text-xs font-extrabold uppercase tracking-wide text-slate-600"
              >
                WhatsApp Number *
              </label>
              <input
                id="setup-biz-whatsapp"
                type="tel"
                required
                className={cn(inputClass, "rounded-xl font-semibold")}
                placeholder="e.g., +88017XXXXXXXX"
                value={newWhatsapp}
                onChange={(e) => setNewWhatsapp(e.target.value)}
                disabled={creating}
              />
            </div>

            <button
              type="submit"
              disabled={creating}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 px-4 py-3 text-sm font-extrabold text-white shadow-md transition hover:brightness-110 disabled:opacity-50"
            >
              {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              Launch 30-Day Free Trial
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <BusinessContext.Provider
      value={{
        business: activeBusiness,
        businesses,
        selectBusiness,
        createBusiness,
        updateBusiness,
        refreshBusinesses,
        userEmail,
        actorName,
        signOut,
      }}
    >
      {children}
    </BusinessContext.Provider>
  );
}

export function useBusiness(): BusinessContextValue {
  const ctx = useContext(BusinessContext);
  if (!ctx) {
    throw new Error("useBusiness must be used within BusinessProvider.");
  }
  return ctx;
}
export function sanitizeColor(raw: string | null | undefined): string {
  return normalizeBrandColor(raw);
}

export default BusinessProvider;
