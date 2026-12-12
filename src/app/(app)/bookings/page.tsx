"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarCheck,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Phone,
  Search,
  Users,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { Booking, BookingStatus } from "@/lib/types";
import {
  formatDateTime,
  formatNumber,
  formatPhoneDisplay,
  formatRelativeTime,
} from "@/lib/utils";
import {
  alertClass,
  badgeClass,
  button,
  cn,
  emptyStateClass,
  inputClass,
  selectClass,
} from "@/lib/ui";
import { useBusiness } from "@/components/BusinessProvider";

type StatusFilter = "all" | BookingStatus;

const BOOKING_STATUSES: { value: BookingStatus; label: string }[] = [
  { value: "confirmed", label: "Confirmed" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
  { value: "no_show", label: "No show" },
];

function statusBadgeVariant(status: string | null | undefined): "blue" | "green" | "red" | "amber" | "slate" {
  switch (status) {
    case "confirmed":
      return "blue";
    case "completed":
      return "green";
    case "cancelled":
      return "red";
    case "no_show":
      return "amber";
    default:
      return "slate";
  }
}

function meetingTypeLabel(type: string | null | undefined): string {
  if (!type) return "Meeting";
  if (type === "office_visit") return "Office visit";
  if (type === "google_meet") return "Google Meet";
  return type
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function errorMessage(err: unknown): string {
  if (err && typeof err === "object" && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  return "Something went wrong.";
}

export default function BookingsPage() {
  const { business, actorName } = useBusiness();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [origin, setOrigin] = useState("");
  const noticeTimer = useRef<number | null>(null);
  const copyTimer = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(window.location.origin);
    }
  }, []);

  const flash = useCallback((message: string) => {
    setNotice(message);
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 3500);
  }, []);

  useEffect(
    () => () => {
      if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    },
    []
  );

  const load = useCallback(async () => {
    setError(null);
    const { data, error: fetchErr } = await supabase
      .from("bookings")
      .select("*")
      .eq("business_id", business.id)
      .order("booking_time", { ascending: true })
      .limit(1000);

    if (fetchErr) {
      setError(fetchErr.message);
    } else {
      setBookings((data ?? []) as Booking[]);
    }
    setLoading(false);
  }, [business.id]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  const bookingPath = `/book/${business.slug}`;
  const shareUrl = origin ? `${origin}${bookingPath}` : bookingPath;

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setError("Could not copy link automatically. Please copy it manually.");
    }
  }

  async function updateStatus(booking: Booking, nextStatus: BookingStatus) {
    if (updatingId === booking.id || booking.status === nextStatus) return;
    const prevStatus = booking.status;
    setError(null);
    setUpdatingId(booking.id);
    setBookings((prev) => prev.map((b) => (b.id === booking.id ? { ...b, status: nextStatus } : b)));

    try {
      const { error: updErr } = await supabase
        .from("bookings")
        .update({ status: nextStatus })
        .eq("id", booking.id)
        .eq("business_id", business.id);
      if (updErr) throw updErr;

      if (booking.lead_id) {
        await supabase.from("activity_logs").insert({
          business_id: business.id,
          lead_id: booking.lead_id,
          actor_name: actorName,
          action_type: "booking_updated",
          description: `Booking for ${booking.customer_name} marked as ${nextStatus}`,
        });
      }

      flash(`Booking for ${booking.customer_name} updated to ${nextStatus}.`);
    } catch (err) {
      setBookings((prev) => prev.map((b) => (b.id === booking.id ? { ...b, status: prevStatus } : b)));
      setError(errorMessage(err));
    } finally {
      setUpdatingId(null);
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bookings.filter((b) => {
      if (statusFilter !== "all" && (b.status ?? "confirmed") !== statusFilter) return false;
      if (!q) return true;
      return (
        b.customer_name.toLowerCase().includes(q) ||
        b.customer_phone.toLowerCase().includes(q) ||
        (b.customer_email ?? "").toLowerCase().includes(q) ||
        (b.meeting_type ?? "").toLowerCase().includes(q)
      );
    });
  }, [bookings, search, statusFilter]);

  const upcomingConfirmedCount = useMemo(
    () => bookings.filter((b) => (b.status ?? "confirmed") === "confirmed").length,
    [bookings]
  );

  return (
    <div className="space-y-6">
      {/* VIP Bookings Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-emerald-100/90 bg-gradient-to-r from-white via-emerald-50/50 to-sky-50/50 p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="mb-1 inline-flex items-center gap-1.5 rounded-full bg-emerald-600/10 px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-emerald-700">
            <CalendarCheck className="h-3.5 w-3.5 text-emerald-600" /> Appointment &amp; Visit Hub
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            Bookings
          </h1>
          <p className="mt-0.5 text-sm font-semibold text-slate-600">
            {loading
              ? "Loading…"
              : `${formatNumber(bookings.length)} total booking${bookings.length === 1 ? "" : "s"} · ${formatNumber(upcomingConfirmedCount)} confirmed`}
          </p>
        </div>

        <span className="inline-flex items-center gap-1.5 self-start rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-1.5 text-xs font-extrabold text-sky-700 sm:self-auto">
          {formatNumber(upcomingConfirmedCount)} Confirmed
        </span>
      </div>

      {/* Shareable booking link card */}
      <section className="overflow-hidden rounded-2xl border border-indigo-200/80 bg-gradient-to-r from-white via-indigo-50/40 to-white p-5 shadow-xs">
        <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-100 text-indigo-700">
                <CalendarCheck className="h-4 w-4 shrink-0" />
              </span>
              <h2 className="text-sm font-extrabold tracking-tight text-slate-900">
                Customer booking link
              </h2>
            </div>
            <p className="mt-2 truncate rounded-xl border border-slate-200/90 bg-white px-3 py-1.5 font-mono text-xs font-bold text-indigo-700 shadow-2xs">
              {shareUrl}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
            <button
              type="button"
              onClick={handleCopyLink}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-extrabold text-slate-700 shadow-2xs transition hover:bg-slate-50"
            >
              {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4 text-indigo-600" />}
              {copied ? "Copied" : "Copy link"}
            </button>
            <a
              href={bookingPath}
              target="_blank"
              rel="noreferrer"
              style={{
                backgroundColor: "var(--brand-color, #2563eb)",
                color: "var(--brand-contrast, #ffffff)",
              }}
              className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold shadow-xs transition hover:brightness-110"
            >
              Open <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </section>

      {notice && (
        <p role="status" className={cn(alertClass("success"), "rounded-xl font-bold shadow-2xs")}>
          {notice}
        </p>
      )}

      {error && (
        <div role="alert" className={cn(alertClass("error"), "flex items-center justify-between gap-3 rounded-xl font-semibold")}>
          <span>{error}</span>
          <button
            type="button"
            className={button("secondary", "sm")}
            onClick={() => {
              setLoading(true);
              void load();
            }}
          >
            Retry
          </button>
        </div>
      )}

      {/* Search & status filter */}
      <div className="flex flex-col gap-2.5 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-xs sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-emerald-600" />
          <input
            type="search"
            aria-label="Search bookings"
            className={cn(inputClass, "rounded-xl border-slate-200 bg-slate-50/60 pl-10 font-semibold focus:bg-white")}
            placeholder="Search customer name, phone, email or meeting type"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <select
          aria-label="Filter bookings by status"
          className={cn(selectClass, "rounded-xl border-slate-200 bg-slate-50/60 font-bold text-slate-700 sm:w-44")}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
        >
          <option value="all">All statuses</option>
          {BOOKING_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="flex justify-center rounded-2xl border border-slate-200 bg-white py-14 text-emerald-600 shadow-xs">
          <Loader2 className="h-7 w-7 animate-spin" />
        </div>
      ) : filtered.length === 0 ? (
        <p className={cn(emptyStateClass, "rounded-2xl border border-slate-200 bg-white p-8 font-semibold")}>
          {bookings.length === 0
            ? "No bookings yet. Share your booking link above so customers can schedule visits or meetings."
            : "No bookings match your current filter."}
        </p>
      ) : (
        <ul className="space-y-3">
          {filtered.map((booking) => {
            const currentStatus: BookingStatus = booking.status ?? "confirmed";
            const busy = updatingId === booking.id;
            const leftBar =
              currentStatus === "completed"
                ? "border-l-4 border-l-emerald-500"
                : currentStatus === "cancelled"
                  ? "border-l-4 border-l-rose-500"
                  : currentStatus === "no_show"
                    ? "border-l-4 border-l-amber-500"
                    : "border-l-4 border-l-sky-500";

            return (
              <li
                key={booking.id}
                className={cn(
                  "flex flex-col gap-3.5 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs transition-all hover:-translate-y-0.5 hover:shadow-md sm:flex-row sm:items-center sm:justify-between",
                  leftBar
                )}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-base font-extrabold tracking-tight text-slate-900">
                      {booking.customer_name}
                    </span>
                    <span className={cn(badgeClass(statusBadgeVariant(currentStatus)), "font-bold")}>
                      {currentStatus}
                    </span>
                    <span className={cn(badgeClass("slate"), "font-bold")}>
                      {meetingTypeLabel(booking.meeting_type)}
                    </span>
                  </div>

                  <p className="mt-1.5 text-sm font-bold text-slate-800">
                    {formatDateTime(booking.booking_time)}
                    <span className="ml-1.5 text-xs font-semibold text-slate-400">
                      ({formatRelativeTime(booking.booking_time)})
                    </span>
                  </p>

                  <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-slate-500">
                    <span>{formatPhoneDisplay(booking.customer_phone)}</span>
                    {booking.customer_email && <span>{booking.customer_email}</span>}
                    {booking.team_size !== null && booking.team_size > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 font-bold text-slate-700">
                        <Users className="h-3.5 w-3.5" /> {formatNumber(booking.team_size)}{" "}
                        {booking.team_size === 1 ? "person" : "people"}
                      </span>
                    )}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <a
                    href={`tel:${booking.customer_phone}`}
                    aria-label={`Call ${booking.customer_name}`}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-700 transition hover:bg-indigo-100"
                  >
                    <Phone className="h-4 w-4" />
                  </a>

                  <select
                    aria-label={`Status for ${booking.customer_name}`}
                    className={cn(selectClass, "w-36 rounded-xl border-slate-200 bg-slate-50/70 py-1.5 text-xs font-bold text-slate-700")}
                    value={currentStatus}
                    disabled={busy}
                    onChange={(e) => void updateStatus(booking, e.target.value as BookingStatus)}
                  >
                    {BOOKING_STATUSES.map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
