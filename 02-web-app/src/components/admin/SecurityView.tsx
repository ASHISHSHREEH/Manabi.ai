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
        <div className="glass-card rounded-2xl p-6">
          <h2 className="text-sm font-bold text-white">Your authenticator (MFA)</h2>
          <p className="mt-1 text-xs text-white/60">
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
            className="mt-4 w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-center text-lg tracking-widest text-white placeholder-white/30 outline-none focus:border-indigo-400"
          />
          {error && (
            <p className="mt-2 rounded-xl border border-rose-500/30 bg-rose-500/15 px-3 py-2 text-sm font-medium text-rose-200">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={verifying || code.length < 6}
            className="mt-4 w-full cursor-pointer rounded-xl bg-gradient-to-r from-indigo-500 to-violet-500 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {verifying ? "Verifying…" : "Reveal my setup"}
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className="max-w-md space-y-5">
      <div className="glass-card rounded-2xl p-6">
        <h2 className="text-sm font-bold text-white">Your authenticator (MFA)</h2>
        <p className="mt-1 text-xs text-white/60">
          Scan this once with a phone authenticator app, then your 6-digit login code is
          always in the app — no more copying the long link.
        </p>

        <div className="mt-4 flex justify-center rounded-xl bg-white p-4">
          <QRCodeSVG value={mfa.otpauth_uri} size={200} includeMargin />
        </div>

        <ol className="mt-4 list-decimal space-y-1 pl-5 text-sm text-white/75">
          <li>Install <strong className="text-white">Google Authenticator</strong>, <strong className="text-white">Authy</strong>, or <strong className="text-white">1Password</strong> on your phone.</li>
          <li>Tap <strong className="text-white">Add / +</strong> → <strong className="text-white">Scan a QR code</strong>.</li>
          <li>Point it at the QR above. It saves as <strong className="text-white">Manabi Prep</strong>.</li>
          <li>At login, read the current 6-digit code straight from the app.</li>
        </ol>

        <div className="mt-4">
          <button
            type="button"
            onClick={() => setShowSecret((v) => !v)}
            className="cursor-pointer text-xs font-semibold text-indigo-300 hover:underline"
          >
            {showSecret ? "Hide" : "Can't scan? Enter a key manually"}
          </button>
          {showSecret && (
            <div className="mt-2">
              <p className="text-xs font-semibold text-white/50">Manual setup key</p>
              <code className="mt-1 block break-all rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-emerald-300">
                {mfa.mfa_secret}
              </code>
            </div>
          )}
        </div>
      </div>

      <p className="text-xs text-white/40">
        This is your personal MFA — only you can see it. Keep it private; anyone with this
        code generator can pass your login&apos;s second factor.
      </p>
    </div>
  );
}
