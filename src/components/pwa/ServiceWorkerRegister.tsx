"use client";

import { useEffect } from "react";

/** Registers /sw.js in production only, so dev hot-reload isn't served stale files. */
export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {
      // Not fatal: the app simply runs without offline support.
    });
  }, []);
  return null;
}
