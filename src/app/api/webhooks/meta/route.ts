import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const VERIFY_TOKEN = process.env.META_VERIFY_TOKEN || "unifirm_meta_verify";

function getSupabaseServerClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  if (mode === "subscribe" && token === VERIFY_TOKEN && challenge) {
    return new NextResponse(challenge, { status: 200 });
  }

  return NextResponse.json({ error: "Forbidden" }, { status: 403 });
}

export async function POST(req: NextRequest) {
  try {
    const payload = await req.json();
    const objectType = String(payload?.object || "page").toLowerCase();
    const entries = Array.isArray(payload?.entry) ? payload.entry : [];

    const events: Array<{
      messageId: string;
      platform: "instagram" | "messenger" | "facebook";
      senderId: string;
      recipientId: string;
      text: string;
    }> = [];

    for (const entry of entries) {
      const messagingList = Array.isArray(entry?.messaging) ? entry.messaging : [];
      for (const ev of messagingList) {
        const senderId = String(ev?.sender?.id || "");
        const recipientId = String(ev?.recipient?.id || "");
        const messageId = String(ev?.message?.mid || "");
        const text = String(ev?.message?.text || "");
        if (senderId || text) {
          events.push({
            messageId,
            platform: objectType === "instagram" ? "instagram" : "messenger",
            senderId,
            recipientId,
            text: text || "[Non-text message]",
          });
        }
      }

      const changes = Array.isArray(entry?.changes) ? entry.changes : [];
      for (const ch of changes) {
        const val = ch?.value;
        const senderId = String(val?.sender?.id || val?.from?.id || "");
        const messageId = String(val?.message?.mid || val?.post_id || val?.comment_id || "");
        const text = String(val?.message?.text || val?.text || "");
        if (senderId || text) {
          events.push({
            messageId,
            platform: objectType === "instagram" ? "instagram" : "facebook",
            senderId,
            recipientId: String(val?.recipient?.id || entry?.id || ""),
            text: text || "[Feed/Change event]",
          });
        }
      }
    }

    const supabase = getSupabaseServerClient();
    let savedCount = 0;
    let skippedDuplicateCount = 0;

    if (supabase && events.length > 0) {
      const { data: businesses } = await supabase
        .from("businesses")
        .select("id")
        .order("created_at", { ascending: true })
        .limit(1);

      const businessId = businesses?.[0]?.id;

      if (businessId) {
        const nowIso = new Date().toISOString();

        for (const ev of events) {
          const leadKey = ev.senderId
            ? `meta:${ev.senderId}`
            : `meta:unknown:${Date.now()}`;
          const displayName =
            ev.platform === "instagram"
              ? `IG User ${ev.senderId.slice(-6) || "Guest"}`
              : `FB User ${ev.senderId.slice(-6) || "Guest"}`;

          const { data: existingLeads } = await supabase
            .from("leads")
            .select("id")
            .eq("business_id", businessId)
            .eq("phone", leadKey)
            .limit(1);

          let leadId = existingLeads?.[0]?.id;

          if (!leadId) {
            const { data: createdLead } = await supabase
              .from("leads")
              .insert({
                business_id: businessId,
                name: displayName,
                phone: leadKey,
                source: "facebook",
                status: "new",
                notes: ev.text,
                last_contacted_at: nowIso,
              })
              .select("id")
              .single();

            leadId = createdLead?.id;
          } else {
            await supabase
              .from("leads")
              .update({ last_contacted_at: nowIso })
              .eq("id", leadId)
              .eq("business_id", businessId);
          }

          if (leadId) {
            const thirtySecAgo = new Date(Date.now() - 30_000).toISOString();
            const { data: recentMsgs } = await supabase
              .from("messages")
              .select("id, body, created_at")
              .eq("business_id", businessId)
              .eq("lead_id", leadId)
              .eq("sender_type", "customer")
              .gte("created_at", thirtySecAgo)
              .limit(10);

            const isDuplicate = (recentMsgs ?? []).some((rm) => rm.body === ev.text);
            if (isDuplicate) {
              skippedDuplicateCount += 1;
              continue;
            }
          }

          const { error: insertMsgErr } = await supabase.from("messages").insert({
            business_id: businessId,
            lead_id: leadId ?? null,
            channel: ev.platform === "instagram" ? "instagram" : "facebook",
            sender_type: "customer",
            sender_name: displayName,
            body: ev.text,
          });

          if (!insertMsgErr) {
            savedCount += 1;
          }
        }
      }
    }

    return NextResponse.json(
      {
        ok: true,
        channel: objectType,
        receivedCount: events.length,
        savedCount,
        skippedDuplicateCount,
        events,
      },
      { status: 200 }
    );
  } catch (err) {
    console.error("Meta webhook error:", err);
    return NextResponse.json({ ok: false, error: "Invalid payload" }, { status: 400 });
  }
}
