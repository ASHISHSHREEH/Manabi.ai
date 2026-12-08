import type { MetadataRoute } from "next";

// PWA manifest so "Add to Home Screen" installs a real standalone app (with icon,
// splash colours, no browser chrome) rather than a bare bookmark. Served at
// /manifest.webmanifest and wired up via `metadata.manifest` in layout.tsx.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Manabi Prep — JFT & JLPT Exam Prep",
    short_name: "Manabi Prep",
    description:
      "Study JFT-Basic and JLPT (N3–N1) with mock exams, a mistake bank, and progress tracking.",
    start_url: "/",
    display: "standalone",
    background_color: "#0e1a38",
    theme_color: "#0e1a38",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "maskable",
      },
    ],
  };
}
