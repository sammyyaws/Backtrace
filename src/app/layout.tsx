import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import ServiceWorkerRegister from "@/components/pwa/ServiceWorkerRegister";
import { SITE } from "@/config/site";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: { default: SITE.name, template: `%s | ${SITE.name}` },
  description: SITE.description,
  openGraph: {
    type: "website",
    siteName: SITE.name,
    title: `${SITE.name}: technical analysis built around your trading style`,
    description: SITE.description,
    images: [{ url: "/marketing/interface.webp", width: 1600, height: 1000, alt: "The Backtrace chart workspace" }],
  },
  twitter: { card: "summary_large_image" },
  applicationName: "Backtrace",
  icons: { apple: "/apple-touch-icon.png" },
  // iOS home-screen install: open full screen with a dark status bar.
  appleWebApp: { capable: true, title: "Backtrace", statusBarStyle: "black" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#131722", // browser/status-bar tint; must be a literal. Keep equal to --color-panel (dark) in globals.css
  viewportFit: "cover", // use the full phone screen; Workspace pads for notches via env(safe-area-inset-*)
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
