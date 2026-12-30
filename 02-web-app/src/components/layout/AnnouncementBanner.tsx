"use client";

import type { CSSProperties, ReactNode } from "react";
import { Megaphone } from "lucide-react";
import { Banner } from "@astryxdesign/core/Banner";
import { Theme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import { customTone, inkOn } from "@/lib/announcementTone";
import type { PublicAnnouncement } from "@/lib/contentApi";

interface AnnouncementBannerProps {
  tone: Pick<PublicAnnouncement, "level" | "tone_name" | "tone_color">;
  title: ReactNode;
  description: ReactNode;
  children?: ReactNode;
}

/** An announcement in its tone. The admin form previews with this same component. */
export function AnnouncementBanner({ tone, title, description, children }: AnnouncementBannerProps) {
  const custom = customTone(tone);
  return (
    <Theme theme={neutralTheme} mode="light">
      <Banner
        status={tone.level}
        title={title}
        description={description}
        collapsible={false}
        icon={custom ? <Megaphone className="h-5 w-5" /> : undefined}
        className={custom ? "tone-custom" : undefined}
        style={
          custom
            ? ({ "--tone-bg": custom.color, "--tone-ink": inkOn(custom.color) } as CSSProperties)
            : undefined
        }
      >
        {children}
      </Banner>
    </Theme>
  );
}
