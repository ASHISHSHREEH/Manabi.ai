"use client";

import { useState, type FormEvent } from "react";
import { BookOpenCheck, ShieldCheck, UserCheck, X } from "lucide-react";
import { SupportContact } from "@/components/layout/SiteNotices";
import { ServerWakeNotice } from "@/components/ui/ServerWakeNotice";
import { usePublicConfig } from "@/lib/usePublicConfig";

export type AuthModalTab = "login" | "signup";

interface AuthModalProps {
  open: boolean;
  initialTab: AuthModalTab;
  notice?: string;
  onClose: () => void;
  onContinueAsGuest: () => void;
  onLogin: (email: string, password: string) => Promise<void>;
  onRegister: (email: string, password: string, displayName: string) => Promise<void>;
}

export function AuthModal({
  open,
  initialTab,
  notice,
  onClose,
  onContinueAsGuest,
  onLogin,
  onRegister,
}: AuthModalProps) {
  const [tab, setTab] = useState<AuthModalTab>(initialTab);
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const config = usePublicConfig();
  const signupClosed = tab === "signup" && !config.signup_open;

  if (!open) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg("");

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setErrorMsg("Please enter a valid email address.");
      return;
    }
    if (tab === "signup" && !displayName.trim()) {
      setErrorMsg("Please enter your display name.");
      return;
    }
    if (tab === "signup" && password.length < 8) {
      setErrorMsg("Password must be at least 8 characters.");
      return;
    }

    setSubmitting(true);
    try {
      if (tab === "login") {
        await onLogin(trimmedEmail, password);
      } else {
        await onRegister(trimmedEmail, password, displayName.trim());
      }
      setPassword("");
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Authentication failed. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/60 p-4 backdrop-blur-[2px]"
    >
      <div className="my-auto w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xl">
        {/* Navy header bar */}
        <div className="flex items-center justify-between bg-nav px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand-bright">
              <BookOpenCheck className="h-4 w-4 text-white" aria-hidden="true" />
            </span>
            <div>
              <h2 id="auth-modal-title" className="m-0 text-sm font-semibold text-white">
                {config.site_name} Student Account
              </h2>
              <p className="m-0 text-[11px] text-slate-300">
                Save progress, mock exams &amp; mistakes to your account
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close authentication modal"
            className="cursor-pointer rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5">
          {/* Login / Sign Up Switcher */}
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => {
                setTab("login");
                setErrorMsg("");
              }}
              className={`cursor-pointer rounded-lg py-2 text-xs font-semibold transition-colors ${
                tab === "login"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Log In
            </button>
            <button
              type="button"
              onClick={() => {
                setTab("signup");
                setErrorMsg("");
              }}
              className={`cursor-pointer rounded-lg py-2 text-xs font-semibold transition-colors ${
                tab === "signup"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Sign Up
            </button>
          </div>

          {notice && !errorMsg && (
            <p
              role="status"
              className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-950"
            >
              {notice}
            </p>
          )}

          {signupClosed && (
            <p
              role="status"
              className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs font-medium text-amber-950"
            >
              New accounts are closed right now. If you already have one, use Log In.
            </p>
          )}

          {!signupClosed && (
          <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3.5">
            {tab === "signup" && (
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Full Name / Display Name
                </label>
                <input
                  type="text"
                  autoComplete="name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Ashish"
                  maxLength={80}
                  required
                  className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-brand focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Email Address
              </label>
              <input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="student@example.com"
                required
                className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-brand focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Password {tab === "signup" && <span className="font-normal text-slate-500">(min 8 characters)</span>}
              </label>
              <input
                type="password"
                autoComplete={tab === "login" ? "current-password" : "new-password"}
                maxLength={128}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
                className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-brand focus:outline-none"
              />
            </div>

            <ServerWakeNotice />

            {errorMsg && (
              <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                {errorMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-brand text-sm font-semibold text-white transition-colors hover:bg-brand-strong disabled:opacity-50"
            >
              <UserCheck className="h-4 w-4" aria-hidden="true" />
              {submitting
                ? "Please wait..."
                : tab === "login"
                  ? "Log In to Student Account"
                  : "Create Free Student Account"}
            </button>
          </form>
          )}

          <SupportContact contact={config.support_contact} className="mt-4 text-xs" />

          {config.guest_access && (
          <div className="mt-4 border-t border-slate-200 pt-3.5">
            <button
              type="button"
              onClick={() => {
                onContinueAsGuest();
                onClose();
              }}
              className="flex h-10 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
              Continue as Guest (temporary · not saved)
            </button>
          </div>
          )}
        </div>
      </div>
    </div>
  );
}
