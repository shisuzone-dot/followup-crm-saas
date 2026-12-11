/**
 * Canonical phone format used for duplicate detection.
 * Bangladeshi numbers (+8801XXXXXXXXX, 8801XXXXXXXXX, 01XXXXXXXXX) all become 01XXXXXXXXX.
 * Other international numbers are stored as +<digits>.
 */
export function normalizePhone(input: string): string {
  const raw = input.trim();
  let digits = raw.replace(/\D/g, "");
  if (!digits) return "";
  let international = raw.startsWith("+");
  if (digits.startsWith("00")) {
    digits = digits.slice(2);
    international = true;
  }
  if (digits.startsWith("8801") && digits.length === 13) return "0" + digits.slice(3);
  return international ? `+${digits}` : digits;
}

export function isValidPhone(phone: string): boolean {
  const len = phone.replace(/\D/g, "").length;
  return len >= 7 && len <= 15;
}

/** Digits-only international number for wa.me links. */
export function toWhatsAppNumber(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return /^01\d{9}$/.test(digits) ? "880" + digits.slice(1) : digits;
}

export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(sec).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** "12m", "5h", "3d" */
export function humanizeMs(ms: number): string {
  const minutes = Math.floor(Math.abs(ms) / 60000);
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Value for <input type="datetime-local"> in the user's local timezone. */
export function toLocalInputValue(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function slugify(input: string): string {
  const s = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return s || "business";
}
