"use client";

import { useCallback } from "react";
import { adminRequest } from "@/components/admin/adminApi";
import { NotificationBell } from "@/components/layout/NotificationBell";
import type { PublicAnnouncement } from "@/lib/contentApi";
import { I18nProvider } from "@/lib/i18n";

/** The students' bell, showing announcements for admins. */
export function AdminBell({ token }: { token: string }) {
  const load = useCallback(
    () =>
      adminRequest<PublicAnnouncement[]>("/api/v1/admin/notifications", token, {
        skipAuthRedirect: true, // a background check must not sign anyone out
      }).catch(() => null),
    [token],
  );
  return (
    <I18nProvider>
      <NotificationBell load={load} feed="admin" />
    </I18nProvider>
  );
}
