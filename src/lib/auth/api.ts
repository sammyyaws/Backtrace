/**
 * Client for the auth endpoints of the Django API (backend/, Phase 1).
 *
 *   POST {API}/auth/login/     { email, password, remember }
 *   POST {API}/auth/register/  { name, email, password }
 *
 * The session lives in httpOnly cookies set by the server (`credentials: "include"`), so no token is
 * ever readable by page scripts. Errors are normalised to AuthError:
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

async function post<T>(path: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      credentials: "include",
      body: JSON.stringify(body),
    });
  } catch {
    throw new AuthError("Can't reach the Backtrace server. Check your connection and try again.");
  }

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
  post<{ user: AuthUser }>("/auth/login/", { email: v.email.trim(), password: v.password, remember: v.remember });

export const register = (v: { name: string; email: string; password: string }) =>
  post<{ user: AuthUser }>("/auth/register/", { name: v.name.trim(), email: v.email.trim(), password: v.password });
