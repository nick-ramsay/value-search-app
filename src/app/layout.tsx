import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono } from "next/font/google";
import "bootstrap/dist/css/bootstrap.min.css";
import BootstrapClient from "./bootstrap-client";
import "./bootstrap-icons-subset.css"; // generated: scripts/subset-icons.py
import "./globals.css";
import { DatadogAppRouter } from "@datadog/browser-rum-nextjs";
import ThemeInitScript from "./components/ThemeInitScript";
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

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={plexMono.variable}>
        <DatadogAppRouter />
        <ThemeInitScript />
        <SessionProvider>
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
