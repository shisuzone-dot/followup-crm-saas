import { NextResponse, type NextRequest } from "next/server";
import { supabase } from "@/lib/supabase";
import { sendDiscordAlert } from "@/lib/notifications";

export type BookingStatus = "pending" | "confirmed" | "completed" | "cancelled";

type BookingPayload = {
  businessSlug?: string;
  businessName?: string;
  customerName: string;
  phone: string;
  email?: string;
  bookingType: "Office Visit" | "Project Visit" | "Google Meet";
  bookingDate: string;
  bookingTime: string;
  teamSize?: number;
  notes?: string;
};

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const slug = searchParams.get("businessSlug")?.trim();

    let query = supabase
      .from("bookings")
      .select("*")
      .order("created_at", { ascending: false });

    if (slug) {
      query = query.eq("business_slug", slug);
    }

    const { data, error } = await query;

    if (error) {
      return NextResponse.json({
        ok: true,
        bookings: [],
        warning: error.message,
      });
    }

    return NextResponse.json({
      ok: true,
      bookings: data ?? [],
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Failed to fetch bookings." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as BookingPayload;
    const customerName = body.customerName?.trim();
    const phone = body.phone?.trim();
    const bookingDate = body.bookingDate?.trim();
    const bookingTime = body.bookingTime?.trim();

    if (!customerName || !phone || !bookingDate || !bookingTime) {
      return NextResponse.json(
        { ok: false, error: "নাম, ফোন নম্বর, তারিখ এবং সময় আবশ্যক।" },
        { status: 400 }
      );
    }

    const bookingRecord = {
      business_slug: body.businessSlug?.trim() || "default",
      customer_name: customerName,
      phone,
      email: body.email?.trim() || null,
      booking_type: body.bookingType || "Office Visit",
      booking_date: bookingDate,
      booking_time: bookingTime,
      team_size: Number(body.teamSize) > 0 ? Number(body.teamSize) : 1,
      notes: body.notes?.trim() || null,
      status: "confirmed" as BookingStatus,
    };

    const { data, error } = await supabase
      .from("bookings")
      .insert(bookingRecord)
      .select()
      .maybeSingle();

    const webhookUrl = (process.env.DISCORD_WEBHOOK_URL ?? "").trim();
    if (webhookUrl) {
      await sendDiscordAlert({
        webhookUrl,
        businessName: body.businessName?.trim() || body.businessSlug || "Follow-Up CRM",
        event: "booking_created",
        title: "নতুন বুকিং কনফার্ম হয়েছে",
        description: `${customerName} (${phone}) একটি ${bookingRecord.booking_type} বুক করেছেন।`,
        fields: [
          { name: "তারিখ ও সময়", value: `${bookingDate} • ${bookingTime}`, inline: true },
          { name: "টিম মেম্বার", value: `${bookingRecord.team_size} জন`, inline: true },
          { name: "ইমেইল", value: bookingRecord.email || "দেওয়া হয়নি", inline: false },
        ],
      });
    }

    return NextResponse.json({
      ok: true,
      savedToDatabase: !error,
      booking: data ?? bookingRecord,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "বুকিং প্রসেস করতে সমস্যা হয়েছে।" },
      { status: 500 }
    );
  }
}
