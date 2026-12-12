import type { LeadStatus } from "@/lib/types";
import { getStatusClasses } from "@/lib/utils";
import { cn } from "@/lib/ui";

type Props = {
  status: LeadStatus | string | null | undefined;
  className?: string;
};

export default function StatusBadge({ status, className }: Props) {
  const normalized = typeof status === "string" && status.trim().length > 0 ? status.trim() : "New Lead";
  const classes = cn(
    "inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium",
    getStatusClasses(normalized as LeadStatus),
    className
  );

  return <span className={classes}>{normalized}</span>;
}
