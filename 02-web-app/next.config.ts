import os from "node:os";
import type { NextConfig } from "next";

function getLocalIpv4Addresses(): string[] {
  const ips: string[] = [];
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const net of list ?? []) {
      if (net.family === "IPv4" && !net.internal) {
        ips.push(net.address);
      }
    }
  }
  return ips;
}

// Sandbox preview only: the Base44 preview proxy forwards requests with the
// public host as Origin, which Next.js dev blocks unless it is allowlisted.
// Gated on BASE44_PREVIEW_MODE === "1"; unset keeps the original behaviour.
const previewHostOrigins =
  process.env.BASE44_PREVIEW_MODE === "1" && process.env.BASE44_PUBLIC_HOST_SUFFIX
    ? [`3000-${process.env.BASE44_PUBLIC_HOST_SUFFIX}`]
    : [];

const backendOrigin =
  (process.env.BACKEND_INTERNAL_URL || "http://127.0.0.1:8000").replace(/\/$/, "");

const nextConfig: NextConfig = {
  allowedDevOrigins: [
    "*.trycloudflare.com",
    "127.0.0.1",
    ...getLocalIpv4Addresses(),
    ...previewHostOrigins,
  ],
  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination: `${backendOrigin}/api/v1/:path*`,
      },
    ];
  },
  // Baseline security headers on every response. Auth tokens live in localStorage, so
  // clickjacking/sniffing defenses matter as fallback protection. frame-ancestors 'none'
  // + X-Frame-Options DENY block the app from being embedded in a hostile iframe.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        ],
      },
    ];
  },
};

export default nextConfig;
