import type { Metadata, Viewport } from "next";
import "@fontsource-variable/schibsted-grotesk";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://aaryandewangan.github.io/bloopy-windows-dynamic-island";
const DESCRIPTION =
  "Bloop is a free, local-first dynamic island for Windows. Music with synced lyrics, focus timer with finish chimes, live PC stats, notifications and a little character that lives at the top of your screen.";

export const metadata: Metadata = {
  title: "Bloop · A little life at the top of your screen",
  description: DESCRIPTION,
  metadataBase: new URL(SITE),
  alternates: { canonical: "/" },
  icons: {
    icon: "/assets/bloop-logo-300.png",
    apple: "/assets/bloop-logo-300.png",
  },
  openGraph: {
    type: "website",
    siteName: "Bloop",
    title: "Bloop · A little life at the top of your screen",
    description: DESCRIPTION,
    url: SITE,
    images: [{ url: "/assets/bloop-logo.png", width: 1024, height: 1024, alt: "Bloop" }],
  },
  twitter: {
    card: "summary",
    title: "Bloop · A little life at the top of your screen",
    description: DESCRIPTION,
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
        {children}
      </body>
    </html>
  );
}
