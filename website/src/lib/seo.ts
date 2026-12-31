import type { Metadata } from "next";

export const SITE =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://aaryandewangan.github.io/bloopy-windows-dynamic-island";

export const SITE_DESCRIPTION =
  "Bloop is a free, local-first dynamic island for Windows. Music with synced lyrics, focus timer with finish chimes, live PC stats, notifications, shelf files, clipboard history, calendar and a little character that lives at the top of your screen.";

/** Per-route metadata: title, canonical path, and matching social cards. */
export function pageMeta(title: string, description: string, path: string): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: "website",
      siteName: "Bloop",
      title,
      description,
      url: path,
      images: [{ url: "/assets/bloop-logo.png", width: 1024, height: 1024, alt: "Bloop" }],
    },
    twitter: {
      card: "summary",
      title,
      description,
    },
  };
}
