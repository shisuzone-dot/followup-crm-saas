"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Bot,
  CalendarCheck,
  ChevronsUpDown,
  Columns3,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  MessageSquare,
  PackageCheck,
  PhoneCall,
  Radio,
  ShieldCheck,
  ShoppingBag,
  TrendingUp,
  Users,
  Wallet,
  X,
} from "lucide-react";
import BusinessProvider, { useBusiness } from "@/components/BusinessProvider";
import { supabase } from "@/lib/supabase";
import { btnGhost, cn, navLinkClass } from "@/lib/ui";

// শুধু SaaS ওনারের ইমেইল এখানে রাখুন—কাস্টমারদের মেনুতে SaaS Admin দেখাবে না
const OWNER_EMAILS = ["anaamxyz@gmail.com", "shisuzone@gmail.com"];

const NAV = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/leads", label: "Leads & Overdue", icon: PhoneCall },
  { href: "/pipeline", label: "Pipeline", icon: Columns3 },
  { href: "/orders", label: "Orders & CAPI", icon: PackageCheck },
  { href: "/abandoned-orders", label: "Abandoned Orders", icon: ShoppingBag },
  { href: "/ltv-funnel", label: "LTV Funnel", icon: TrendingUp },
  { href: "/inbox", label: "Inbox", icon: MessageSquare },
  { href: "/channels", label: "All Channels", icon: Radio },
  { href: "/ai-knowledge", label: "AI Knowledge", icon: Bot },
  { href: "/bookings", label: "Bookings", icon: CalendarCheck },
  { href: "/team", label: "Team", icon: Users },
  { href: "/cashflow", label: "Cash Flow", icon: Wallet },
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

function BusinessSwitcher() {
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
            {businesses.length > 1 ? "Switch business" : "Follow-Up & Growth OS"}
          </span>
        </span>
        <ChevronsUpDown className="h-4 w-4 shrink-0 text-slate-400" />
      </button>

      {open && businesses.length > 1 && (
        <div
          role="listbox"
          className="absolute left-0 right-0 top-full z-50 mt-1 rounded-xl border border-slate-200 bg-white p-1 shadow-lg"
        >
          {businesses.map((biz) => (
            <button
              key={biz.id}
              type="button"
              onClick={() => {
                switchBusiness(biz.id);
                setOpen(false);
              }}
              className={cn(
                "flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm",
                biz.id === business.id
                  ? "bg-slate-100 font-semibold text-slate-900"
                  : "text-slate-700 hover:bg-slate-50"
              )}
            >
              <span className="truncate">{biz.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [userEmail, setUserEmail] = useState<string>("");
  const [actorName, setActorName] = useState<string>("Account");

  useEffect(() => {
    let active = true;
    void supabase.auth.getUser().then(({ data }) => {
      if (!active || !data?.user) return;
      setUserEmail(data.user.email || "");
      const metaName =
        typeof data.user.user_metadata?.full_name === "string"
          ? data.user.user_metadata.full_name
          : typeof data.user.user_metadata?.name === "string"
            ? data.user.user_metadata.name
            : "";
      setActorName(metaName || data.user.email?.split("@")[0] || "Account");
    });
    return () => {
      active = false;
    };
  }, []);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await supabase.auth.signOut();
      window.location.href = "/login";
    } finally {
      setSigningOut(false);
    }
  }

  const isOwner = OWNER_EMAILS.includes((userEmail ?? "").trim().toLowerCase());
  const saasAdminActive =
    pathname === "/saas-admin" || pathname.startsWith("/saas-admin/");

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Mobile top bar */}
      <div className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 lg:hidden">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Open menu"
            className="rounded-lg p-1.5 text-slate-700 hover:bg-slate-100"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="text-sm font-semibold text-slate-900">Growth OS</span>
        </div>
      </div>

      {/* Mobile backdrop */}
      {menuOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/40 lg:hidden"
          onClick={() => setMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-slate-200 bg-white transition-transform duration-200 lg:translate-x-0",
          menuOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <div className="flex items-center gap-1 border-b border-slate-200 p-3">
          <BusinessSwitcher />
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
                onClick={() => setMenuOpen(false)}
                aria-current={active ? "page" : undefined}
                className={navLinkClass(active)}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{label}</span>
              </Link>
            );
          })}

          {isOwner && (
            <div className="mt-2 border-t border-slate-100 pt-2">
              <Link
                href="/saas-admin"
                onClick={() => setMenuOpen(false)}
                aria-current={saasAdminActive ? "page" : undefined}
                className={navLinkClass(saasAdminActive)}
              >
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span className="truncate">SaaS Admin</span>
              </Link>
            </div>
          )}
        </nav>

        <div className="border-t border-slate-200 p-3">
          <div className="mb-2 px-2">
            <p className="truncate text-sm font-medium text-slate-900">{actorName}</p>
            {userEmail ? (
              <p className="truncate text-xs text-slate-500">{userEmail}</p>
            ) : null}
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
