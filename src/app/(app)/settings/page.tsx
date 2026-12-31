"use client";

import React from "react";
import MetaCapiSettingsCard from "@/components/settings/MetaCapiSettingsCard";
import { useBusiness } from "@/components/BusinessProvider";
import { supabase } from "@/lib/supabase";

export default function SettingsPage() {
  // The active business comes from the sidebar switcher, so settings never mix up businesses.
  const { business } = useBusiness();

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-bold">Settings</h1>
        <p className="text-sm text-gray-500">
          বিজনেস: <span className="font-medium text-gray-700">{business.name}</span> — এই ব্যবসার Meta Pixel ও
          Server-Side Tracking (CAPI) সেটিংস পরিচালনা করুন।
        </p>
      </div>

      <MetaCapiSettingsCard key={business.id} supabase={supabase} businessId={business.id} />
    </div>
  );
}
