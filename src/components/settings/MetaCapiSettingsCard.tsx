"use client";

import React, { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

type MetaCapiSettingsCardProps = {
  supabase: SupabaseClient;
  businessId: string;
};

type SettingsState = {
  metaPixelId: string;
  metaCapiToken: string;
  hasCapiToken: boolean;
  capiTokenMasked: string | null;
  capiEnabled: boolean;
  capiTestEventCode: string;
};

export default function MetaCapiSettingsCard({
  supabase,
  businessId,
}: MetaCapiSettingsCardProps) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [state, setState] = useState<SettingsState>({
    metaPixelId: "",
    metaCapiToken: "",
    hasCapiToken: false,
    capiTokenMasked: null,
    capiEnabled: false,
    capiTestEventCode: "",
  });

  useEffect(() => {
    let active = true;

    async function loadSettings() {
      if (!businessId) return;
      setLoading(true);
      setError(null);

      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData.session?.access_token;

        const res = await fetch(
          `/api/settings/meta-capi?businessId=${encodeURIComponent(businessId)}`,
          {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          }
        );
        const data = await res.json();

        if (!active) return;

        if (!res.ok || !data.ok) {
          setError(data.error || "সেটিংস লোড করা যায়নি।");
        } else {
          setState({
            metaPixelId: data.settings.metaPixelId ?? "",
            metaCapiToken: "",
            hasCapiToken: Boolean(data.settings.hasCapiToken),
            capiTokenMasked: data.settings.capiTokenMasked ?? null,
            capiEnabled: Boolean(data.settings.capiEnabled),
            capiTestEventCode: data.settings.capiTestEventCode ?? "",
          });
        }
      } catch {
        if (active) setError("নেটওয়ার্ক সমস্যা হয়েছে।");
      } finally {
        if (active) setLoading(false);
      }
    }

    loadSettings();
    return () => {
      active = false;
    };
  }, [supabase, businessId]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    setError(null);

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;

      const res = await fetch("/api/settings/meta-capi", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          businessId,
          metaPixelId: state.metaPixelId,
          metaCapiToken: state.metaCapiToken.trim() ? state.metaCapiToken.trim() : undefined,
          capiEnabled: state.capiEnabled,
          capiTestEventCode: state.capiTestEventCode,
        }),
      });

      const data = await res.json();

      if (!res.ok || !data.ok) {
        setError(data.error || "সেভ করা যায়নি।");
      } else {
        setState((prev) => ({
          ...prev,
          metaPixelId: data.settings.metaPixelId ?? "",
          metaCapiToken: "",
          hasCapiToken: Boolean(data.settings.hasCapiToken),
          capiTokenMasked: data.settings.capiTokenMasked ?? null,
          capiEnabled: Boolean(data.settings.capiEnabled),
          capiTestEventCode: data.settings.capiTestEventCode ?? "",
        }));
        setMessage("Meta CAPI সেটিংস নিরাপদে সেভ হয়েছে।");
      }
    } catch {
      setError("সেভ করার সময় সমস্যা হয়েছে।");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <div className="p-4 text-sm text-gray-500">Meta CAPI সেটিংস লোড হচ্ছে...</div>;
  }

  return (
    <form onSubmit={handleSave} className="space-y-4 rounded-xl border p-5">
      <div>
        <h3 className="text-base font-semibold">Meta Server-Side Tracking (CAPI)</h3>
        <p className="text-xs text-gray-500">
          আপনার Access Token শুধু সার্ভারে সংরক্ষিত থাকবে; ব্রাউজারে সম্পূর্ণ টোকেন দেখানো হবে না।
        </p>
      </div>

      <label className="flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          checked={state.capiEnabled}
          onChange={(e) => setState((prev) => ({ ...prev, capiEnabled: e.target.checked }))}
        />
        অর্ডার কনফার্ম হলে সার্ভার থেকে Purchase ইভেন্ট পাঠান
      </label>

      <div className="space-y-1">
        <label className="block text-sm font-medium">Meta Pixel ID</label>
        <input
          type="text"
          value={state.metaPixelId}
          onChange={(e) => setState((prev) => ({ ...prev, metaPixelId: e.target.value }))}
          placeholder="যেমন: 123456789012345"
          className="w-full rounded-lg border px-3 py-2 text-sm"
        />
      </div>

      <div className="space-y-1">
        <label className="block text-sm font-medium">
          Meta CAPI Access Token{" "}
          {state.hasCapiToken && state.capiTokenMasked ? (
            <span className="text-xs text-green-600">(সেভ আছে: {state.capiTokenMasked})</span>
          ) : null}
        </label>
        <input
          type="password"
          value={state.metaCapiToken}
          onChange={(e) => setState((prev) => ({ ...prev, metaCapiToken: e.target.value }))}
          placeholder={state.hasCapiToken ? "নতুন টোকেন দিলে তবেই বদলাবে" : "Access Token পেস্ট করুন"}
          className="w-full rounded-lg border px-3 py-2 text-sm"
        />
      </div>

      <div className="space-y-1">
        <label className="block text-sm font-medium">Test Event Code (ঐচ্ছিক)</label>
        <input
          type="text"
          value={state.capiTestEventCode}
          onChange={(e) => setState((prev) => ({ ...prev, capiTestEventCode: e.target.value }))}
          placeholder="শুধু টেস্ট করার সময় দিন, লাইভে খালি রাখুন"
          className="w-full rounded-lg border px-3 py-2 text-sm"
        />
      </div>

      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      {message ? <p className="text-sm text-green-600">{message}</p> : null}

      <button
        type="submit"
        disabled={saving}
        className="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
      >
        {saving ? "সেভ হচ্ছে..." : "Save Tracking Settings"}
      </button>
    </form>
  );
}
