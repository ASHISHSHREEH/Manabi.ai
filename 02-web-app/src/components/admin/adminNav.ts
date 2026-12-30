import {
  BarChart3,
  BookOpenCheck,
  ClipboardList,
  FileText,
  GraduationCap,
  HeartPulse,
  History,
  Languages,
  Layers,
  LayoutDashboard,
  LifeBuoy,
  Megaphone,
  Settings,
  ShieldCheck,
  TerminalSquare,
  ToggleRight,
  TrendingUp,
  UserCog,
  Users,
  type LucideIcon,
} from "lucide-react";

// Admin console navigation: the screens used most days come first.
//
// IMPORTANT: items without `soon` are the ones actually implemented and routable today.
// Everything marked `soon: true` renders disabled with a "Soon" pill so the sidebar
// communicates the roadmap WITHOUT creating dead links or pretending a feature works.
// As each increment lands, drop the `soon` flag on its item.

export interface AdminNavItem {
  key: string;
  label: string;
  icon: LucideIcon;
  soon?: boolean;
}

export interface AdminNavGroup {
  group: string;
  items: AdminNavItem[];
}

export const ADMIN_NAV: AdminNavGroup[] = [
  {
    group: "Every day",
    items: [
      { key: "overview", label: "Overview", icon: LayoutDashboard },
      { key: "student-activity", label: "Students", icon: GraduationCap },
      { key: "support", label: "Student Support", icon: LifeBuoy },
      { key: "announcements", label: "Announcements", icon: Megaphone },
      { key: "users", label: "Users & Accounts", icon: Users },
    ],
  },
  {
    group: "Questions & exams",
    items: [
      { key: "questions", label: "Question Bank", icon: BookOpenCheck },
      { key: "mock", label: "Mock Examinations", icon: ClipboardList },
      { key: "levels", label: "JLPT / JFT Levels", icon: Layers },
    ],
  },
  {
    group: "Reports",
    items: [
      { key: "learning", label: "Learning Analytics", icon: TrendingUp },
      { key: "usage", label: "Usage Analytics", icon: BarChart3 },
    ],
  },
  {
    group: "Settings",
    items: [
      { key: "settings", label: "General Settings", icon: Settings },
      { key: "features", label: "Feature Control", icon: ToggleRight },
      { key: "language", label: "Language Settings", icon: Languages },
      { key: "page-content", label: "Page Content", icon: FileText },
    ],
  },
  {
    group: "Security & system",
    items: [
      { key: "roles", label: "Roles & Permissions", icon: UserCog },
      { key: "security", label: "My Security (MFA)", icon: ShieldCheck },
      { key: "audit-logs", label: "Administrator Audit Logs", icon: History },
      { key: "app-logs", label: "Application Logs", icon: TerminalSquare },
      { key: "health", label: "System Health", icon: HeartPulse },
    ],
  },
];

/** Flat set of keys that are actually implemented (no `soon`). */
export const IMPLEMENTED_KEYS = new Set(
  ADMIN_NAV.flatMap((g) => g.items.filter((i) => !i.soon).map((i) => i.key)),
);
