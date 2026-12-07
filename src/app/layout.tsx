import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, Space_Grotesk } from "next/font/google";
import "bootstrap/dist/css/bootstrap.min.css";
import BootstrapClient from "./bootstrap-client";
import "./bootstrap-icons-subset.css"; // generated: scripts/subset-icons.py
import "./globals.css";
import DatadogRum from "./components/DatadogRum";
import ThemeInitScript from "./components/ThemeInitScript";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import SessionProvider from "./components/SessionProvider";
import LoginModal from "./components/LoginModal";
import ScrollToTop from "./components/ScrollToTop";
import BackToTopButton from "./components/BackToTopButton";

const plexMono = IBM_Plex_Mono({
  variable: "--font-plex-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

// Headings (page titles, wordmark, card ticker). Self-hosted by next/font; the variable is set on
// <html> so the :root token in globals.css can read it.
const spaceGrotesk = Space_Grotesk({
  variable: "--font-space-grotesk",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "valuesearch.app", template: "%s · valuesearch.app" },
  description: "AI-powered value investing research. Search stocks by name or ticker to get AI assessments, value scores, and sector outlooks.",
};

// Without this, mobile browsers assume a ~980px desktop layout viewport and
// zoom the whole page out to fit the screen — every `@media (max-width: ...)`
// mobile rule below then never actually applies, and everything (e.g. the
// card action buttons) renders as tiny, cramped desktop-sized content instead.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const session = await getServerSession(authOptions);
  return (
    <html lang="en" className={spaceGrotesk.variable} suppressHydrationWarning>
      <body className={plexMono.variable}>
        <DatadogRum />
        <ThemeInitScript />
        <SessionProvider session={session}>
          <ScrollToTop />
          <BootstrapClient />
          {children}
          <LoginModal />
          <BackToTopButton />
        </SessionProvider>
      </body>
    </html>
  );
}
