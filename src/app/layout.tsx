import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import ServiceWorkerRegister from "@/components/pwa/ServiceWorkerRegister";
import "./globals.css";

export const metadata: Metadata = {
  title: "Backtrace",
  description: "Free charting and technical analysis — your market, your analysis, your freedom.",
  applicationName: "Backtrace",
  icons: { apple: "/apple-touch-icon.png" },
  // iOS home-screen install: open full screen with a dark status bar.
  appleWebApp: { capable: true, title: "Backtrace", statusBarStyle: "black" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#131722", // browser/status-bar tint (matches the dark panel colour)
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
