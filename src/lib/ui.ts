/** Joins class names, skipping falsy values. */
export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

/*
 * Brand color: <BusinessProvider> sets the CSS variables --brand-color and --brand-contrast.
 * Anything below that uses var(--brand-color, #2563eb) follows the active business's primary color
 * and falls back to blue when no provider is present.
 * (Class names are written out in full so Tailwind can detect them.)
 */

/* -------------------------------------------------------------------------- */
/*  Buttons                                                                   */
/* -------------------------------------------------------------------------- */

export type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";
export type ButtonSize = "sm" | "md" | "lg";

const buttonBase =
  "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors " +
  "focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 " +
  "disabled:cursor-not-allowed disabled:opacity-60";

const buttonVariants: Record<ButtonVariant, string> = {
  primary:
    "bg-[var(--brand-color,#2563eb)] text-[var(--brand-contrast,#ffffff)] hover:brightness-90 " +
    "focus-visible:ring-[var(--brand-color,#2563eb)]",
  secondary:
    "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 focus-visible:ring-slate-400",
  danger: "bg-red-600 text-white hover:bg-red-700 focus-visible:ring-red-500",
  ghost: "text-slate-600 hover:bg-slate-100 focus-visible:ring-slate-400",
};

const buttonSizes: Record<ButtonSize, string> = {
  sm: "px-3 py-1.5 text-xs",
  md: "px-4 py-2 text-sm",
  lg: "px-5 py-2.5 text-base",
};

export function button(variant: ButtonVariant = "primary", size: ButtonSize = "md"): string {
  return cn(buttonBase, buttonVariants[variant], buttonSizes[size]);
}

export const btnPrimary = button("primary");
export const btnSecondary = button("secondary");
export const btnDanger = button("danger");
export const btnGhost = button("ghost");

export const btnIcon =
  "inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 bg-white " +
  "text-slate-600 transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 " +
  "focus-visible:ring-slate-400 disabled:cursor-not-allowed disabled:opacity-60";

/* -------------------------------------------------------------------------- */
/*  Form fields                                                               */
/* -------------------------------------------------------------------------- */

export const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 " +
  "placeholder:text-slate-400 focus:border-[var(--brand-color,#2563eb)] focus:outline-none " +
  "focus:ring-1 focus:ring-[var(--brand-color,#2563eb)] disabled:bg-slate-100 disabled:text-slate-500";

const inputErrorClass =
  "w-full rounded-lg border border-red-500 bg-white px-3 py-2 text-sm text-slate-900 " +
  "placeholder:text-slate-400 focus:border-red-500 focus:outline-none " +
  "focus:ring-1 focus:ring-red-500 disabled:bg-slate-100 disabled:text-slate-500";

/** Input classes, optionally in the error state. */
export function input(hasError = false): string {
  return hasError ? inputErrorClass : inputClass;
}

export const textareaClass = inputClass;
export const selectClass = inputClass;
export const labelClass = "mb-1 block text-sm font-medium text-slate-700";
export const helpTextClass = "mt-1 text-xs text-slate-500";
export const errorTextClass = "mt-1 text-xs text-red-600";

/* -------------------------------------------------------------------------- */
/*  Cards                                                                     */
/* -------------------------------------------------------------------------- */

export const cardClass = "rounded-xl border border-slate-200 bg-white";
export const cardPaddedClass = "rounded-xl border border-slate-200 bg-white p-4";
export const cardInteractiveClass =
  "rounded-xl border border-slate-200 bg-white p-4 transition-shadow hover:shadow-sm";
export const cardHeaderClass =
  "flex items-center justify-between border-b border-slate-200 px-4 py-3";
export const cardBodyClass = "p-4";
export const cardTitleClass = "font-medium text-slate-900";
export const emptyStateClass =
  "rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500";

/* -------------------------------------------------------------------------- */
/*  Badges                                                                    */
/* -------------------------------------------------------------------------- */

export type BadgeVariant =
  | "slate"
  | "blue"
  | "indigo"
  | "purple"
  | "amber"
  | "orange"
  | "green"
  | "red";

const badgeBase = "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium";

const badgeVariants: Record<BadgeVariant, string> = {
  slate: "bg-slate-100 text-slate-700",
  blue: "bg-blue-100 text-blue-700",
  indigo: "bg-indigo-100 text-indigo-700",
  purple: "bg-purple-100 text-purple-700",
  amber: "bg-amber-100 text-amber-800",
  orange: "bg-orange-100 text-orange-800",
  green: "bg-green-100 text-green-700",
  red: "bg-red-100 text-red-700",
};

export function badgeClass(variant: BadgeVariant = "slate"): string {
  return cn(badgeBase, badgeVariants[variant]);
}

/* -------------------------------------------------------------------------- */
/*  Alerts                                                                    */
/* -------------------------------------------------------------------------- */

export type AlertVariant = "error" | "success" | "warning" | "info";

const alertVariants: Record<AlertVariant, string> = {
  error: "bg-red-50 text-red-700",
  success: "bg-green-50 text-green-800",
  warning: "border border-amber-300 bg-amber-50 text-amber-900",
  info: "bg-blue-50 text-blue-800",
};

export function alertClass(variant: AlertVariant = "info"): string {
  return cn("rounded-lg p-3 text-sm", alertVariants[variant]);
}

/* -------------------------------------------------------------------------- */
/*  Modal                                                                     */
/* -------------------------------------------------------------------------- */

export const modalOverlayClass =
  "fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4";
export const modalPanelClass =
  "flex max-h-[95vh] w-full max-w-lg flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl";
export const modalPanelLargeClass =
  "flex max-h-[95vh] w-full max-w-2xl flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl";
export const modalHeaderClass = "flex items-start justify-between border-b border-slate-200 p-4";
export const modalTitleClass = "truncate text-lg font-semibold text-slate-900";
export const modalBodyClass = "space-y-5 overflow-y-auto p-4";
export const modalFooterClass = "flex justify-end gap-2 border-t border-slate-200 p-4";

/* -------------------------------------------------------------------------- */
/*  Page & navigation helpers                                                 */
/* -------------------------------------------------------------------------- */

export const pageTitleClass = "text-2xl font-semibold text-slate-900";
export const sectionTitleClass = "text-sm font-semibold uppercase tracking-wide text-slate-500";

export function tabClass(active: boolean): string {
  return active
    ? "-mb-px border-b-2 border-[var(--brand-color,#2563eb)] px-3 py-2 text-sm font-medium text-slate-900"
    : "-mb-px border-b-2 border-transparent px-3 py-2 text-sm font-medium text-slate-500 hover:text-slate-700";
}

export function navLinkClass(active: boolean): string {
  return active
    ? "flex items-center gap-3 rounded-lg bg-slate-100 px-3 py-2 text-sm font-medium text-slate-900"
    : "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100";
}
