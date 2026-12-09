"use client";

import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { adminRequest } from "@/components/admin/adminApi";
import type { AdminMfa } from "@/components/admin/types";

interface SecurityViewProps {
  token: string;
}

// Step-up TOTP reveal: the admin must enter a live 6-digit authenticator code to view their QR/key.
export function SecurityView({ token }: SecurityViewProps) {
  const [mfa, setMfa] = useState<AdminMfa | null>(null);
  const [code, setCode] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState("");
  const [showSecret, setShowSecret] = useState(false);

  async function reveal(e: React.FormEvent) {
    e.preventDefault();
    setVerifying(true);
    setError("");
    try {
      const d = await adminRequest<AdminMfa>("/api/v1/admin/me/mfa", token, {
        method: "POST",
        body: JSON.stringify({ mfa_code: code.trim() }),
        skipAuthRedirect: true,
      });
      setMfa(d);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load MFA details.");
    } finally {
      setVerifying(false);
    }
  }

  if (!mfa) {
    return (
      <form onSubmit={reveal} className="max-w-md space-y-4">
        <div className="admin-card rounded-2xl p-6">
          <h2 className="text-sm font-bold text-nav">Your authenticator (MFA)</h2>
          <p className="mt-1 text-xs text-slate-500">
            For your security, re-enter your current 6-digit authenticator code to view your
            setup QR and manual key.
          </p>
          <input
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            placeholder="123456"
            className="mt-4 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-center text-lg tracking-widest text-slate-900 placeholder-slate-300 outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
          />
          {error && (
            <p className="mt-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={verifying || code.length < 6}
            className="mt-4 w-full cursor-pointer rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-50"
          >
            {verifying ? "Verifying…" : "Reveal my setup"}
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className="max-w-md space-y-5">
      <div className="admin-card rounded-2xl p-6">
        <h2 className="text-sm font-bold text-nav">Your authenticator (MFA)</h2>
        <p className="mt-1 text-xs text-slate-500">
          Scan this once with a phone authenticator app, then your 6-digit login code is
          always in the app — no more copying the long link.
        </p>

        <div className="mt-4 flex justify-center rounded-xl border border-slate-200 bg-white p-4">
          <QRCodeSVG value={mfa.otpauth_uri} size={200} includeMargin />
        </div>

        <ol className="mt-4 list-decimal space-y-1 pl-5 text-sm text-slate-600">
          <li>Install <strong className="text-slate-900">Google Authenticator</strong>, <strong className="text-slate-900">Authy</strong>, or <strong className="text-slate-900">1Password</strong> on your phone.</li>
          <li>Tap <strong className="text-slate-900">Add / +</strong> → <strong className="text-slate-900">Scan a QR code</strong>.</li>
          <li>Point it at the QR above. It saves as <strong className="text-slate-900">Manabi Prep</strong>.</li>
          <li>At login, read the current 6-digit code straight from the app.</li>
        </ol>

        <div className="mt-4">
          <button
            type="button"
            onClick={() => setShowSecret((v) => !v)}
            className="cursor-pointer text-xs font-semibold text-brand hover:underline"
          >
            {showSecret ? "Hide" : "Can't scan? Enter a key manually"}
          </button>
          {showSecret && (
            <div className="mt-2">
              <p className="text-xs font-semibold text-slate-500">Manual setup key</p>
              <code className="mt-1 block break-all rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800">
                {mfa.mfa_secret}
              </code>
            </div>
          )}
        </div>
      </div>

      <p className="text-xs text-slate-400">
        This is your personal MFA — only you can see it. Keep it private; anyone with this
        code generator can pass your login&apos;s second factor.
      </p>
    </div>
  );
}
