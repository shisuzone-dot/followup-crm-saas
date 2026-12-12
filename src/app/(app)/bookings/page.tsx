"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarCheck, Check, Copy, ExternalLink, Loader2, Phone, Search, Users } from "lucide-react";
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
  btnSecondary,
  button,
  cn,
  emptyStateClass,
  inputClass,
  pageTitleClass,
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
    <div className="space-y-5">
      <div>
        <h1 className={pageTitleClass}>Bookings</h1>
        <p className="text-sm text-slate-500">
          {loading
            ? "Loading…"
            : `${formatNumber(bookings.length)} total booking${bookings.length === 1 ? "" : "s"} · ${formatNumber(upcomingConfirmedCount)} confirmed`}
        </p>
      </div>

      {/* Shareable booking link card */}
      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <CalendarCheck className="h-4 w-4 shrink-0 text-slate-600" />
              <h2 className="text-sm font-semibold text-slate-900">Customer booking link</h2>
            </div>
            <p className="mt-1 truncate font-mono text-xs text-slate-600">{shareUrl}</p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button type="button" onClick={handleCopyLink} className={btnSecondary}>
              {copied ? <Check className="h-4 w-4 text-green-600" /> : <Copy className="h-4 w-4" />}
              {copied ? "Copied" : "Copy link"}
            </button>
            <a
              href={bookingPath}
              target="_blank"
              rel="noreferrer"
              className={button("primary", "md")}
            >
              Open <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </section>

      {notice && (
        <p role="status" className={alertClass("success")}>
          {notice}
        </p>
      )}

      {error && (
        <div role="alert" className={cn(alertClass("error"), "flex items-center justify-between gap-3")}>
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
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            aria-label="Search bookings"
            className={cn(inputClass, "pl-9")}
            placeholder="Search customer name, phone, email or meeting type"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <select
          aria-label="Filter bookings by status"
          className={cn(selectClass, "sm:w-44")}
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
        <div className="flex justify-center py-12 text-slate-400">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : filtered.length === 0 ? (
        <p className={emptyStateClass}>
          {bookings.length === 0
            ? "No bookings yet. Share your booking link above so customers can schedule visits or meetings."
            : "No bookings match your current filter."}
        </p>
      ) : (
        <ul className="space-y-2">
          {filtered.map((booking) => {
            const currentStatus: BookingStatus = booking.status ?? "confirmed";
            const busy = updatingId === booking.id;
            return (
              <li
                key={booking.id}
                className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-medium text-slate-900">{booking.customer_name}</span>
                    <span className={badgeClass(statusBadgeVariant(currentStatus))}>{currentStatus}</span>
                    <span className={badgeClass("slate")}>{meetingTypeLabel(booking.meeting_type)}</span>
                  </div>

                  <p className="mt-1 text-sm font-medium text-slate-700">
                    {formatDateTime(booking.booking_time)}
                    <span className="ml-1.5 text-xs font-normal text-slate-400">
                      ({formatRelativeTime(booking.booking_time)})
                    </span>
                  </p>

                  <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                    <span>{formatPhoneDisplay(booking.customer_phone)}</span>
                    {booking.customer_email && <span>{booking.customer_email}</span>}
                    {booking.team_size !== null && booking.team_size > 0 && (
                      <span className="inline-flex items-center gap-1">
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
                    className={button("secondary", "sm")}
                  >
                    <Phone className="h-3.5 w-3.5" />
                  </a>

                  <select
                    aria-label={`Status for ${booking.customer_name}`}
                    className={cn(selectClass, "w-36 py-1.5 text-xs")}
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
