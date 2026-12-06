"use client";

import dynamic from "next/dynamic";
import type { ComponentProps } from "react";
import type { StudyCalendar as StudyCalendarComponent } from "@/components/calendar/StudyCalendar";

// The calendar pulls in @astryxdesign/core (~100KB+ of JS). It sits below the fold on the
// hub and only appears on the Stats tab, so there's no reason for it to weigh down the
// initial "/" bundle. Load it as a separate client chunk after first paint. ssr:false
// because it's a purely interactive widget with no SEO/first-paint value.
const LazyStudyCalendar = dynamic(
  () => import("@/components/calendar/StudyCalendar").then((m) => m.StudyCalendar),
  {
    ssr: false,
    loading: () => (
      <div
        aria-hidden="true"
        className="h-[380px] w-full animate-pulse rounded-2xl border border-slate-200 bg-white"
      />
    ),
  },
);

// Re-exported under the same name so call sites only need to change their import path.
export function StudyCalendar(
  props: ComponentProps<typeof StudyCalendarComponent>,
) {
  return <LazyStudyCalendar {...props} />;
}
