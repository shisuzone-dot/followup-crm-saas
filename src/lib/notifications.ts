export type AlertEventType =
  | "overdue_followup"
  | "booking_created"
  | "new_lead"
  | "payment_received";

export type DiscordAlertPayload = {
  webhookUrl: string;
  businessName: string;
  event: AlertEventType;
  title: string;
  description: string;
  fields?: Array<{ name: string; value: string; inline?: boolean }>;
};

const EVENT_COLOR: Record<AlertEventType, number> = {
  overdue_followup: 0xe11d48,
  booking_created: 0x4f46e5,
  new_lead: 0x059669,
  payment_received: 0xd97706,
};

export async function sendDiscordAlert(
  payload: DiscordAlertPayload
): Promise<{ ok: boolean; error?: string }> {
  const url = payload.webhookUrl.trim();
  if (!url.startsWith("https://discord.com/api/webhooks/") && !url.startsWith("https://discordapp.com/api/webhooks/")) {
    return { ok: false, error: "Invalid Discord webhook URL." };
  }

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        embeds: [
          {
            title: payload.title,
            description: payload.description,
            color: EVENT_COLOR[payload.event] ?? 0x4f46e5,
            fields: payload.fields ?? [],
            footer: { text: `${payload.businessName} • Follow-Up OS` },
            timestamp: new Date().toISOString(),
          },
        ],
      }),
    });

    if (!res.ok) {
      return { ok: false, error: `Discord responded with status ${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to send Discord alert.";
    return { ok: false, error: message };
  }
}
