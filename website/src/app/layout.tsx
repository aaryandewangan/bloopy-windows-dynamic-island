import type { Metadata, Viewport } from "next";
import "@fontsource-variable/schibsted-grotesk";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";
import "../styles/site.css";
import { SiteNav } from "../components/SiteNav";
import { SiteFX } from "../components/SiteFX";
import { FinalBand } from "../components/FinalBand";
import { SiteFooter } from "../components/SiteFooter";
import { SITE, SITE_DESCRIPTION } from "../lib/seo";
import { asset } from "../lib/site";

const TITLE = "Bloop · A little life at the top of your screen";

export const metadata: Metadata = {
  title: TITLE,
  description: SITE_DESCRIPTION,
  metadataBase: new URL(SITE),
  alternates: { canonical: "/" },
  // Next stamps metadata icon paths verbatim, so prefix the Pages base path here.
  icons: {
    icon: asset("/assets/bloop-logo-300.png"),
    apple: asset("/assets/bloop-logo-300.png"),
  },
  openGraph: {
    type: "website",
    siteName: "Bloop",
    title: TITLE,
    description: SITE_DESCRIPTION,
    url: SITE,
    images: [{ url: "/assets/bloop-logo.png", width: 1024, height: 1024, alt: "Bloop" }],
  },
  twitter: {
    card: "summary",
    title: TITLE,
    description: SITE_DESCRIPTION,
  },
};

export const viewport: Viewport = {
  themeColor: "#07070a",
  colorScheme: "dark",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <script
          dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js');" }}
        />
        <a className="skip" href="#content">
          Skip to content
        </a>
        <SiteNav />
        <SiteFX />
        <main id="content">
          {children}
          <FinalBand />
        </main>
        <SiteFooter />
      </body>
    </html>
  );
}
