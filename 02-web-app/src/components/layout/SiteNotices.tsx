"use client";

import { Wrench } from "lucide-react";
import type { PublicConfig } from "@/lib/contentApi";
import { useI18n } from "@/lib/i18n";
import { contactHref } from "@/lib/supportContact";

/** "Need help?" with the contact an admin set. Nothing when there is none. */
export function SupportContact({
  contact,
  className = "",
}: {
  contact: string;
  className?: string;
}) {
  const { t } = useI18n();
  if (!contact) return null;
  const href = contactHref(contact);
  return (
    <p className={`m-0 break-words text-slate-600 ${className}`}>
      {t("help.contact")}{" "}
      {href ? (
        <a href={href} className="font-semibold text-brand-strong underline underline-offset-2">
          {contact}
        </a>
      ) : (
        <span className="font-semibold text-slate-800">{contact}</span>
      )}
    </p>
  );
}

export function MaintenanceNotice({ config }: { config: PublicConfig }) {
  const { t } = useI18n();
  if (!config.maintenance) return null;
  return (
    <div role="status" className="border-b border-amber-200 bg-amber-50">
      <div className="mx-auto flex max-w-5xl items-start gap-3 px-4 py-3 text-amber-950 md:px-6">
        <Wrench className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
        <div className="min-w-0 space-y-1 text-sm">
          <p className="m-0 font-semibold">{t("maintenance.title")}</p>
          <p className="m-0 break-words">{config.maintenance_message}</p>
          <SupportContact contact={config.support_contact} className="text-xs" />
        </div>
      </div>
    </div>
  );
}

export function SiteFooter({ config }: { config: PublicConfig }) {
  const tagline = config.texts["footer.tagline"];
  if (!tagline && !config.support_contact) return null;
  return (
    <footer className="mt-8 space-y-1 border-t border-slate-200 pt-5 text-center text-sm">
      {tagline && <p className="m-0 break-words text-slate-600">{tagline}</p>}
      <SupportContact contact={config.support_contact} />
    </footer>
  );
}
