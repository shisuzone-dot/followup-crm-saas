import type { LeadStatus } from "@/lib/types";
import { getStatusClasses } from "@/lib/utils";

type Props = {
  status: LeadStatus | null | undefined;
  className?: string;
};

export default function StatusBadge({ status, className }: Props) {
  const label: LeadStatus = status ?? "New Lead";
  const classes = [
    "inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium",
    getStatusClasses(label),
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return <span className={classes}>{label}</span>;
}
