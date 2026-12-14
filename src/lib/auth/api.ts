/**
 * Client for the auth endpoints of the Django API (`backend` branch, backend/apps/accounts).
 *
 *   GET  {API}/auth/csrf            sets the csrftoken cookie
 *   POST {API}/auth/login           { email, password, remember }
 *   POST {API}/auth/register        { name, email, password }
 *   POST {API}/auth/token/refresh   new access token from the refresh cookie
 *   POST {API}/auth/logout
 *   GET  {API}/auth/me
 *
 * {API} is "/api" by default: Next forwards it to Django (next.config.ts rewrites), so requests
 * are same-origin. Paths have no trailing slash because Next removes it; Django accepts both.
 *
 * Tokens live in httpOnly cookies set by the server; page scripts never see them. Requests that
 * change data send Django's CSRF token (read from the csrftoken cookie) in X-CSRFToken.
 *
 * Errors are normalised to AuthError:
 *   - fieldErrors: DRF's { field: ["message"] } mapped to the form's field names (for Formik setErrors)
 *   - message: a form-level message (wrong credentials, server down, ...)
 */
export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "/api").replace(/\/$/, "");

export interface AuthUser {
  id: number | string;
  name: string;
  email: string;
}

export class AuthError extends Error {
  constructor(message: string, public fieldErrors: Record<string, string> = {}, public status = 0) {
    super(message);
    this.name = "AuthError";
  }
}

/** Server field names that differ from the form's. */
const FIELD_MAP: Record<string, string> = { password1: "password", password2: "confirmPassword", username: "email" };

const UNREACHABLE = "Can't reach the Backtrace server. Check your connection and try again.";

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.split("; ").find((c) => c.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : null;
}

/** Make sure the csrftoken cookie exists (one GET the first time), then return it. */
async function csrfToken(): Promise<string> {
  const existing = readCookie("csrftoken");
  if (existing) return existing;
  try {
    await fetch(`${API_URL}/auth/csrf`, { credentials: "include" });
  } catch {
    throw new AuthError(UNREACHABLE);
  }
  return readCookie("csrftoken") ?? "";
}

async function request<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (method !== "GET") {
    headers["Content-Type"] = "application/json";
    headers["X-CSRFToken"] = await csrfToken();
  }
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      credentials: "include",
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new AuthError(UNREACHABLE);
  }

  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (res.ok) return data as T;

  // DRF errors: { field: ["msg"] }, { detail: "msg" } or { non_field_errors: ["msg"] }
  const fieldErrors: Record<string, string> = {};
  let message = "";
  if (data && typeof data === "object") {
    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      const text = Array.isArray(value) ? String(value[0]) : typeof value === "string" ? value : "";
      if (!text) continue;
      if (key === "detail" || key === "non_field_errors") message = text;
      else fieldErrors[FIELD_MAP[key] ?? key] = text;
    }
  }
  if (res.status === 403 && message.startsWith("CSRF")) message = "Your session expired. Reload the page and try again.";
  if (!message && !Object.keys(fieldErrors).length) {
    message =
      res.status === 404 || res.status >= 500
        ? "Accounts aren't available right now. You can still use the chart without an account."
        : res.status === 429
          ? "Too many attempts. Wait a minute and try again."
          : "Something went wrong. Try again.";
  }
  throw new AuthError(message, fieldErrors, res.status);
}

export const login = (v: { email: string; password: string; remember: boolean }) =>
  request<{ user: AuthUser }>("POST", "/auth/login", { email: v.email.trim(), password: v.password, remember: v.remember });

export const register = (v: { name: string; email: string; password: string }) =>
  request<{ user: AuthUser }>("POST", "/auth/register", { name: v.name.trim(), email: v.email.trim(), password: v.password });

export const logout = () => request<void>("POST", "/auth/logout");

export const refreshSession = () => request<{ user: AuthUser }>("POST", "/auth/token/refresh");

export const currentUser = () => request<{ user: AuthUser }>("GET", "/auth/me");
