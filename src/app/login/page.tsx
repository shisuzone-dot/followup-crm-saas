"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  MessageCircle,
  Sparkles,
  User,
} from "lucide-react";
import { supabase } from "@/lib/supabase";

const STORAGE_WHATSAPP_KEY = "followup_crm_signup_whatsapp";
const STORAGE_NAME_KEY = "followup_crm_signup_name";

function normalizeWhatsApp(raw: string): string {
  const cleaned = raw.trim().replace(/[^\d+]/g, "");
  return cleaned;
}

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "signup">("signup");
  const [fullName, setFullName] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      if (data.session) {
        router.replace("/overview");
      } else {
        setCheckingSession(false);
      }
    });
    return () => {
      active = false;
    };
  }, [router]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setInfo(null);

    const cleanEmail = email.trim();
    const cleanPassword = password;
    const cleanName = fullName.trim();
    const cleanWhatsapp = normalizeWhatsApp(whatsapp);

    if (!cleanEmail || !cleanEmail.includes("@")) {
      setError("Please enter a valid email address.");
      return;
    }
    if (cleanPassword.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }

    if (mode === "signup") {
      if (!cleanName) {
        setError("Please enter your full name.");
        return;
      }
      const digitsOnly = cleanWhatsapp.replace(/\D/g, "");
      if (digitsOnly.length < 8) {
        setError("WhatsApp number is required so we can onboard you and share updates.");
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mode === "signup") {
        window.localStorage.setItem(STORAGE_WHATSAPP_KEY, cleanWhatsapp);
        window.localStorage.setItem(STORAGE_NAME_KEY, cleanName);

        const { data, error: signUpErr } = await supabase.auth.signUp({
          email: cleanEmail,
          password: cleanPassword,
          options: {
            data: {
              full_name: cleanName,
              whatsapp_number: cleanWhatsapp,
            },
          },
        });

        if (signUpErr) throw signUpErr;

        if (data.session) {
          router.replace("/overview");
          return;
        }

        setInfo(
          "Account created! Check your email if confirmation is enabled, or switch to Sign In once verified. Your WhatsApp number is saved for onboarding."
        );
      } else {
        const { error: signInErr } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password: cleanPassword,
        });
        if (signInErr) throw signInErr;
        router.replace("/overview");
      }
    } catch (err) {
      const msg =
        err && typeof err === "object" && "message" in err
          ? String((err as { message: unknown }).message)
          : "Authentication failed. Please try again.";
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  }

  if (checkingSession) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-900 text-white">
        <Loader2 className="h-8 w-8 animate-spin text-indigo-400" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-900 px-4 py-10 text-slate-900">
      <div className="mx-auto grid max-w-5xl overflow-hidden rounded-3xl border border-white/15 bg-white shadow-2xl lg:grid-cols-12">
        {/* Left VIP Brand & Trial Pitch */}
        <div className="flex flex-col justify-between bg-gradient-to-br from-indigo-600 via-purple-600 to-violet-700 p-8 text-white lg:col-span-6 lg:p-10">
          <div className="space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3.5 py-1 text-xs font-extrabold uppercase tracking-wider backdrop-blur-xs">
              <Sparkles className="h-3.5 w-3.5 text-amber-300" /> 30-Day Free Trial Included
            </div>

            <div>
              <h1 className="text-3xl font-black tracking-tight sm:text-4xl">
                Never lose a lead after day one.
              </h1>
              <p className="mt-3 text-sm font-medium leading-relaxed text-indigo-100 sm:text-base">
                Follow up on time, manage your sales pipeline, reply faster with AI knowledge, and
                book more meetings—built for teams that close deals through consistent follow-ups.
              </p>
            </div>

            <ul className="space-y-3 text-sm font-semibold text-white/95">
              <li className="flex items-center gap-2.5">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" />
                <span>Full 30-day free trial access to start immediately</span>
              </li>
              <li className="flex items-center gap-2.5">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" />
                <span>Direct WhatsApp onboarding &amp; call support (no email waiting)</span>
              </li>
              <li className="flex items-center gap-2.5">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" />
                <span>Smart follow-up reminders, pipeline stages, bookings &amp; AI Q&amp;A</span>
              </li>
            </ul>
          </div>

          <div className="mt-8 rounded-2xl border border-white/15 bg-white/10 p-4 text-xs font-semibold text-indigo-100 backdrop-blur-xs">
            Tip: Enter your active <span className="font-extrabold text-white">WhatsApp number</span>{" "}
            during signup so our team can reach out quickly to help set up your workspace.
          </div>
        </div>

        {/* Right Auth Card */}
        <div className="flex flex-col justify-center p-7 sm:p-10 lg:col-span-6">
          <div className="mb-6 flex rounded-2xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => {
                setMode("signup");
                setError(null);
                setInfo(null);
              }}
              className={`flex-1 rounded-xl py-2.5 text-xs font-extrabold transition ${
                mode === "signup"
                  ? "bg-white text-indigo-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Start 30-Day Free Trial
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError(null);
                setInfo(null);
              }}
              className={`flex-1 rounded-xl py-2.5 text-xs font-extrabold transition ${
                mode === "login"
                  ? "bg-white text-indigo-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Sign In
            </button>
          </div>

          <div className="mb-5">
            <h2 className="text-2xl font-extrabold tracking-tight text-slate-900">
              {mode === "signup" ? "Create your account" : "Welcome back"}
            </h2>
            <p className="mt-1 text-xs font-semibold text-slate-500">
              {mode === "signup"
                ? "Includes a 30-day free trial. WhatsApp number is required for fast onboarding."
                : "Sign in to manage your leads, follow-ups, inbox, and bookings."}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-700"
            >
              {error}
            </div>
          )}

          {info && (
            <div
              role="status"
              className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-800"
            >
              {info}
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {mode === "signup" && (
              <>
                <div>
                  <label
                    htmlFor="auth-name"
                    className="mb-1.5 block text-xs font-extrabold uppercase tracking-wide text-slate-600"
                  >
                    Full Name *
                  </label>
                  <div className="relative">
                    <User className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                    <input
                      id="auth-name"
                      type="text"
                      required
                      placeholder="e.g., Kalam Uddin"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      disabled={submitting}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-10 pr-3.5 text-sm font-semibold text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="auth-whatsapp"
                    className="mb-1.5 block text-xs font-extrabold uppercase tracking-wide text-slate-600"
                  >
                    WhatsApp Number *
                  </label>
                  <div className="relative">
                    <MessageCircle className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-emerald-600" />
                    <input
                      id="auth-whatsapp"
                      type="tel"
                      required
                      placeholder="e.g., +88017XXXXXXXX or 017XXXXXXXX"
                      value={whatsapp}
                      onChange={(e) => setWhatsapp(e.target.value)}
                      disabled={submitting}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-10 pr-3.5 text-sm font-semibold text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white"
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="mb-1.5 block text-xs font-extrabold uppercase tracking-wide text-slate-600"
              >
                Email Address *
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                <input
                  id="auth-email"
                  type="email"
                  required
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={submitting}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-10 pr-3.5 text-sm font-semibold text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="mb-1.5 block text-xs font-extrabold uppercase tracking-wide text-slate-600"
              >
                Password *
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                <input
                  id="auth-password"
                  type={showPassword ? "text" : "password"}
                  required
                  placeholder="At least 6 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={submitting}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-10 pr-11 text-sm font-semibold text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  disabled={submitting}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  className="absolute right-2.5 top-2 rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-800 disabled:opacity-50"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 px-5 py-3 text-sm font-extrabold text-white shadow-md transition hover:brightness-110 disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <>
                  <span>{mode === "signup" ? "Start 30-Day Free Trial" : "Sign In to Workspace"}</span>
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
