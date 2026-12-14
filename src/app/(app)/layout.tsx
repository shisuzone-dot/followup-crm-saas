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
  ShieldCheck,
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
  navLinkClass,
} from "@/lib/ui";

const OWNER_EMAIL = "anaamxyz@gmail.com";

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
        "inline-flex shrink-0 items-center justify-center rounded-lg font-semibold",
        size === "sm" ? "h-8 w-8 text-sm" : "h-9 w-9 text-base"
      )}
      style={{ backgroundColor: primaryColor, color: primaryTextColor }}
    >
      {initialOf(name)}
    </span>
  );
}

function BusinessSwitcher({ onNewBusiness }: { onNewBusiness: () => void }) {
  const { business, businesses, switchBusiness } = useBusiness();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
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
        className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-slate-100"
      >
        <BusinessAvatar name={business.name} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-slate-900">
            {business.name}
          </span>
          <span className="block truncate text-xs text-slate-500">
            {businesses.length > 1 ? "Switch business" : "Follow-Up CRM"}
          </span>
        </span>
        <ChevronsUpDown className="h-4 w-4 shrink-0 text-slate-400" />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 right-0 z-50 mt-1 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg"
        >
          <div className="max-h-56 overflow-y-auto space-y-0.5">
            {businesses.map((b) => {
              const selected = b.id === business.id;
              return (
                <button
                  key={b.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    switchBusiness(b.id);
                    setOpen(false);
                  }}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm",
                    selected
                      ? "bg-slate-100 font-semibold text-slate-900"
                      : "text-slate-700 hover:bg-slate-50"
                  )}
                >
                  <span className="truncate">{b.name}</span>
                  {selected && <Check className="h-4 w-4 shrink-0 text-blue-600" />}
                </button>
              );
            })}
          </div>
          <div className="mt-1 border-t border-slate-100 pt-1">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onNewBusiness();
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-blue-600 hover:bg-blue-50"
            >
              <Plus className="h-3.5 w-3.5" /> New business
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function NewBusinessModal({ onClose }: { onClose: () => void }) {
  const { createBusiness, actorName } = useBusiness();
  const [businessName, setBusinessName] = useState("");
  const [ownerName, setOwnerName] = useState(actorName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!businessName.trim()) {
      setError("Please enter a business name.");
      return;
    }
    setBusy(true);
    setError(null);
    const err = await createBusiness(businessName, ownerName);
    setBusy(false);
    if (err) {
      setError(err);
    } else {
      onClose();
    }
  }

  return (
    <div className={modalOverlayClass} role="dialog" aria-modal="true">
      <div className={modalPanelClass}>
        <div className={modalHeaderClass}>
          <h2 className={modalTitleClass}>Create New Business</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <form onSubmit={(e) => void handleSubmit(e)}>
          <div className={cn(modalBodyClass, "space-y-4")}>
            {error && <div className={alertClass("error")}>{error}</div>}
            <div>
              <label className={labelClass}>Business Name</label>
              <input
                type="text"
                className={inputClass}
                placeholder="e.g., Unifirm Technologies"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
              />
            </div>
            <div>
              <label className={labelClass}>Your Name</label>
              <input
                type="text"
                className={inputClass}
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
              />
            </div>
          </div>
          <div className={modalFooterClass}>
            <button type="button" onClick={onClose} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={btnPrimary}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Create"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { actorName, userEmail, signOut } = useBusiness();
  const [menuOpen, setMenuOpen] = useState(false);
  const [newBusinessOpen, setNewBusinessOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  async function handleSignOut() {
    setSigningOut(true);
    await signOut();
  }

  const isOwner = userEmail?.trim().toLowerCase() === OWNER_EMAIL;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <div className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-2.5 lg:hidden">
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label="Open menu"
          className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"
        >
          <Menu className="h-5 w-5" />
        </button>
        <span className="text-sm font-bold text-slate-900">FollowUp CRM</span>
        <span className="w-9" />
      </div>

      {menuOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/40 lg:hidden"
          onClick={() => setMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-slate-200 bg-white transition-transform duration-200 lg:translate-x-0",
          menuOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <div className="flex items-center gap-1 border-b border-slate-200 p-3">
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

        <nav aria-label="Main" className="flex-1 space-y-1 overflow-y-auto p-3">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={navLinkClass(active)}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{label}</span>
              </Link>
            );
          })}

          <Link
            href="/channels"
            aria-current={pathname === "/channels" ? "page" : undefined}
            className={navLinkClass(pathname === "/channels")}
          >
            <MessageSquare className="h-4 w-4 shrink-0" />
            <span className="truncate">Channels</span>
          </Link>

          {isOwner && (
            <Link
              href="/saas-admin"
              aria-current={pathname === "/saas-admin" ? "page" : undefined}
              className={navLinkClass(pathname === "/saas-admin")}
            >
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span className="truncate">SaaS Admin</span>
            </Link>
          )}
        </nav>

        <div className="border-t border-slate-200 p-3">
          <div className="mb-2 px-2">
            <p className="truncate text-sm font-medium text-slate-900">{actorName}</p>
            <p className="truncate text-xs text-slate-500">{userEmail}</p>
          </div>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            disabled={signingOut}
            className={cn(btnGhost, "w-full justify-start")}
          >
            {signingOut ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <LogOut className="h-4 w-4" />
            )}
            Sign out
          </button>
        </div>
      </aside>

      <main className="lg:pl-64">
        <div className="mx-auto max-w-5xl p-4 sm:p-6">{children}</div>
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
