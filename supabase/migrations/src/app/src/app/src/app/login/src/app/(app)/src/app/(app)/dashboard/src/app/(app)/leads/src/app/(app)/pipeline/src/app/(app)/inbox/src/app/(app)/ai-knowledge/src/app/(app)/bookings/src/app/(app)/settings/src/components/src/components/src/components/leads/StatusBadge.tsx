import type { LeadStatus } from "@/lib/types";

const COLORS: Record<LeadStatus, string> = {
  "New Lead": "bg-slate-100 text-slate-700",
  Contacted: "bg-blue-100 text-blue-700",
  Interested: "bg-indigo-100 text-indigo-700",
  "Visit Booked": "bg-purple-100 text-purple-700",
  Visited: "bg-amber-100 text-amber-800",
  Negotiation: "bg-orange-100 text-orange-800",
  Closed: "bg-green-100 text-green-700",
};

export default function StatusBadge({ status }: { status: LeadStatus | null }) {
  const s = status ?? "New Lead";
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${COLORS[s]}`}>{s}</span>
  );
}
