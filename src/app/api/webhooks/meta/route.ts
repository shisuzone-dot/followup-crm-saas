import { NextRequest, NextResponse } from "next/server";

const VERIFY_TOKEN = process.env.META_VERIFY_TOKEN || "unifirm_meta_verify";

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
    const objectType = String(payload?.object || "page");
    const entries = Array.isArray(payload?.entry) ? payload.entry : [];

    const events: Array<{
      platform: "instagram" | "messenger" | "page";
      senderId: string;
      recipientId: string;
      text: string;
    }> = [];

    for (const entry of entries) {
      const messagingList = Array.isArray(entry?.messaging) ? entry.messaging : [];
      for (const ev of messagingList) {
        const senderId = String(ev?.sender?.id || "");
        const recipientId = String(ev?.recipient?.id || "");
        const text = String(ev?.message?.text || "");
        if (senderId || text) {
          events.push({
            platform: objectType === "instagram" ? "instagram" : "messenger",
            senderId,
            recipientId,
            text,
          });
        }
      }

      const changes = Array.isArray(entry?.changes) ? entry.changes : [];
      for (const ch of changes) {
        const val = ch?.value;
        if (val?.sender?.id || val?.message?.text || val?.text) {
          events.push({
            platform: objectType === "instagram" ? "instagram" : "page",
            senderId: String(val?.sender?.id || val?.from?.id || ""),
            recipientId: String(val?.recipient?.id || entry?.id || ""),
            text: String(val?.message?.text || val?.text || ""),
          });
        }
      }
    }

    return NextResponse.json(
      {
        ok: true,
        channel: objectType,
        receivedCount: events.length,
        events,
      },
      { status: 200 }
    );
  } catch (err) {
    console.error("Meta webhook error:", err);
    return NextResponse.json({ ok: false, error: "Invalid payload" }, { status: 400 });
  }
}
