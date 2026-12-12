"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  Bot,
  CalendarCheck,
  Check,
  ChevronsUpDown,
  Columns3,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  MessageSquare,
  PhoneCall,
  Plus,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import BusinessProvider, { useBusiness } from "@/components/BusinessProvider";
import {
  alertClass,
  btnGhost,
  btnPrimary,
  btnSecondary,
  cn,
  inputClass,
  labelClass,
  modalBodyClass,
  modalFooterClass,
  modalHeaderClass,
  modalOverlayClass,
  modalPanelClass,
  modalTitleClass,
} from "@/lib/ui";

const NAV = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/leads", label: "Leads & Overdue", icon: PhoneCall },
  { href: "/pipeline", label: "Pipeline", icon: Columns3 },
  { href: "/inbox", label: "Inbox", icon: MessageSquare },
  { href: "/ai-knowledge", label: "AI Knowledge", icon: Bot },
  { href: "/bookings", label: "Bookings", icon: CalendarCheck },
  { href: "/team", label: "Team", icon: Users },
] as const;

function initialOf(name: string): string {
  return (name.trim().charAt(0) || "?").toUpperCase();
}

function BusinessAvatar({ name, size = "md" }: { name: string; size?: "sm" | "md" }) {
  const { primaryColor, primaryTextColor } = useBusiness();
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-xl font-extrabold shadow-sm ring-1 ring-black/10",
        size === "sm" ? "h-8 w-8 text-sm" : "h-10 w-10 text-base"
      )}
      style={{ backgroundColor: primaryColor, color: primaryTextColor }}
    >
      {initialOf(name)}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/*  Business switcher                                                         */
/* -------------------------------------------------------------------------- */

