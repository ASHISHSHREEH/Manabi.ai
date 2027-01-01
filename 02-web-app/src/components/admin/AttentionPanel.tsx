"use client";

import { AlertTriangle, ArrowRight, CheckCircle2, CircleAlert, Info } from "lucide-react";
import { useAdminData } from "@/components/admin/useAdminData";
import type { AttentionItem } from "@/components/admin/types";

const LOOK = {
  urgent: { icon: CircleAlert, color: "text-rose-600", word: "Urgent" },
  warning: { icon: AlertTriangle, color: "text-amber-600", word: "Warning" },
  info: { icon: Info, color: "text-slate-500", word: "Good to know" },
};

/** What an admin should look at now; each line opens the screen where it can be fixed. */
export function AttentionPanel({
  token,
  refreshKey,
  onNavigate,
}: {
  token: string;
  refreshKey: string;
  onNavigate: (view: string) => void;
}) {
  const { data, error, reload } = useAdminData<AttentionItem[]>(
    "/api/v1/admin/attention",
    token,
    refreshKey,
  );
  if (!data) {
    if (!error) return <div className="admin-card h-24 animate-pulse rounded-2xl" />;
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
        Couldn&apos;t check what needs your attention: {error}{" "}
        <button type="button" onClick={reload} className="cursor-pointer font-semibold underline">
          Try again
        </button>
      </div>
    );
  }
  if (data.length === 0) {
    return (
      <p className="flex items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-emerald-800">
        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" /> Nothing needs your
        attention right now.
      </p>
    );
  }
  return (
    <section className="admin-card overflow-hidden rounded-2xl" aria-labelledby="attention-title">
      <h2 id="attention-title" className="px-4 pb-2 pt-4 text-sm font-bold text-nav sm:px-6 sm:pt-5">
        Needs your attention
      </h2>
      <ul className="divide-y divide-slate-100">
        {data.map((item) => {
          const { icon: Icon, color, word } = LOOK[item.level];
          return (
            <li key={item.title}>
              <button
                type="button"
                onClick={() => onNavigate(item.view)}
                className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 sm:px-6"
              >
                <Icon className={`h-5 w-5 shrink-0 ${color}`} aria-label={word} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-slate-900">{item.title}</span>
                  <span className="block text-xs text-slate-600">{item.detail}</span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
