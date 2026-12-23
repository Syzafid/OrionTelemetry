export type OrionUserRole = "SUPER_ADMIN" | "BRANCH_ADMIN" | "SERVICE_TECH" | "YARD_STAFF";

export interface OrionBranch {
  id: number;
  code: string;
  name: string;
  city: string | null;
  yard_ssid?: string | null;
  timezone?: string;
  is_active?: boolean;
}

export type OrionPermissionKey =
  | "fleet.view"
  | "diagnostics.view"
  | "ops.ticket.manage"
  | "ops.movement.tag"
  | "ops.warmup.manage"
  | "node.config.manage"
  | "branch.manage"
  | "ui.global.manage";

export type OrionPermissions = Partial<Record<OrionPermissionKey, boolean>>;

export interface OrionUser {
  id: number;
  name: string;
  email: string;
  role: OrionUserRole;
  branch_id: number | null;
  phone_e164?: string | null;
  is_active: boolean;
  branch?: OrionBranch | null;
}

export interface OrionAuthMeResponse {
  user: OrionUser;
  active_branch_id: number | null;
  permissions: OrionPermissions;
}

export interface OrionLoginResponse extends OrionAuthMeResponse {
  token: string;
}

export const AUTH_TOKEN_STORAGE_KEY = "orion_auth_token";
export const ACTIVE_BRANCH_STORAGE_KEY = "orion_active_branch_id";
export const DEMO_SIMULATOR_SESSION_KEY = "orion_demo_simulator";
export const API_URL_STORAGE_KEY = "orion_api_url";

export const ROLE_LABELS: Record<OrionUserRole, string> = {
  SUPER_ADMIN: "Super Admin",
  BRANCH_ADMIN: "Admin Cabang",
  SERVICE_TECH: "Teknisi Servis",
  YARD_STAFF: "Staf Stock Yard",
};

function readEnv(key: string): string {
  try {
    const val = (import.meta.env as Record<string, string | undefined> | undefined)?.[key];
    return typeof val === "string" ? val.trim() : "";
  } catch {
    return "";
  }
}

/**
 * Normalizes an API base URL defensively:
 * - trims whitespace, CR/LF, and surrounding quotes
 * - extracts target URL if pasted as a Markdown link `[label](https://...)`
 * - extracts clean `http(s)://...` URL if surrounded by stray characters
 * - strips trailing slashes and truncates path after `/api/v1` when present
 * - refuses bare garbage strings so `POST` requests never fall back to relative frontend paths
 */
