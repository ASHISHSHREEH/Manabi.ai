"use client";

import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { adminRequest } from "@/components/admin/adminApi";
import type { AdminMfa } from "@/components/admin/types";

interface SecurityViewProps {
  token: string;
}

// Lets the signed-in admin scan their own authenticator QR into a phone app (Google
// Authenticator / Authy / 1Password) so the 6-digit code is always on their phone — no
// more pasting the long otpauth link into a web tool each login. Self-only on the backend.
export function SecurityView({ token }: SecurityViewProps) {
  const [mfa, setMfa] = useState<AdminMfa | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showSecret, setShowSecret] = useState(false);

  useEffect(() => {
    let cancelled = false;
    adminRequest<AdminMfa>("/api/v1/admin/me/mfa", token)
      .then((d) => {
        if (!cancelled) setMfa(d);
      })
      .catch((e) => {
        if (!cancelled)
          setError(e instanceof Error ? e.message : "Could not load MFA details.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  if (loading) {
    return <div className="h-64 w-full max-w-md animate-pulse rounded-2xl border border-slate-200 bg-white" />;
  }
  if (error) {
    return (
      <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
        {error}
      </p>
    );
  }
  if (!mfa) return null;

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
