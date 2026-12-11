"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { Business, TeamMember } from "@/lib/types";
import { slugify } from "@/lib/utils";
import { btnPrimary, inputClass } from "@/lib/ui";

type ContextValue = {
  business: Business;
  member: TeamMember | null;
  userId: string;
  userEmail: string;
  actorName: string;
  signOut: () => Promise<void>;
};

const BusinessContext = createContext<ContextValue | null>(null);

export function useBusiness(): ContextValue {
  const ctx = useContext(BusinessContext);
  if (!ctx) throw new Error("useBusiness must be used inside <BusinessProvider>");
  return ctx;
}

type State =
  | { status: "loading" }
  | { status: "onboarding"; userId: string; email: string }
  | { status: "ready"; business: Business; member: TeamMember | null; userId: string; email: string }
  | { status: "error"; message: string };

export default function BusinessProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [state, setState] = useState<State>({ status: "loading" });

  const loadContext = useCallback(async (userId: string, email: string) => {
    const { data: member, error: memberErr } = await supabase
      .from("team_members")
      .select("*")
      .eq("user_id", userId)
      .limit(1)
      .maybeSingle();
    if (memberErr) return setState({ status: "error", message: memberErr.message });

    if (member?.business_id) {
      const { data: business, error } = await supabase
        .from("businesses")
        .select("*")
        .eq("id", member.business_id)
        .maybeSingle();
      if (error) return setState({ status: "error", message: error.message });
      if (business) {
        return setState({ status: "ready", business, member: member as TeamMember, userId, email });
      }
    }

    // Owner without a team_members row (or no business yet)
    const { data: owned, error: ownedErr } = await supabase
      .from("businesses")
      .select("*")
      .eq("owner_id", userId)
      .limit(1)
      .maybeSingle();
    if (ownedErr) return setState({ status: "error", message: ownedErr.message });
    if (owned) {
      return setState({ status: "ready", business: owned, member: (member as TeamMember) ?? null, userId, email });
    }
    setState({ status: "onboarding", userId, email });
  }, []);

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
      await loadContext(session.user.id, session.user.email ?? "");
    })();

    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") router.replace("/login");
    });

    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, [router, loadContext]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    router.replace("/login");
  }, [router]);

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
        <div className="max-w-md rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">
          <p className="font-semibold">Couldn&apos;t load your workspace</p>
          <p className="mt-1">{state.message}</p>
          <p className="mt-2 text-red-700">
            If this mentions a permission or RLS error, run
            <code className="mx-1 rounded bg-red-100 px-1">001_rls_policies.sql</code>
            in the Supabase SQL editor.
          </p>
        </div>
      </div>
    );
  }

  if (state.status === "onboarding") {
    return (
      <Onboarding
        userId={state.userId}
        email={state.email}
        onDone={() => loadContext(state.userId, state.email)}
      />
    );
  }

  const value: ContextValue = {
    business: state.business,
    member: state.member,
    userId: state.userId,
    userEmail: state.email,
    actorName: state.member?.name || state.email.split("@")[0] || "Unknown",
    signOut,
  };

  return <BusinessContext.Provider value={value}>{children}</BusinessContext.Provider>;
}

function Onboarding({
  userId,
  email,
  onDone,
}: {
  userId: string;
  email: string;
  onDone: () => void;
}) {
  const [businessName, setBusinessName] = useState("");
  const [yourName, setYourName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!businessName.trim() || !yourName.trim()) {
      setError("Please fill in both fields.");
      return;
    }
    setBusy(true);
    setError(null);

    const slug = `${slugify(businessName)}-${Math.random().toString(36).slice(2, 6)}`;
    const { data: biz, error: bizErr } = await supabase
      .from("businesses")
      .insert({ owner_id: userId, name: businessName.trim(), slug })
      .select("*")
      .single();
    if (bizErr || !biz) {
      setError(bizErr?.message ?? "Could not create the business.");
      setBusy(false);
      return;
    }

    const { error: memErr } = await supabase.from("team_members").insert({
      business_id: biz.id,
      user_id: userId,
      email,
      name: yourName.trim(),
      role: "admin",
      status: "active",
    });
    if (memErr) {
      setError(memErr.message);
      setBusy(false);
      return;
    }
    onDone();
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <form onSubmit={submit} className="w-full max-w-md space-y-4 rounded-2xl border bg-white p-6 shadow-sm">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Set up your business</h1>
          <p className="text-sm text-slate-500">One-time setup for your CRM workspace.</p>
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium text-slate-700">Business name</label>
          <input className={inputClass} value={businessName} onChange={(e) => setBusinessName(e.target.value)} />
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium text-slate-700">Your name</label>
          <input className={inputClass} value={yourName} onChange={(e) => setYourName(e.target.value)} />
        </div>
        {error && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
        <button className={`${btnPrimary} w-full`} disabled={busy}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} Create workspace
        </button>
      </form>
    </div>
  );
}
