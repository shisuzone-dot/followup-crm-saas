import { NextResponse, type NextRequest } from "next/server";
import { sendDiscordAlert, type AlertEventType } from "@/lib/notifications";

type RequestBody = {
  webhookUrl?: string;
  businessName?: string;
  event?: AlertEventType;
  title?: string;
  description?: string;
  fields?: Array<{ name: string; value: string; inline?: boolean }>;
};

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as RequestBody;
    const webhookUrl = (body.webhookUrl ?? process.env.DISCORD_WEBHOOK_URL ?? "").trim();

    if (!webhookUrl) {
      return NextResponse.json(
        { ok: false, error: "Discord webhook URL is missing." },
        { status: 400 }
      );
    }

    const result = await sendDiscordAlert({
      webhookUrl,
      businessName: body.businessName?.trim() || "Workspace",
      event: body.event ?? "overdue_followup",
      title: body.title?.trim() || "CRM Alert",
      description: body.description?.trim() || "A new CRM event occurred.",
      fields: body.fields,
    });

    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.error }, { status: 502 });
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON payload." },
      { status: 400 }
    );
  }
}
