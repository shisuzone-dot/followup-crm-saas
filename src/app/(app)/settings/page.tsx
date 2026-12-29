"use client";

import React, { useEffect, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import MetaCapiSettingsCard from "@/components/settings/MetaCapiSettingsCard";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

export default function SettingsPage() {
  const [businessId, setBusinessId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function loadBusiness() {
      setLoading(true);
      setError(null);

      try {
        const { data: userData, error: userErr } = await supabase.auth.getUser();
        const user = userData?.user;

        if (userErr || !user) {
          if (active) {
            setError("আগে লগইন করুন।");
            setLoading(false);
          }
          return;
        }

        const { data: member, error: memberErr } = await supabase
          .from("business_members")
          .select("business_id")
          .eq("user_id", user.id)
          .limit(1)
          .maybeSingle();

        if (!active) return;

        if (memberErr || !member?.business_id) {
          setError("আপনার অ্যাকাউন্টের সাথে কোনো Business যুক্ত পাওয়া যায়নি।");
        } else {
          setBusinessId(member.business_id);
        }
      } catch {
        if (active) setError("Business তথ্য লোড করা যায়নি।");
      } finally {
        if (active) setLoading(false);
      }
    }

    loadBusiness();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-bold">Settings</h1>
        <p className="text-sm text-gray-500">
          আপনার ব্যবসার Meta Pixel ও Server-Side Tracking (CAPI) সেটিংস পরিচালনা করুন।
        </p>
      </div>

      {loading ? (
        <div className="rounded-xl border p-5 text-sm text-gray-500">
          Business লোড হচ্ছে...
        </div>
      ) : error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
          {error}
        </div>
      ) : (
        <MetaCapiSettingsCard supabase={supabase} businessId={businessId} />
      )}
    </div>
  );
}
