"use client";

import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { adminRequest } from "@/components/admin/adminApi";
import type { AdminMfa } from "@/components/admin/types";

interface SecurityViewProps {
  token: string;
}

// Lets the signed-in admin scan their own authenticator QR into a phone app (Google
// Authenticator / Authy / 1Password) so the 6-digit code is always on their phone — no
// more pasting the long otpauth link into a web tool each login. Self-only on the backend,
// and STEP-UP protected: the secret is only revealed after the admin re-enters a current
// authenticator code, so a stolen bearer token alone can't exfiltrate the TOTP seed.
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

  // Gate: until the admin proves live possession of their authenticator, show nothing but
  // the re-auth prompt.
  if (!mfa) {
    return (
      <form onSubmit={reveal} className="max-w-md space-y-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-bold text-[#26364B]">Your authenticator (MFA)</h2>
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
            className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-center text-lg tracking-widest text-slate-800 outline-none focus:border-[#54709a]"
          />
          {error && (
            <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={verifying || code.length < 6}
            className="mt-3 w-full rounded-lg bg-[#26364B] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {verifying ? "Verifying…" : "Reveal my setup"}
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className="max-w-md space-y-5">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-sm font-bold text-[#26364B]">Your authenticator (MFA)</h2>
        <p className="mt-1 text-xs text-slate-500">
          Scan this once with a phone authenticator app, then your 6-digit login code is
          always in the app — no more copying the long link.
        </p>

        <div className="mt-4 flex justify-center rounded-xl border border-slate-200 bg-white p-4">
          <QRCodeSVG value={mfa.otpauth_uri} size={200} includeMargin />
        </div>

        <ol className="mt-4 list-decimal space-y-1 pl-5 text-sm text-slate-600">
          <li>Install <strong>Google Authenticator</strong>, <strong>Authy</strong>, or <strong>1Password</strong> on your phone.</li>
          <li>Tap <strong>Add / +</strong> → <strong>Scan a QR code</strong>.</li>
          <li>Point it at the QR above. It saves as <strong>Manabi Prep</strong>.</li>
          <li>At login, read the current 6-digit code straight from the app.</li>
        </ol>

        <div className="mt-4">
          <button
            type="button"
            onClick={() => setShowSecret((v) => !v)}
            className="text-xs font-semibold text-[#54709a] hover:underline"
          >
            {showSecret ? "Hide" : "Can't scan? Enter a key manually"}
          </button>
          {showSecret && (
            <div className="mt-2">
              <p className="text-xs font-semibold text-slate-500">Manual setup key</p>
              <code className="mt-1 block break-all rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-800">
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
