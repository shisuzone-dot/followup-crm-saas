import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

function getSupabaseServerClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function normalizeChannel(ch: string | undefined): "whatsapp" | "facebook" | "instagram" {
  const c = (ch || "whatsapp").toLowerCase();
  if (c === "instagram") return "instagram";
  if (c === "facebook" || c === "messenger") return "facebook";
  return "whatsapp";
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const businessId = String(body?.businessId || "").trim();
    const leadId = body?.leadId ? String(body.leadId) : null;
    const recipientPhoneOrId = String(body?.recipient || "").trim();
    const text = String(body?.text || "").trim();
    const senderName = String(body?.senderName || "Agent").trim();
    const channel = normalizeChannel(body?.channel);

    if (!businessId || !text) {
      return NextResponse.json(
        { ok: false, error: "businessId and text are required" },
        { status: 400 }
      );
    }

    const supabase = getSupabaseServerClient();
    const nowIso = new Date().toISOString();

    let liveSent = false;
    let deliveryStatus = "logged_only";
    let providerError: string | null = null;

    if (channel === "whatsapp") {
      const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
      const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
      const cleanPhone = recipientPhoneOrId.replace(/[^\d]/g, "");

      if (phoneNumberId && accessToken && cleanPhone) {
        try {
          const waRes = await fetch(
            `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`,
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                messaging_product: "whatsapp",
                recipient_type: "individual",
                to: cleanPhone,
                type: "text",
                text: { preview_url: false, body: text },
              }),
            }
          );

          const waData = await waRes.json().catch(() => ({}));
          if (waRes.ok) {
            liveSent = true;
            deliveryStatus = "sent_whatsapp";
          } else {
            deliveryStatus = "whatsapp_api_error";
            providerError = String(waData?.error?.message || "WhatsApp API error");
          }
        } catch (err) {
          deliveryStatus = "whatsapp_network_error";
          providerError = err instanceof Error ? err.message : "Network error";
        }
      } else {
        deliveryStatus = "missing_whatsapp_credentials";
      }
    } else {
      const pageAccessToken = process.env.META_PAGE_ACCESS_TOKEN;
      const psid = recipientPhoneOrId.startsWith("meta:")
        ? recipientPhoneOrId.replace(/^meta:/, "")
        : recipientPhoneOrId;

      if (pageAccessToken && psid && !psid.startsWith("unknown:")) {
        try {
          const metaRes = await fetch(
            `https://graph.facebook.com/v21.0/me/messages?access_token=${encodeURIComponent(
              pageAccessToken
            )}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                recipient: { id: psid },
                messaging_type: "RESPONSE",
                message: { text },
              }),
            }
          );

          const metaData = await metaRes.json().catch(() => ({}));
          if (metaRes.ok) {
            liveSent = true;
            deliveryStatus = `sent_${channel}`;
          } else {
            deliveryStatus = "meta_api_error";
            providerError = String(metaData?.error?.message || "Meta API error");
          }
        } catch (err) {
          deliveryStatus = "meta_network_error";
          providerError = err instanceof Error ? err.message : "Network error";
        }
      } else {
        deliveryStatus = "missing_meta_credentials";
      }
    }

    let insertedMessage = null;

    if (supabase) {
      const { data: msgRow, error: msgErr } = await supabase
        .from("messages")
        .insert({
          business_id: businessId,
          lead_id: leadId,
          channel,
          sender_type: "agent",
          sender_name: senderName,
          body: text,
        })
        .select("*")
        .single();

      if (!msgErr && msgRow) {
        insertedMessage = msgRow;
      }

      if (leadId) {
        await supabase
          .from("leads")
          .update({ last_contacted_at: nowIso })
          .eq("id", leadId)
          .eq("business_id", businessId);

        await supabase.from("activity_logs").insert({
          business_id: businessId,
          lead_id: leadId,
          actor_name: senderName,
          action_type: "inbox_reply_sent",
          description: `Sent ${channel} reply (${deliveryStatus}): ${text}`,
        });
      }
    }

    return NextResponse.json(
      {
        ok: true,
        liveSent,
        deliveryStatus,
        providerError,
        message: insertedMessage,
      },
      { status: 200 }
    );
  } catch (err) {
    console.error("Send message route error:", err);
    return NextResponse.json({ ok: false, error: "Invalid request" }, { status: 400 });
  }
}
