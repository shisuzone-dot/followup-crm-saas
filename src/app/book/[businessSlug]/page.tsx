"use client";

import { useState, type FormEvent } from "react";
import { useParams } from "next/navigation";
import { Calendar, CheckCircle2, Clock, Loader2, MapPin, Phone, User, Users } from "lucide-react";

const TIME_SLOTS = ["10:00 AM", "11:30 AM", "02:00 PM", "04:00 PM", "05:30 PM"];
const BOOKING_TYPES = ["Office Visit", "Project Visit", "Google Meet"] as const;

export default function PublicBookingPage() {
  const params = useParams<{ businessSlug: string }>();
  const slug = params?.businessSlug || "workspace";
  const formattedBusinessName = slug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");

  const today = new Date().toISOString().split("T")[0];

  const [customerName, setCustomerName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [bookingType, setBookingType] = useState<(typeof BOOKING_TYPES)[number]>("Office Visit");
  const [bookingDate, setBookingDate] = useState(today);
  const [bookingTime, setBookingTime] = useState(TIME_SLOTS[0]);
  const [teamSize, setTeamSize] = useState(1);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    if (!customerName.trim() || !phone.trim() || !bookingDate || !bookingTime) {
      setError("অনুগ্রহ করে নাম, ফোন নম্বর, তারিখ এবং সময় নির্বাচন করুন।");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessSlug: slug,
          businessName: formattedBusinessName || "Follow-Up CRM",
          customerName: customerName.trim(),
          phone: phone.trim(),
          email: email.trim(),
          bookingType,
          bookingDate,
          bookingTime,
          teamSize,
          notes: notes.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "বুকিং সম্পন্ন করা যায়নি।");
      }

      setConfirmed(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "কিছু একটা সমস্যা হয়েছে। আবার চেষ্টা করুন।");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 px-4 py-10 text-slate-900">
      <div className="mx-auto max-w-2xl overflow-hidden rounded-3xl bg-white shadow-2xl">
        <div className="bg-gradient-to-r from-indigo-600 to-purple-600 p-6 text-white sm:p-8">
          <p className="text-xs font-bold uppercase tracking-wider text-indigo-100">
            Schedule a Session
          </p>
          <h1 className="mt-1 text-2xl font-black sm:text-3xl">
            {formattedBusinessName || "Book an Appointment"}
          </h1>
          <p className="mt-2 text-sm text-indigo-100">
            আপনার সুবিধামতো তারিখ, সময় এবং ভিজিট/মিটিংয়ের ধরন বেছে নিয়ে বুকিং কনফার্ম করুন।
          </p>
        </div>

        <div className="p-6 sm:p-8">
          {confirmed ? (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center">
              <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
              <h2 className="mt-3 text-xl font-extrabold text-emerald-950">
                বুকিং সফলভাবে কনফার্ম হয়েছে!
              </h2>
              <p className="mt-2 text-sm font-medium text-emerald-800">
                {bookingType} • {bookingDate} • {bookingTime} ({teamSize} জন)
              </p>
              <button
                type="button"
                onClick={() => {
                  setConfirmed(false);
                  setCustomerName("");
                  setPhone("");
                  setEmail("");
                  setNotes("");
                }}
                className="mt-5 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-700"
              >
                নতুন আরেকটি বুকিং করুন
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
              {error && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-700">
                  {error}
                </div>
              )}

              <div>
                <label className="mb-2 block text-xs font-extrabold uppercase text-slate-600">
                  বুকিংয়ের ধরন
                </label>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {BOOKING_TYPES.map((type) => (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setBookingType(type)}
                      className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                        bookingType === type
                          ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <MapPin className="h-4 w-4" />
                      <span>{type}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-extrabold uppercase text-slate-600">
                    তারিখ *
                  </label>
                  <div className="relative">
                    <Calendar className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                    <input
                      type="date"
                      min={today}
                      value={bookingDate}
                      onChange={(e) => setBookingDate(e.target.value)}
                      required
                      className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-3.5 text-sm font-semibold text-slate-900 outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-extrabold uppercase text-slate-600">
                    টিম মেম্বার সংখ্যা
                  </label>
                  <div className="relative">
                    <Users className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                    <input
                      type="number"
                      min={1}
                      max={200}
                      value={teamSize}
                      onChange={(e) => setTeamSize(Number(e.target.value) || 1)}
                      className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-3.5 text-sm font-semibold text-slate-900 outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="mb-2 block text-xs font-extrabold uppercase text-slate-600">
                  সময় নির্বাচন করুন *
                </label>
                <div className="flex flex-wrap gap-2">
                  {TIME_SLOTS.map((slot) => (
                    <button
                      key={slot}
                      type="button"
                      onClick={() => setBookingTime(slot)}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                        bookingTime === slot
                          ? "border-indigo-600 bg-indigo-600 text-white"
                          : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      <Clock className="h-3.5 w-3.5" />
                      <span>{slot}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-extrabold uppercase text-slate-600">
                    আপনার নাম *
                  </label>
                  <div className="relative">
                    <User className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                    <input
                      type="text"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="আপনার পূর্ণ নাম"
                      required
                      className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-3.5 text-sm font-semibold text-slate-900 outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-extrabold uppercase text-slate-600">
                    ফোন / WhatsApp নম্বর *
                  </label>
                  <div className="relative">
                    <Phone className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="017XXXXXXXX"
                      required
                      className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-3.5 text-sm font-semibold text-slate-900 outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-extrabold uppercase text-slate-600">
                  ইমেইল (ঐচ্ছিক)
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-semibold text-slate-900 outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-extrabold uppercase text-slate-600">
                  অতিরিক্ত নোট (ঐচ্ছিক)
                </label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="আপনার প্রয়োজন বা প্রশ্ন থাকলে লিখুন..."
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-semibold text-slate-900 outline-none focus:border-indigo-500"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-extrabold text-white shadow-md transition hover:bg-indigo-700 disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>কনফার্ম করা হচ্ছে...</span>
                  </>
                ) : (
                  <span>Confirm Booking</span>
                )}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
