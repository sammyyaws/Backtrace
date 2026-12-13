import { SOURCES, type IndicatorDefinition, type ParamDef, type ParamValue, type Params } from "../core/types";

/**
 * Indicator Engine — parameter defaults, validation and labels (SRS §5, §18).
 *
 * Two different jobs:
 *   - validateParams: for the settings dialog. Reports what is wrong so the user can fix it, and
 *     the dialog won't save invalid values (SRS §18 "reject invalid calculation periods").
 *   - sanitizeParams: for data from storage. Never fails: bad or missing values fall back to the
 *     default, so an old or damaged workspace still opens (SRS §16.3).
 */

export function defaultParams(def: IndicatorDefinition): Params {
  const p: Params = {};
  for (const d of def.params) p[d.key] = d.default;
  return p;
}

/** Why a value is not acceptable, or null when it is fine. */
export function checkParam(d: ParamDef, v: unknown): string | null {
  switch (d.type) {
    case "int":
      if (typeof v !== "number" || !Number.isFinite(v)) return "Enter a whole number";
      if (!Number.isInteger(v)) return "Must be a whole number";
      if (v < d.min || v > d.max) return `Must be between ${d.min} and ${d.max}`;
      return null;
    case "number":
      if (typeof v !== "number" || !Number.isFinite(v)) return "Enter a number";
      if (v < d.min || v > d.max) return `Must be between ${d.min} and ${d.max}`;
      return null;
    case "source":
      return typeof v === "string" && (SOURCES as readonly string[]).includes(v) ? null : "Unknown price source";
    case "select":
      return d.options.some((o) => o.value === v) ? null : "Choose one of the options";
    case "bool":
      return typeof v === "boolean" ? null : "Must be on or off";
    case "instrument":
      return typeof v === "string" && v.length > 0 ? null : "Choose a symbol";
  }
}

/** Every invalid field of a param set, keyed by param key. Empty object = valid. */
export function validateParams(def: IndicatorDefinition, params: Record<string, unknown>): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const d of def.params) {
    const msg = checkParam(d, params[d.key]);
    if (msg) errors[d.key] = msg;
  }
  return errors;
}

/**
 * Repair a stored param set: keep valid values, replace invalid or missing ones with defaults, drop
 * unknown keys. `repaired` lists what was replaced so it can be logged.
 */
export function sanitizeParams(def: IndicatorDefinition, raw: unknown): { params: Params; repaired: string[] } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const params: Params = {};
  const repaired: string[] = [];
  for (const d of def.params) {
    const v = r[d.key];
    if (checkParam(d, v) === null) params[d.key] = v as ParamValue;
    else {
      params[d.key] = d.default;
      if (v !== undefined) repaired.push(d.key);
    }
  }
  return { params, repaired };
}

/** Short value text for labels, e.g. 20, close, 2. */
function fmt(d: ParamDef, v: ParamValue): string {
  if (d.type === "select") return d.options.find((o) => o.value === v)?.label ?? String(v);
  if (d.type === "instrument") return String(v).split(":").pop()!.replace(/USDT$/, "USD");
  if (d.type === "bool") return v ? "on" : "off";
  return String(v);
}

/**
 * Legend / panel label: short name plus the values of params shown in labels, e.g. "EMA 20 close",
 * "MACD 12 26 close 9". Instruments, numbers and sources are shown unless `inLabel: false`.
 */
export function indicatorLabel(def: IndicatorDefinition, params: Params): string {
  const parts = def.params
    .filter((d) => d.inLabel ?? (d.type === "int" || d.type === "number" || d.type === "source" || d.type === "instrument"))
    .map((d) => fmt(d, params[d.key] ?? d.default));
  return [def.shortName, ...parts].join(" ");
}
