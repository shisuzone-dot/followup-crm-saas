import { NextResponse } from "next/server";

type KnowledgeEntry = {
  question?: string;
  answer?: string;
  category?: string;
};

type RequestBody = {
  message?: string;
  businessName?: string;
  knowledge?: KnowledgeEntry[];
};

export async function POST(req: Request) {
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: "GEMINI_API_KEY is not configured in Vercel Environment Variables." },
        { status: 500 }
      );
    }

    const body = (await req.json()) as RequestBody;
    const customerMessage = (body.message ?? "").trim();
    if (!customerMessage) {
      return NextResponse.json({ error: "Customer message or prompt is required." }, { status: 400 });
    }

    const businessName = (body.businessName ?? "our business").trim();
    const knowledgeItems = Array.isArray(body.knowledge) ? body.knowledge.slice(0, 100) : [];

    const knowledgeBlock =
      knowledgeItems.length > 0
        ? knowledgeItems
            .map((item, index) => {
              const cat = item.category ? ` [${item.category}]` : "";
              return `${index + 1}.${cat} Q: ${item.question ?? ""}\n   A: ${item.answer ?? ""}`;
            })
            .join("\n")
        : "No specific Q&A entries provided yet.";

    const systemInstruction = `You are a helpful sales and customer support assistant for "${businessName}".
Use the business knowledge base below to answer accurately, concisely, and politely.
Match the customer's language (Bangla or English) naturally. If the exact answer is not in the knowledge base, give a helpful general response without inventing false prices, promises, or policies, and offer a call or booking.

Business Knowledge Base:
${knowledgeBlock}`;

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(
      apiKey
    )}`;

    const geminiRes = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: {
          parts: [{ text: systemInstruction }],
        },
        contents: [
          {
            role: "user",
            parts: [{ text: customerMessage }],
          },
        ],
        generationConfig: {
          temperature: 0.4,
          maxOutputTokens: 500,
        },
      }),
    });

    const data = await geminiRes.json();
    if (!geminiRes.ok) {
      const apiMsg =
        data?.error?.message && typeof data.error.message === "string"
          ? data.error.message
          : "Failed to generate AI reply.";
      return NextResponse.json({ error: apiMsg }, { status: geminiRes.status });
    }

    const parts = data?.candidates?.[0]?.content?.parts;
    const replyText = Array.isArray(parts)
      ? parts
          .map((p: { text?: string }) => (typeof p?.text === "string" ? p.text : ""))
          .join("")
          .trim()
      : "";

    if (!replyText) {
      return NextResponse.json({ error: "AI returned an empty response." }, { status: 502 });
    }

    return NextResponse.json({ reply: replyText });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unexpected server error.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
