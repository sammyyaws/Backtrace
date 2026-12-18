import { API_URL } from "@/lib/auth/api";

/**
 * Client for the private (logged-in) endpoints of the Django API, used by cloud sync.
 *
 * - Cookies carry the tokens (httpOnly), so every call is `credentials: "include"`.
 * - Calls that change data send Django's CSRF token in X-CSRFToken.
 * - The access cookie lives 15 minutes. A 401 means "refresh and retry": the client calls
 *   /auth/token/refresh once (shared by every request that hit 401 at the same time) and repeats
 *   the request. If refreshing fails too, the session is over and ApiError.status is 401.
 *
 * The forms in src/lib/auth/api.ts keep their own client: their errors are shaped for Formik and
 * they never need a refresh.
 */

export class ApiError extends Error {
  constructor(
    message: string,
    /** HTTP status; 0 when the server couldn't be reached. */
    public status: number,
    /** Parsed response body, if any. */
    public body: unknown = null,
  ) {
    super(message);
    this.name = "ApiError";
  }

  /** No connection, or the API isn't running / isn't configured. */
  get unreachable() {
    return this.status === 0 || this.status === 502 || this.status === 503 || this.status === 504;
  }
}

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.split("; ").find((c) => c.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : null;
}

async function csrfToken(): Promise<string> {
  const existing = readCookie("csrftoken");
  if (existing) return existing;
  await send("GET", "/auth/csrf");
  return readCookie("csrftoken") ?? "";
}

async function send(method: Method, path: string, body?: unknown): Promise<Response> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const form = typeof FormData !== "undefined" && body instanceof FormData;
  if (method !== "GET") {
    if (!form) headers["Content-Type"] = "application/json"; // the browser sets the multipart boundary itself
    if (path !== "/auth/csrf") headers["X-CSRFToken"] = await csrfToken();
  }
  try {
    return await fetch(`${API_URL}${path}`, {
      method,
      headers,
      credentials: "include",
      cache: "no-store",
      body: body === undefined ? undefined : form ? (body as FormData) : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("Can't reach the SaysTicks server.", 0);
  }
}

let refreshing: Promise<boolean> | null = null;

/** One refresh at a time; every caller waiting on a 401 shares it. */
function refresh(): Promise<boolean> {
  refreshing ??= send("POST", "/auth/token/refresh")
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

export async function apiRequest<T>(method: Method, path: string, body?: unknown): Promise<T> {
  let res = await send(method, path, body);
  if (res.status === 401 && (await refresh())) res = await send(method, path, body);

  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => null);
  if (res.ok) return data as T;

  const detail = data && typeof data === "object" && "detail" in data ? String((data as { detail: unknown }).detail) : "";
  throw new ApiError(detail || `Request failed (${res.status})`, res.status, data);
}

/** POST a multipart form (file uploads), with the same CSRF and refresh handling as apiRequest. */
export async function apiUpload<T>(path: string, form: FormData): Promise<T> {
  return apiRequest<T>("POST", path, form);
}

/** A file from the API (reports, pictures), with the same refresh handling. */
export async function apiDownload(path: string): Promise<Blob> {
  let res = await send("GET", path);
  if (res.status === 401 && (await refresh())) res = await send("GET", path);
  if (!res.ok) {
    const data: unknown = await res.json().catch(() => null);
    const detail = data && typeof data === "object" && "detail" in data ? String((data as { detail: unknown }).detail) : "";
    throw new ApiError(detail || `Download failed (${res.status})`, res.status, data);
  }
  return res.blob();
}

/** The API's absolute URL for a path (for <img src>, which sends the cookies itself). */
export function apiUrl(path: string): string {
  return `${API_URL}${path}`;
}

/** Saves a blob as a file in the browser. */
export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
