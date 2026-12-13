import type { MetadataRoute } from "next";

/** Web app manifest: lets Backtrace be installed and opened like an app (PWA). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Backtrace",
    short_name: "Backtrace",
    description: "Free charting and technical analysis — your market, your analysis, your freedom.",
    id: "/chart",
    start_url: "/chart", // open straight into the chart, not the landing page
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#0b0e14", // matches the dark --color-canvas token in globals.css
    theme_color: "#131722", // matches the dark --color-panel token
    categories: ["finance", "productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [{ name: "Open chart", url: "/chart" }],
  };
}
