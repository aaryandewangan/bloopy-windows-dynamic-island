import type { Metadata, Viewport } from "next";
import "@fontsource-variable/schibsted-grotesk";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";

export const metadata: Metadata = {
  title: "Bloop — your day, with Bloop on top",
  description:
    "Bloop is a free, local-first companion for the top of your Windows 11 screen. Music, focus, live stats, notifications and a little character that reacts — no account, no ads, no telemetry.",
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  openGraph: {
    title: "Bloop — your day, with Bloop on top",
    description:
      "A free, local-first companion for the top of your Windows 11 screen. Six small rituals, one little Bloop.",
  },
};

export const viewport: Viewport = {
  themeColor: "#f2ecdf",
  colorScheme: "light",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        {/*
          THESIS: A risograph daybook for Bloop — the companion is the whole cast, and the page reads like a printed Sunday supplement, not a software landing page.
          OWN-WORLD: Warm cream newsprint, near-black ink, one vermilion accent, cornflower/pink/olive/lilac poster inks, tight extra-bold grotesk, tiny tracked mono labels, halftone grain and offset print shadows.
          STORY: The visitor reads the masthead, meets Bloop at the top of the screen, scrolls a sideways day of six small rituals, scans the eight-page ledger, reads exactly what stays local, and downloads the portable ZIP.
          FIRST VIEWPORT: Masthead row with "Bloop, mostly." and a live clock; the Bloop dynamic-island notch hangs top-centre. Huge two-line headline "Your day, with Bloop on top."; right column has the premise, download link and "Scroll to move time"; the first poster panels and the time rail sit in the same viewport.
          FORM: Editorial riso daybook after the user's reference (Morning, Mostly print series); code-led because image generation is unavailable. Seed key 44f792ef was reassigned by the user's new reference.
          FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and reviews from real captures.
        */}
        {children}
      </body>
    </html>
  );
}
