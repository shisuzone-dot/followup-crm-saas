import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const VERIFY_TOKEN = process.env.WHATSAPP_VERIFY_TOKEN || "unifirm_whatsapp_verify";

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
    const entries = Array.isArray(payload?.entry) ? payload.entry : [];

    const incomingMessages: Array<{
      messageId: string;
      from: string;
      name: string;
      text: string;
      phoneNumberId?: string;
      timestamp?: string;
    }> = [];

    for (const entry of entries) {
      const changes = Array.isArray(entry?.changes) ? entry.changes : [];
      for (const change of changes) {
        const value = change?.value;
        const phoneNumberId = value?.metadata?.phone_number_id
          ? String(value.metadata.phone_number_id)
          : undefined;
        const contacts = Array.isArray(value?.contacts) ? value.contacts : [];
        const contactNameMap = new Map<string, string>();

        for (const c of contacts) {
          if (c?.wa_id) {
            contactNameMap.set(String(c.wa_id), String(c?.profile?.name || c.wa_id));
          }
        }

        const msgs = Array.isArray(value?.messages) ? value.messages : [];
        for (const m of msgs) {
          const from = String(m?.from || "").trim();
          const messageId = String(m?.id || "").trim();
          const textBody =
            m?.type === "text"
              ? String(m?.text?.body || "")
              : String(m?.[m?.type]?.caption || `[${m?.type || "message"}]`);

          if (from) {
            incomingMessages.push({
              messageId,
              from,
              name: contactNameMap.get(from) || from,
              text: textBody,
              phoneNumberId,
              timestamp: m?.timestamp ? String(m.timestamp) : undefined,
            });
          }
        }
      }
    }

    const supabase = getSupabaseServerClient();
    let savedCount = 0;
    let skippedDuplicateCount = 0;

    if (supabase && incomingMessages.length > 0) {
      const { data: businesses } = await supabase
        .from("businesses")
        .select("id")
        .order("created_at", { ascending: true })
        .limit(1);

      const businessId = businesses?.[0]?.id;

      if (businessId) {
        const nowIso = new Date().toISOString();

        for (const msg of incomingMessages) {
          const { data: existingLeads } = await supabase
            .from("leads")
            .select("id")
            .eq("business_id", businessId)
            .eq("phone", msg.from)
            .limit(1);

          let leadId = existingLeads?.[0]?.id;

          if (!leadId) {
            const { data: createdLead } = await supabase
              .from("leads")
              .insert({
                business_id: businessId,
                name: msg.name,
                phone: msg.from,
                source: "whatsapp",
                status: "new",
                notes: msg.text,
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

          // Duplicate protection: check recent messages for same lead & body within last 30s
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

            const isDuplicate = (recentMsgs ?? []).some((rm) => rm.body === msg.text);
            if (isDuplicate) {
              skippedDuplicateCount += 1;
              continue;
            }
          }

          const { error: insertMsgErr } = await supabase.from("messages").insert({
            business_id: businessId,
            lead_id: leadId ?? null,
            channel: "whatsapp",
            sender_type: "customer",
            sender_name: msg.name,
            body: msg.text,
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
        channel: "whatsapp",
        receivedCount: incomingMessages.length,
        savedCount,
        skippedDuplicateCount,
        messages: incomingMessages,
      },
      { status: 200 }
    );
  } catch (err) {
    console.error("WhatsApp webhook error:", err);
    return NextResponse.json({ ok: false, error: "Invalid payload" }, { status: 400 });
  }
}
