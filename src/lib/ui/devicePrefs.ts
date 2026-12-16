"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * Small layout preferences that belong to this device rather than the account (sidebar width, a
 * collapsed section): kept in localStorage, read without a hydration mismatch (the server render
 * uses the default), and shared by every component that uses the same key.
 */

const PREFIX = "saysticks:ui:";
const listeners = new Map<string, Set<() => void>>();

function read(key: string): string | null {
  try {
    return localStorage.getItem(PREFIX + key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(PREFIX + key, value);
  } catch {
    // blocked storage: the value still applies for this page load through the listeners below
  }
  memory.set(key, value);
  listeners.get(key)?.forEach((l) => l());
}

const memory = new Map<string, string>();

function usePref(key: string, fallback: string): [string, (value: string) => void] {
  const subscribe = useCallback(
    (listener: () => void) => {
      let set = listeners.get(key);
      if (!set) listeners.set(key, (set = new Set()));
      set.add(listener);
      return () => set.delete(listener);
    },
    [key],
  );
  const value = useSyncExternalStore(
    subscribe,
    () => memory.get(key) ?? read(key) ?? fallback,
    () => fallback,
  );
  return [value, useCallback((v: string) => write(key, v), [key])];
}

export function useDeviceNumber(key: string, fallback: number): [number, (value: number) => void] {
  const [raw, set] = usePref(key, String(fallback));
  const n = Number(raw);
  return [Number.isFinite(n) ? n : fallback, useCallback((v: number) => set(String(Math.round(v))), [set])];
}

export function useDeviceFlag(key: string, fallback: boolean): [boolean, (value: boolean) => void] {
  const [raw, set] = usePref(key, fallback ? "1" : "0");
  return [raw === "1", useCallback((v: boolean) => set(v ? "1" : "0"), [set])];
}
