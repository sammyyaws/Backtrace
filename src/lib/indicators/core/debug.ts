/**
 * Indicator Engine — debugging support.
 *
 * Logging is OFF by default and costs nothing when off. Turn it on in the browser console:
 *
 *   localStorage.setItem("backtrace:debug", "indicators")   // everything in the indicator engine
 *   localStorage.setItem("backtrace:debug", "indicators:calc,indicators:render")  // some areas
 *   localStorage.removeItem("backtrace:debug")               // off again
 *
 * or open the app with `?debug=indicators` in the URL (lasts for that page load).
 *
 * Namespaces used by the engine:
 *   indicators:calc     calculations: full / incremental / checkpoint restore, timings
 *   indicators:render   series created, moved, removed; pane layout
 *   indicators:data     incoming candles, detected changes, compare-symbol loading
 *   indicators:config   invalid params or styles that were repaired
 *
 * Errors are ALWAYS logged (console.error) whether debugging is on or not, with the indicator id
 * and type so a problem can be traced to one instance.
 *
 * The live engine is also inspectable from the console through `window.__backtrace.indicators`
 * (see components/chart/indicators/inspector.ts).
 */

const STORAGE_KEY = "backtrace:debug";

let patterns: string[] | null = null;

/** Read the enabled namespaces once (and again after `refreshDebugFlags`). */
function load(): string[] {
  if (patterns) return patterns;
  patterns = [];
  try {
    if (typeof window !== "undefined") {
      const fromUrl = new URLSearchParams(window.location.search).get("debug");
      const fromStorage = window.localStorage?.getItem(STORAGE_KEY);
      patterns = [fromUrl, fromStorage]
        .filter((s): s is string => !!s)
        .flatMap((s) => s.split(","))
        .map((s) => s.trim())
        .filter(Boolean);
    }
  } catch {
    // localStorage can throw (privacy modes). Debugging just stays off.
  }
  return patterns;
}

/** Re-read the flags (the inspector calls this after enabling debugging at runtime). */
export function refreshDebugFlags(): void {
  patterns = null;
}

/** Is a namespace enabled? "indicators" enables "indicators:*"; "*" enables everything. */
export function isDebugEnabled(ns: string): boolean {
  return load().some((p) => p === "*" || p === ns || ns.startsWith(p + ":") || (p.endsWith("*") && ns.startsWith(p.slice(0, -1))));
}

export interface Logger {
  /** Log only when the namespace is enabled. Arguments are passed to console.debug unchanged. */
  (...args: unknown[]): void;
  readonly ns: string;
  /** Always logged: something went wrong. */
  error(...args: unknown[]): void;
  /** Always logged: data or settings were repaired or ignored. */
  warn(...args: unknown[]): void;
  readonly enabled: boolean;
}

/** Create a namespaced logger, e.g. `const log = createLogger("indicators:calc")`. */
export function createLogger(ns: string): Logger {
  const fn = ((...args: unknown[]) => {
    if (isDebugEnabled(ns)) console.debug(`[${ns}]`, ...args);
  }) as Logger;
  Object.defineProperty(fn, "ns", { value: ns });
  Object.defineProperty(fn, "enabled", { get: () => isDebugEnabled(ns) });
  fn.error = (...args: unknown[]) => console.error(`[${ns}]`, ...args);
  fn.warn = (...args: unknown[]) => console.warn(`[${ns}]`, ...args);
  return fn;
}

/** High-resolution clock that also works in tests (Node). */
export const now = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());

/** Turn anything thrown into a readable message + stack for diagnostics. */
export function describeError(err: unknown): { message: string; stack?: string } {
  if (err instanceof Error) return { message: err.message || err.name, stack: err.stack };
  return { message: String(err) };
}