export function normalizeOrionApiBase(raw?: string | null): string | null {
  if (typeof raw !== "string") return null;
  let cleaned = raw
    .replace(/[\r\n\t]+/g, " ")
    .trim()
    .replace(/^["'`]+|["'`]+$/g, "")
    .trim();
  if (!cleaned) return null;

  // Extract URL from Markdown link syntax: [text](https://...)
  const mdMatch = cleaned.match(/^\[[^\]]*\]\(([^)]+)\)$/);
  if (mdMatch?.[1]) {
    cleaned = mdMatch[1].trim().replace(/^["'`]+|["'`]+$/g, "");
  }

  // If still wrapped in stray chars around an http(s) URL, extract the URL token
  const embeddedUrlMatch = cleaned.match(/https?:\/\/[^\s"'<>()[\]]+/i);
  if (embeddedUrlMatch?.[0]) {
    cleaned = embeddedUrlMatch[0];
  } else if (/^(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?\/api\/v1(?:\/|$)/i.test(cleaned)) {
    cleaned = `https://${cleaned}`;
  } else if (/^(?:localhost|127\.0\.0\.1)(?::\d+)?\/api\/v1(?:\/|$)/i.test(cleaned)) {
    cleaned = `http://${cleaned}`;
  }

  cleaned = cleaned.replace(/\/+$/, "");

  // Allow explicit same-origin relative `/api/v1` only if supplied cleanly
  if (/^\/api\/v1(?:\/|$)/i.test(cleaned)) {
    return "/api/v1";
  }

  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, "");
    const apiV1Match = cleanPath.match(/^(.*?\/api\/v1)(?:\/|$)/i);
    const finalPath = apiV1Match?.[1] ?? cleanPath;
    return `${parsed.origin}${finalPath}`.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export function isLaravelApiUrl(url?: string | null): boolean {
  if (!url) return false;
  return /\/api\/v1(\/|$)/i.test(url);
}

/**
 * Resolves the Laravel `/api/v1` base URL from `VITE_ORION_API_BASE` or a supplied endpoint URL.
 */
export function resolveLaravelApiBase(apiUrl?: string | null): string | null {
  const normalizedCandidate = normalizeOrionApiBase(apiUrl);
  if (normalizedCandidate && isLaravelApiUrl(normalizedCandidate)) {
    return normalizedCandidate;
  }

  const envBase = normalizeOrionApiBase(readEnv("VITE_ORION_API_BASE"));
  if (envBase) {
    return envBase;
  }

  return null;
}

export function isAuthRequiredEnv(): boolean {
  return readEnv("VITE_ORION_AUTH_REQUIRED").toLowerCase() === "true";
}

export function isAuthRequiredForEndpoint(apiUrl?: string | null): boolean {
  return isAuthRequiredEnv() || isLaravelApiUrl(apiUrl);
}

export function isLegacyGetDataUrl(url?: string | null): boolean {
  const trimmed = (url ?? "").trim();
  if (!trimmed) return false;
  return /\/dipo_api\/get_data\.php(?:\?|$)/i.test(trimmed);
}

export function readStoredApiUrl(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(API_URL_STORAGE_KEY);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

export function writeStoredApiUrl(url: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (url && url.trim()) {
      window.localStorage.setItem(API_URL_STORAGE_KEY, url.trim());
    } else {
      window.localStorage.removeItem(API_URL_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

/**
 * Resolves the polling endpoint URL, preferring `${VITE_ORION_API_BASE}/fleet/live`
 * when Laravel API mode is configured and migrating legacy `/dipo_api/get_data.php` URLs.
 */
export function resolveDefaultPollingUrl(options?: {
  storedUrl?: string | null;
  envApiBase?: string | null;
  windowOrigin?: string | null;
  fallbackUrl?: string;
}): string {
  const fallback = options?.fallbackUrl ?? "http://localhost/dipo_api/get_data.php";
  const rawEnvBase =
    options?.envApiBase !== undefined ? options.envApiBase : readEnv("VITE_ORION_API_BASE");
  const envBase = normalizeOrionApiBase(rawEnvBase) ?? "";
  const stored = (options?.storedUrl ?? "").trim();

  if (envBase) {
    if (stored && !isLegacyGetDataUrl(stored)) {
      const normalizedStoredBase = normalizeOrionApiBase(stored);
      if (normalizedStoredBase) {
        return /^https?:\/\/[^\s"'<>()[\]]+$/i.test(stored)
          ? stored.replace(/\/+$/, "")
          : `${normalizedStoredBase}/fleet/live`;
      }
    }
    return `${envBase}/fleet/live`;
  }

  if (stored) {
    return stored;
  }

  const origin = (options?.windowOrigin ?? "").trim().replace(/\/+$/, "");
  if (origin) {
    return `${origin}/dipo_api/get_data.php`;
  }

  return fallback;
}

export function shouldDeferLivePolling(options: {
  apiUrl: string;
  authRequired: boolean;
  hasToken: boolean;
}): boolean {
  if (options.hasToken) return false;
  return options.authRequired || isLaravelApiUrl(options.apiUrl);
}

export function readStoredAuthToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

export function writeStoredAuthToken(token: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (token && token.trim()) {
      window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token.trim());
    } else {
      window.localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function clearStoredAuthToken(): void {
  writeStoredAuthToken(null);
}

export function readStoredActiveBranchId(): number | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(ACTIVE_BRANCH_STORAGE_KEY);
    if (!raw || raw.trim() === "" || raw.trim().toUpperCase() === "ALL") return null;
    const parsed = Number.parseInt(raw.trim(), 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export function writeStoredActiveBranchId(branchId: number | null): void {
  if (typeof window === "undefined") return;
  try {
    if (typeof branchId === "number" && Number.isFinite(branchId) && branchId > 0) {
      window.localStorage.setItem(ACTIVE_BRANCH_STORAGE_KEY, String(Math.floor(branchId)));
    } else {
      window.localStorage.removeItem(ACTIVE_BRANCH_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function readDemoSimulatorBypass(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(DEMO_SIMULATOR_SESSION_KEY) === "1";
  } catch {
    return false;
  }
}

export function setDemoSimulatorBypass(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (enabled) {
      window.sessionStorage.setItem(DEMO_SIMULATOR_SESSION_KEY, "1");
    } else {
      window.sessionStorage.removeItem(DEMO_SIMULATOR_SESSION_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

/**
 * Builds standard JSON + Sanctum Bearer + SUPER_ADMIN `X-Branch-Id` headers.
 * Never attaches `X-Branch-Id` for non-SUPER_ADMIN users or when "ALL" (null) is selected.
 */
export function buildOrionAuthHeaders(options?: {
  token?: string | null;
  role?: OrionUserRole | null;
  activeBranchId?: number | null;
  extra?: Record<string, string>;
}): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(options?.extra ?? {}),
  };

  const token = options?.token !== undefined ? options.token : readStoredAuthToken();
  if (token && token.trim()) {
    headers["Authorization"] = `Bearer ${token.trim()}`;
  }

  const branchId =
    options?.activeBranchId !== undefined ? options.activeBranchId : readStoredActiveBranchId();
  if (options?.role === "SUPER_ADMIN" && branchId !== null && branchId > 0) {
    headers["X-Branch-Id"] = String(Math.floor(branchId));
  }

  return headers;
}

export interface OrionAuthErrorResult {
  ok: false;
  status: number;
  message: string;
  fieldErrors?: Record<string, string[]>;
}

export async function loginWithSanctum(
  apiBase: string,
  email: string,
  password: string,
  deviceName = "orion-web-hmi",
): Promise<{ ok: true; data: OrionLoginResponse } | OrionAuthErrorResult> {
  const normalizedBase = normalizeOrionApiBase(apiBase);
  if (!normalizedBase || (isAuthRequiredEnv() && !/^https?:\/\//i.test(normalizedBase))) {
    return {
      ok: false,
      status: 0,
      message:
        "Konfigurasi URL server API tidak valid. Pastikan VITE_ORION_API_BASE berupa URL lengkap https://.../api/v1.",
    };
  }

  try {
    const res = await fetch(`${normalizedBase}/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        email: email.trim(),
        password,
        device_name: deviceName,
      }),
    });

    let body: Record<string, unknown> = {};
    try {
      body = (await res.json()) as Record<string, unknown>;
    } catch {
      body = {};
    }

    if (!res.ok) {
      let message =
        typeof body["message"] === "string" && body["message"].trim()
          ? body["message"]
          : `Gagal masuk (HTTP ${res.status}).`;
      if (res.status === 429) {
        message =
          "Terlalu banyak percobaan login dalam 1 menit. Tunggu sebentar lalu coba kembali.";
      } else if (res.status === 401 && !body["message"]) {
        message = "Email atau kata sandi tidak sesuai.";
      } else if (res.status === 403 && !body["message"]) {
        message = "Akun Anda sedang dinonaktifkan. Hubungi Administrator.";
      }

      return {
        ok: false,
        status: res.status,
        message,
        ...(body["errors"] && typeof body["errors"] === "object"
          ? { fieldErrors: body["errors"] as Record<string, string[]> }
          : {}),
      };
    }

    return {
      ok: true,
      data: {
        token: String(body["token"] ?? ""),
        user: body["user"] as OrionUser,
        active_branch_id:
          typeof body["active_branch_id"] === "number" ? body["active_branch_id"] : null,
        permissions: (body["permissions"] as OrionPermissions | undefined) ?? {},
      },
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      message:
        err instanceof Error
          ? `Tidak dapat menghubungi server autentikasi (${err.message}).`
          : "Tidak dapat menghubungi server autentikasi.",
    };
  }
}

export async function logoutWithSanctum(apiBase: string, token: string): Promise<void> {
  try {
    await fetch(`${apiBase.replace(/\/+$/, "")}/auth/logout`, {
      method: "POST",
      headers: buildOrionAuthHeaders({ token }),
    });
  } catch {
    // Always clear local session even if server is unreachable
  }
}

export async function fetchAuthMe(
  apiBase: string,
  token: string,
  activeBranchId?: number | null,
): Promise<{ ok: true; data: OrionAuthMeResponse } | { ok: false; status: number }> {
  try {
    const headers: Record<string, string> = {
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
    };
    if (activeBranchId && activeBranchId > 0) {
      headers["X-Branch-Id"] = String(Math.floor(activeBranchId));
    }

    const res = await fetch(`${apiBase.replace(/\/+$/, "")}/auth/me`, {
      method: "GET",
      headers,
      cache: "no-store",
    });

    if (!res.ok) {
      return { ok: false, status: res.status };
    }

    const body = (await res.json()) as Partial<OrionAuthMeResponse>;
    if (!body.user) {
      return { ok: false, status: 500 };
    }

    return {
      ok: true,
      data: {
        user: body.user,
        active_branch_id: typeof body.active_branch_id === "number" ? body.active_branch_id : null,
        permissions: body.permissions ?? {},
      },
    };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function fetchBranches(apiBase: string, token: string): Promise<OrionBranch[]> {
  try {
    const res = await fetch(`${apiBase.replace(/\/+$/, "")}/branches`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
      },
      cache: "no-store",
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { branches?: OrionBranch[] } | OrionBranch[];
    if (Array.isArray(json)) return json;
    if (json && Array.isArray(json.branches)) return json.branches;
    return [];
  } catch {
    return [];
  }
}

/**
 * Fetches a CSV or Excel export using Authorization header (never putting tokens in URL query strings)
 * and triggers a Blob file download in the browser.
 */
export async function downloadAuthenticatedExport(
  url: string,
  headers: Record<string, string>,
  fallbackFilename: string,
): Promise<{ ok: boolean; status: number; message?: string }> {
  try {
    const res = await fetch(url, {
      method: "GET",
      headers,
      cache: "no-store",
    });
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        message:
          res.status === 401
            ? "Sesi login telah berakhir. Silakan masuk kembali."
            : `Gagal mengunduh berkas (HTTP ${res.status}).`,
      };
    }

    const disp = res.headers.get("Content-Disposition") ?? "";
    const match = disp.match(/filename="?([^";]+)"?/i);
    const filename = match?.[1] ? match[1] : fallbackFilename;

    const blob = await res.blob();
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
    return { ok: true, status: res.status };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      message: err instanceof Error ? err.message : "Gagal mengunduh berkas dari server.",
    };
  }
}
