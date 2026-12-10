"use client";

import { useEffect, useState } from "react";
import {
  DEFAULT_PUBLIC_CONFIG,
  fetchPublicConfig,
  type PublicConfig,
} from "@/lib/contentApi";

// Module-level cache so the config is fetched once and shared by every consumer
// (LanguageSwitcher, StudyHub, …) rather than per-component.
let cached: PublicConfig | null = null;
let inflight: Promise<PublicConfig> | null = null;

/** Read the platform's public runtime config (feature flags + enabled languages).
 *  Starts from permissive defaults so nothing is hidden before the real config arrives. */
export function usePublicConfig(): PublicConfig {
  const [cfg, setCfg] = useState<PublicConfig>(cached ?? DEFAULT_PUBLIC_CONFIG);

  useEffect(() => {
    if (cached) {
      setCfg(cached);
      return;
    }
    if (!inflight) {
      inflight = fetchPublicConfig().then((c) => {
        cached = c;
        return c;
      });
    }
    let active = true;
    inflight.then((c) => {
      if (active) setCfg(c);
    });
    return () => {
      active = false;
    };
  }, []);

  return cfg;
}
