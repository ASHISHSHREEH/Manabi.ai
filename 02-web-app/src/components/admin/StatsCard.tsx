"use client";

import { motion } from "framer-motion";
import { ArrowUpRight, type LucideIcon } from "lucide-react";

export interface StatsCardProps {
  title: string;
  value: string | number;
  badge?: string;
  icon: LucideIcon;
  gradient: string;
}

/** Glassmorphic KPI card with hover lift, gradient icon badge, and real status indicator. */
export function StatsCard({ title, value, badge, icon: Icon, gradient }: StatsCardProps) {
  return (
    <motion.div
      whileHover={{ y: -5 }}
      transition={{ type: "spring", stiffness: 360, damping: 24 }}
      className="glass-card p-6 rounded-2xl"
    >
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm text-white/60">{title}</p>
          <h2 className="mt-1 text-2xl font-bold text-white tabular-nums">{value}</h2>
          {badge && (
            <p className="mt-2 flex items-center gap-1 text-sm text-emerald-400">
              <ArrowUpRight size={16} aria-hidden="true" />
              <span className="truncate">{badge}</span>
            </p>
          )}
        </div>
        <span
          className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${gradient} text-white shadow-lg`}
        >
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
      </div>
    </motion.div>
  );
}