function BusinessSwitcher({ onNewBusiness }: { onNewBusiness: () => void }) {
  const { business, businesses, switchBusiness } = useBusiness();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative min-w-0 flex-1">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex w-full items-center gap-3 rounded-xl border border-slate-200/80 bg-gradient-to-r from-slate-50 to-indigo-50/50 px-2.5 py-2 text-left transition hover:border-indigo-200 hover:bg-indigo-50/70"
      >
        <BusinessAvatar name={business.name} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-extrabold tracking-tight text-slate-900">
            {business.name}
          </span>
          <span className="inline-flex items-center gap-1 truncate text-[11px] font-semibold text-indigo-600">
            <Sparkles className="h-3 w-3 shrink-0" />
            {businesses.length > 1 ? "Switch workspace" : "VIP Follow-Up CRM"}
          </span>
        </span>
        <ChevronsUpDown className="h-4 w-4 shrink-0 text-slate-500" />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Businesses"
          className="absolute left-0 right-0 top-full z-50 mt-1.5 overflow-hidden rounded-xl border border-slate-200 bg-white py-1.5 shadow-xl ring-1 ring-slate-900/5"
        >
          <ul className="max-h-60 overflow-y-auto">
            {businesses.map((b) => {
              const selected = b.id === business.id;
              return (
                <li key={b.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => {
                      switchBusiness(b.id);
                      setOpen(false);
                    }}
                    className={cn(
                      "flex w-full items-center gap-2 px-3 py-2 text-left text-sm transition",
                      selected
                        ? "bg-indigo-50/80 font-bold text-indigo-700"
                        : "font-medium text-slate-700 hover:bg-slate-50"
                    )}
                  >
                    <span className="min-w-0 flex-1 truncate">{b.name}</span>
                    {selected && <Check className="h-4 w-4 shrink-0 text-indigo-600" />}
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="mt-1 border-t border-slate-100 pt-1">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onNewBusiness();
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-bold text-indigo-600 hover:bg-indigo-50/60"
            >
              <Plus className="h-4 w-4" /> New business
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  New business modal                                                        */
/* -------------------------------------------------------------------------- */

function NewBusinessModal({ onClose }: { onClose: () => void }) {
  const { createBusiness, actorName } = useBusiness();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, onClose]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError("Business name is required.");
      return;
    }
    setBusy(true);
    setError(null);
    const message = await createBusiness(name, actorName);
    if (message) {
      setError(message);
      setBusy(false);
      return;
    }
    onClose();
  }

  return (
    <div
      className={modalOverlayClass}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <form onSubmit={submit} className={modalPanelClass} role="dialog" aria-modal="true" aria-label="New business">
        <div className={modalHeaderClass}>
          <h2 className={cn(modalTitleClass, "font-bold")}>New business</h2>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close"
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className={modalBodyClass}>
          <div>
            <label htmlFor="new-business-name" className={cn(labelClass, "font-semibold")}>
              Business name
            </label>
            <input
              id="new-business-name"
              autoFocus
              className={inputClass}
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={busy}
            />
          </div>
          {error && <p className={alertClass("error")}>{error}</p>}
        </div>
        <div className={modalFooterClass}>
          <button type="button" className={btnSecondary} onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className={btnPrimary} disabled={busy}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Create business
          </button>
        </div>
      </form>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  App shell (sidebar + mobile top bar)                                      */
/* -------------------------------------------------------------------------- */

function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "";
  const { business, actorName, userEmail, signOut, primaryColor, primaryTextColor } = useBusiness();
  const [menuOpen, setMenuOpen] = useState(false);
  const [newBusinessOpen, setNewBusinessOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  async function handleSignOut() {
    setSigningOut(true);
    await signOut();
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-100 via-indigo-50/40 to-sky-50/50 text-slate-900">
      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200/90 bg-white/95 px-4 py-3 shadow-xs backdrop-blur lg:hidden">
        <div className="flex min-w-0 items-center gap-2.5">
          <BusinessAvatar name={business.name} size="sm" />
          <span className="truncate text-sm font-extrabold tracking-tight text-slate-900">
            {business.name}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label="Open menu"
          className="rounded-xl border border-slate-200 bg-slate-50 p-2 text-slate-700 hover:bg-slate-100"
        >
          <Menu className="h-5 w-5" />
        </button>
      </header>

      {/* Mobile backdrop */}
      {menuOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/50 backdrop-blur-[1px] lg:hidden"
          onClick={() => setMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-slate-200/90 bg-white shadow-sm transition-transform duration-200 lg:translate-x-0",
          menuOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <div className="flex items-center gap-1.5 border-b border-slate-200/80 p-3">
          <BusinessSwitcher
            onNewBusiness={() => {
              setMenuOpen(false);
              setNewBusinessOpen(true);
            }}
          />
          <button
            type="button"
            onClick={() => setMenuOpen(false)}
            aria-label="Close menu"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav aria-label="Main" className="flex-1 space-y-1.5 overflow-y-auto p-3">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                style={
                  active
                    ? { backgroundColor: primaryColor, color: primaryTextColor }
                    : undefined
                }
                className={cn(
                  "flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm transition-all",
                  active
                    ? "font-bold shadow-sm"
                    : "font-semibold text-slate-700 hover:bg-indigo-50/70 hover:text-indigo-700"
                )}
              >
                <Icon className={cn("h-4 w-4 shrink-0", active ? "opacity-100" : "text-slate-500")} />
                <span className="truncate">{label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-slate-200/80 bg-gradient-to-b from-slate-50/70 to-indigo-50/40 p-3">
          <div className="mb-2.5 rounded-xl border border-slate-200/80 bg-white px-3 py-2 shadow-2xs">
            <p className="truncate text-sm font-bold text-slate-900">{actorName}</p>
            <p className="truncate text-xs font-medium text-slate-500">{userEmail}</p>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            className={cn(btnGhost, "w-full justify-start rounded-xl font-bold text-rose-600 hover:bg-rose-50 hover:text-rose-700")}
          >
            {signingOut ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
            Sign out
          </button>
        </div>
      </aside>

      <main className="lg:pl-64">
        <div className="mx-auto max-w-6xl p-4 sm:p-6 lg:p-7">{children}</div>
      </main>

      {newBusinessOpen && <NewBusinessModal onClose={() => setNewBusinessOpen(false)} />}
    </div>
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <BusinessProvider>
      <Shell>{children}</Shell>
    </BusinessProvider>
  );
}
