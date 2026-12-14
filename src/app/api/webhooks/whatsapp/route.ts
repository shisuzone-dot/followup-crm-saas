import { NextRequest, NextResponse } from "next/server";

const VERIFY_TOKEN = process.env.WHATSAPP_VERIFY_TOKEN || "unifirm_whatsapp_verify";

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
      from: string;
      name?: string;
      text: string;
      phoneNumberId?: string;
      timestamp?: string;
    }> = [];

    for (const entry of entries) {
      const changes = Array.isArray(entry?.changes) ? entry.changes : [];
      for (const change of changes) {
        const value = change?.value;
        const phoneNumberId = value?.metadata?.phone_number_id;
        const contacts = Array.isArray(value?.contacts) ? value.contacts : [];
        const contactNameMap = new Map<string, string>();

        for (const c of contacts) {
          if (c?.wa_id) {
            contactNameMap.set(String(c.wa_id), String(c?.profile?.name || c.wa_id));
          }
        }

        const msgs = Array.isArray(value?.messages) ? value.messages : [];
        for (const m of msgs) {
          const from = String(m?.from || "");
          const textBody =
            m?.type === "text"
              ? String(m?.text?.body || "")
              : String(m?.[m?.type]?.caption || `[${m?.type || "message"}]`);

          if (from) {
            incomingMessages.push({
              from,
              name: contactNameMap.get(from) || from,
              text: textBody,
              phoneNumberId,
              timestamp: m?.timestamp,
            });
          }
        }
      }
    }

    return NextResponse.json(
      {
        ok: true,
        channel: "whatsapp",
        receivedCount: incomingMessages.length,
        messages: incomingMessages,
      },
      { status: 200 }
    );
  } catch (err) {
    console.error("WhatsApp webhook error:", err);
    return NextResponse.json({ ok: false, error: "Invalid payload" }, { status: 400 });
  }
}
