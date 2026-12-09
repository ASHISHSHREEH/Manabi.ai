"use client";

import { motion } from "framer-motion";
import { ArrowUpRight, type LucideIcon } from "lucide-react";

export interface StatsCardProps {
  title: string;
  value: string | number;
  badge?: string;
  icon: LucideIcon;
  /**
   * Most badges on this dashboard are descriptive labels ("MFA protected",
   * "Live sessions"), not growth signals — so the default renders a neutral
   * slate tag. Pass `trend` only when the badge genuinely reflects a positive
   * trend, which adds the emerald ↗ treatment.
   */
  trend?: boolean;
}

/** Minimalist light KPI card (60% off-white/white, 30% navy text/chrome, 10% indigo accent). */
export function StatsCard({ title, value, badge, icon: Icon, trend = false }: StatsCardProps) {
  return (
    <motion.div
      whileHover={{ y: -3 }}
      transition={{ type: "spring", stiffness: 360, damping: 26 }}
      className="admin-card rounded-2xl p-6"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            {title}
          </p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {value}
          </h2>
          {badge &&
            (trend ? (
              <p className="mt-2.5 flex items-center gap-1 text-xs font-medium text-emerald-700">
                <ArrowUpRight size={14} aria-hidden="true" />
                <span className="truncate">{badge}</span>
              </p>
            ) : (
              <span className="mt-2.5 inline-flex max-w-full items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                <span className="truncate">{badge}</span>
              </span>
            ))}
        </div>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-nav">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
      </div>
    </motion.div>
  );
}
