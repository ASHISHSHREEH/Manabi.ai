// Admin console navigation, grouped per the Platform Control Center spec (§39).
//
// IMPORTANT: items without `soon` are the ones actually implemented and routable today.
// Everything marked `soon: true` renders disabled with a "Soon" pill so the sidebar
// communicates the roadmap WITHOUT creating dead links or pretending a feature works.
// As each increment lands, drop the `soon` flag on its item.

export interface AdminNavItem {
  key: string;
  label: string;
  soon?: boolean;
}

export interface AdminNavGroup {
  group: string;
  items: AdminNavItem[];
}

export const ADMIN_NAV: AdminNavGroup[] = [
  {
    group: "Overview",
    items: [{ key: "overview", label: "Overview" }],
  },
  {
    group: "User Management",
    items: [
      { key: "users", label: "Users & Accounts" },
      { key: "roles", label: "Roles & Permissions", soon: true },
      { key: "support", label: "Student Support", soon: true },
      { key: "student-activity", label: "Student Activity", soon: true },
    ],
  },
  {
    group: "Content",
    items: [
      { key: "page-content", label: "Page Content", soon: true },
      { key: "announcements", label: "Announcements", soon: true },
      { key: "questions", label: "Question Bank", soon: true },
      { key: "csv-imports", label: "CSV Imports", soon: true },
    ],
  },
  {
    group: "Exams",
    items: [
      { key: "levels", label: "JLPT / JFT Levels", soon: true },
      { key: "mock", label: "Mock Examinations", soon: true },
    ],
  },
  {
    group: "Platform Control",
    items: [
      { key: "settings", label: "General Settings" },
      { key: "features", label: "Feature Control", soon: true },
      { key: "language", label: "Language Settings", soon: true },
    ],
  },
  {
    group: "Analytics",
    items: [
      { key: "usage", label: "Usage Analytics" },
      { key: "learning", label: "Learning Analytics", soon: true },
    ],
  },
  {
    group: "System & Security",
    items: [
      { key: "security", label: "My Security (MFA)" },
      { key: "audit-logs", label: "Administrator Audit Logs" },
      { key: "app-logs", label: "Application Logs", soon: true },
      { key: "health", label: "System Health", soon: true },
    ],
  },
];

/** Flat set of keys that are actually implemented (no `soon`). */
export const IMPLEMENTED_KEYS = new Set(
  ADMIN_NAV.flatMap((g) => g.items.filter((i) => !i.soon).map((i) => i.key)),
);
