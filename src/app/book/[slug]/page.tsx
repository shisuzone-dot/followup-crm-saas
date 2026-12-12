"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { useParams } from "next/navigation";
import { CalendarCheck, CheckCircle2, Clock, Loader2, MapPin, Users, Video } from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { Business, MeetingType } from "@/lib/types";
import { formatDateTime, formatNumber, normalizePhone, toLocalInputValue } from "@/lib/utils";
import {
  alertClass,
  btnPrimary,
  cardClass,
  cn,
  inputClass,
  labelClass,
  selectClass,
} from "@/lib/ui";

type BookingFormState = {
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  meetingType: MeetingType;
  teamSize: string;
  bookingTime: string;
};

function defaultBookingSlot(): string {
  const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
  d.setMinutes(0, 0, 0);
  return toLocalInputValue(d);
}

export default function PublicBookingPage() {
  const params = useParams<{ slug: string }>();
  const slug = params?.slug ?? "";
  const uid = useId();

  const [business, setBusiness] = useState<Business | null>(null);
  const [loadingBiz, setLoadingBiz] = useState(true);
  const [bizError, setBizError] = useState<string | null>(null);

  const [form, setForm] = useState<BookingFormState>(() => ({
    customerName: "",
    customerPhone: "",
    customerEmail: "",
    meetingType: "office_visit",
    teamSize: "1",
    bookingTime: defaultBookingSlot(),
  }));

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmedSlot, setConfirmedSlot] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadBusiness() {
      if (!slug) {
        setBizError("Invalid booking link.");
        setLoadingBiz(false);
        return;
      }
      setLoadingBiz(true);
      setBizError(null);
      const { data, error: err } = await supabase
        .from("businesses")
        .select("*")
        .eq("slug", slug)
        .maybeSingle();

      if (cancelled) return;
      if (err) {
        setBizError(err.message);
      } else if (!data) {
        setBizError("This booking page could not be found.");
      } else {
        setBusiness(data as Business);
      }
      setLoadingBiz(false);
    }
    void loadBusiness();
    return () => {
      cancelled = true;
    };
  }, [slug]);

  function update<K extends keyof BookingFormState>(key: K, value: BookingFormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!business || submitting) return;
    setError(null);

    const customerName = form.customerName.trim();
    const customerPhone = normalizePhone(form.customerPhone);
    const customerEmail = form.customerEmail.trim() || null;
    const teamSizeNum = Math.max(1, parseInt(form.teamSize, 10) || 1);
    const chosenDate = new Date(form.bookingTime);

    if (!customerName) {
      setError("Please enter your name.");
      return;
    }
    if (!customerPhone || customerPhone.replace(/\D/g, "").length < 7) {
      setError("Please enter a valid phone number.");
      return;
    }
    if (!form.bookingTime || Number.isNaN(chosenDate.getTime())) {
      setError("Please choose a valid date and time.");
      return;
    }

    setSubmitting(true);
    try {
      const bookingIso = chosenDate.toISOString();

      // Match existing lead by phone within this business if available
      const { data: existingLead } = await supabase
        .from("leads")
        .select("id")
        .eq("business_id", business.id)
        .eq("phone", customerPhone)
        .maybeSingle();

      const { error: bookErr } = await supabase.from("bookings").insert({
        business_id: business.id,
        lead_id: existingLead?.id ?? null,
        customer_name: customerName,
        customer_phone: customerPhone,
        customer_email: customerEmail,
        meeting_type: form.meetingType,
        team_size: teamSizeNum,
        booking_time: bookingIso,
        status: "confirmed",
      });

      if (bookErr) throw bookErr;

      if (existingLead?.id) {
        await supabase
          .from("leads")
          .update({ status: "Visit Booked" })
          .eq("id", existingLead.id)
          .eq("business_id", business.id);
      }

      setConfirmedSlot(formatDateTime(chosenDate));
      setForm({
        customerName: "",
        customerPhone: "",
        customerEmail: "",
        meetingType: form.meetingType,
        teamSize: "1",
        bookingTime: defaultBookingSlot(),
      });
    } catch (err) {
      const msg =
        err && typeof err === "object" && "message" in err
          ? String((err as { message: unknown }).message)
          : "Could not complete your booking. Please try again.";
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  }

  if (loadingBiz) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-slate-500">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  if (bizError || !business) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className={cn(cardClass, "w-full max-w-md p-6 text-center")}>
          <h1 className="text-lg font-semibold text-slate-900">Booking page unavailable</h1>
          <p className="mt-2 text-sm text-slate-500">{bizError ?? "Invalid business link."}</p>
        </div>
      </div>
    );
  }

  const brandColor =
    business.primary_color && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(business.primary_color.trim())
      ? business.primary_color.trim()
      : "#2563eb";

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10 text-slate-900">
      <div className="mx-auto max-w-lg">
        <div className="mb-6 text-center">
          <div
            className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl text-white shadow-xs"
            style={{ backgroundColor: brandColor }}
          >
            <CalendarCheck className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-semibold text-slate-900">{business.name}</h1>
          <p className="mt-1 text-sm text-slate-500">
            Schedule an office visit or online meeting at your convenient time.
          </p>
        </div>

        <div className={cn(cardClass, "p-6 shadow-xs")}>
          {confirmedSlot && (
            <div role="status" className={cn(alertClass("success"), "mb-5 flex items-start gap-2.5")}>
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-700" />
              <div>
                <p className="font-medium">Booking confirmed!</p>
                <p className="mt-0.5 text-xs">
                  Your slot on <span className="font-semibold">{confirmedSlot}</span> has been recorded for{" "}
                  {business.name}.
                </p>
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div>
              <label htmlFor={`${uid}-name`} className={labelClass}>
                Your name *
              </label>
              <input
                id={`${uid}-name`}
                className={inputClass}
                placeholder="Enter your full name"
                value={form.customerName}
                onChange={(e) => update("customerName", e.target.value)}
                disabled={submitting}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor={`${uid}-phone`} className={labelClass}>
                  Phone / WhatsApp *
                </label>
                <input
                  id={`${uid}-phone`}
                  type="tel"
                  inputMode="tel"
                  className={inputClass}
                  placeholder="01XXXXXXXXX"
                  value={form.customerPhone}
                  onChange={(e) => update("customerPhone", e.target.value)}
                  disabled={submitting}
                />
              </div>

              <div>
                <label htmlFor={`${uid}-email`} className={labelClass}>
                  Email (optional)
                </label>
                <input
                  id={`${uid}-email`}
                  type="email"
                  inputMode="email"
                  className={inputClass}
                  placeholder="you@example.com"
                  value={form.customerEmail}
                  onChange={(e) => update("customerEmail", e.target.value)}
                  disabled={submitting}
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor={`${uid}-type`} className={labelClass}>
                  Meeting type
                </label>
                <select
                  id={`${uid}-type`}
                  className={selectClass}
                  value={form.meetingType}
                  onChange={(e) => update("meetingType", e.target.value as MeetingType)}
                  disabled={submitting}
                >
                  <option value="office_visit">Office Visit</option>
                  <option value="google_meet">Google Meet</option>
                </select>
              </div>

              <div>
                <label htmlFor={`${uid}-team`} className={labelClass}>
                  <span className="inline-flex items-center gap-1">
                    <Users className="h-3.5 w-3.5" /> Team size
                  </span>
                </label>
                <input
                  id={`${uid}-team`}
                  type="number"
                  min={1}
                  max={100}
                  className={inputClass}
                  value={form.teamSize}
                  onChange={(e) => update("teamSize", e.target.value)}
                  disabled={submitting}
                />
              </div>
            </div>

            <div>
              <label htmlFor={`${uid}-time`} className={labelClass}>
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" /> Preferred date &amp; time *
                </span>
              </label>
              <input
                id={`${uid}-time`}
                type="datetime-local"
                className={inputClass}
                value={form.bookingTime}
                onChange={(e) => update("bookingTime", e.target.value)}
                disabled={submitting}
              />
            </div>

            <div className="flex flex-wrap items-center gap-4 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" /> In-person or online slot
              </span>
              <span className="inline-flex items-center gap-1">
                <Video className="h-3.5 w-3.5" /> Instant confirmation
              </span>
              <span>
                Attendees: {formatNumber(Math.max(1, parseInt(form.teamSize, 10) || 1))}
              </span>
            </div>

            {error && (
              <p role="alert" className={alertClass("error")}>
                {error}
              </p>
            )}

            <button
              type="submit"
              className={cn(btnPrimary, "w-full")}
              style={{ backgroundColor: brandColor, color: "#ffffff" }}
              disabled={submitting}
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              Confirm booking
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
