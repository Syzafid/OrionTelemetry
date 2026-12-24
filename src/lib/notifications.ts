export type NotificationChannel = "WEB_PUSH" | "TELEGRAM" | "WHATSAPP" | "WHATSAPP_META";

export type WhatsAppDriver = "fonnte" | "waha" | "meta_cloud" | string;

export interface WhatsAppChannelConfig {
  enabled: boolean;
  driver: WhatsAppDriver;
  configured: boolean;
}

export interface NotificationConfig {
  alerts_enabled: boolean;
  web_push_enabled: boolean;
  telegram_enabled: boolean;
  telegram_bot_username: string;
  vapid_public_key: string;
  web_push_config_error?: string | null;
  whatsapp?: WhatsAppChannelConfig;
}

export const VAPID_INVALID_ERROR_MESSAGE =
  "Kunci publik Web Push (VAPID) dari server belum dikonfigurasi atau formatnya tidak valid.";

const BASE64_DECODE_ERROR_MESSAGE =
  "Data Base64URL tidak valid atau tidak dapat didekode oleh browser.";

function stripWrappingQuotesAndWhitespace(value: string): string {
  let cleaned = value.trim();
  while (cleaned.length >= 2) {
    const first = cleaned[0];
    const last = cleaned[cleaned.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      cleaned = cleaned.slice(1, -1).trim();
    } else {
      break;
    }
  }
  return cleaned.replace(/\s+/g, "");
}

export function formatWhatsAppDriverLabel(driver?: string | null): string {
  switch ((driver ?? "").toLowerCase()) {
    case "fonnte":
      return "FONNTE";
    case "waha":
      return "WAHA";
    case "meta_cloud":
      return "META CLOUD";
    default:
      return driver ? driver.toUpperCase() : "FONNTE";
  }
}

export function isValidWhatsAppTargetInput(target: string, driver?: string | null): boolean {
  const trimmed = target.trim();
  if (!trimmed) return false;
  if (/^\+?[0-9]{9,15}$/.test(trimmed)) return true;
  if ((driver ?? "").toLowerCase() === "meta_cloud") return false;
  return /^[0-9A-Za-z._-]{6,64}@(g\.us|c\.us)$/.test(trimmed);
}

/**
 * Buat label perangkat ringkas untuk memudahkan identifikasi Desktop vs Mobile.
 */
export function detectBrowserDeviceLabel(userAgent?: string, isStandalone?: boolean): string {
  const ua = userAgent ?? (typeof navigator !== "undefined" ? navigator.userAgent : "");
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  const isAndroid = /Android/i.test(ua);
  const isWindows = /Windows/i.test(ua);
  const isMac = /Macintosh|Mac OS X/i.test(ua);
  const isEdge = /Edg\//i.test(ua);
  const isFirefox = /Firefox|FxiOS/i.test(ua);
  const isChrome = /Chrome|CriOS/i.test(ua) && !isEdge;
  const isSafari = /Safari/i.test(ua) && !isChrome && !isEdge;

  if (isIos) {
    if (isSafari) return isStandalone ? "Safari iOS PWA" : "Safari iOS";
    return isChrome ? "Chrome iOS" : "Perangkat iOS";
  }
  if (isAndroid) {
    if (isFirefox) return "Firefox Android";
    return isChrome ? "Chrome Android" : "Browser Android";
  }
  if (isEdge) {
    return isWindows ? "Edge Windows" : "Edge Desktop";
  }
  if (isChrome) {
    if (isWindows) return "Chrome Windows";
    return isMac ? "Chrome macOS" : "Chrome Desktop";
  }
  if (isFirefox) {
    return "Firefox Desktop";
  }
  if (isSafari) {
    return "Safari macOS";
  }
  return "Browser PWA";
}

/**
 * Ambil label perangkat ramah pengguna tanpa menampilkan URL endpoint push penuh.
 */
export function getSubscriptionDeviceLabel(
  sub: Pick<NotificationSubscriptionRecord, "metadata_json" | "target_address">,
): string {
  const meta = sub.metadata_json;
  const rawLabel =
    meta && typeof meta["device_label"] === "string" ? meta["device_label"].trim() : "";
  if (rawLabel) return rawLabel;

  const target = (sub.target_address ?? "").toLowerCase();
  if (target.includes("apple.com")) return "Safari iOS (Apple Push)";
  if (target.includes("fcm.googleapis.com") || target.includes("googleapis.com")) {
    return "Perangkat Chrome/Android (FCM)";
  }
  if (target.includes("mozilla.com")) return "Firefox Desktop";
  if (target.includes("windows.com")) return "Edge Windows";
  return "Perangkat Web Push";
}

export interface NotificationSubscriptionRecord {
  id: number;
  branch_id: number;
  user_id: number | null;
  channel: NotificationChannel;
  target_address: string;
  metadata_json: Record<string, unknown> | null;
  notify_movement: boolean;
  notify_critical: boolean;
  notify_dtc: boolean;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface NotificationLogItem {
  id: number;
  branch_id: number;
  unit_id: string | null;
  subscription_id: number | null;
  channel: string;
  event_type: string;
  dedup_key: string;
  payload_summary: string;
  status: "PENDING" | "SENT" | "SKIPPED" | "FAILED";
  http_code: number | null;
  error_msg: string | null;
  sent_at: string | null;
  created_at: string;
}

export interface PaginatedNotificationLogs {
  data: NotificationLogItem[];
  current_page: number;
  last_page: number;
  total: number;
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof navigator !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  if (typeof base64String !== "string") {
    throw new Error(BASE64_DECODE_ERROR_MESSAGE);
  }
  const cleaned = stripWrappingQuotesAndWhitespace(base64String);
  if (!cleaned || cleaned.includes("BEGIN") || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(cleaned)) {
    throw new Error(BASE64_DECODE_ERROR_MESSAGE);
  }

  const unpadded = cleaned.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  if (!unpadded || unpadded.length % 4 === 1) {
    throw new Error(BASE64_DECODE_ERROR_MESSAGE);
  }

  const padding = "=".repeat((4 - (unpadded.length % 4)) % 4);
  const base64 = `${unpadded}${padding}`;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    throw new Error(BASE64_DECODE_ERROR_MESSAGE);
  }

  let rawData: string;
  try {
    rawData =
      typeof atob === "function" ? atob(base64) : Buffer.from(base64, "base64").toString("binary");
  } catch {
    throw new Error(BASE64_DECODE_ERROR_MESSAGE);
  }

  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

/**
 * Validasi ketat kunci publik VAPID P-256 tidak terkompresi (tepat 65 byte, awalan 0x04).
 */
export function decodeVapidPublicKey(vapidPublicKey: string): Uint8Array<ArrayBuffer> {
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = urlBase64ToUint8Array(vapidPublicKey);
  } catch {
    throw new Error(VAPID_INVALID_ERROR_MESSAGE);
  }

  if (bytes.length !== 65 || bytes[0] !== 0x04) {
    throw new Error(VAPID_INVALID_ERROR_MESSAGE);
  }

  return bytes;
}

export function isValidVapidPublicKey(vapidPublicKey?: string | null): boolean {
  if (typeof vapidPublicKey !== "string") return false;
  try {
    decodeVapidPublicKey(vapidPublicKey);
    return true;
  } catch {
    return false;
  }
}

export async function registerOrionServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!isWebPushSupported()) return null;
  return navigator.serviceWorker.register("/sw.js", { scope: "/" });
}

export async function subscribeCurrentBrowserPush(
  vapidPublicKey: string,
): Promise<{ endpoint: string; keys: { p256dh: string; auth: string } } | null> {
  if (!isWebPushSupported()) return null;
  const applicationServerKey = decodeVapidPublicKey(vapidPublicKey);

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error("Izin notifikasi browser ditolak atau belum diizinkan.");
  }

  const registration = await registerOrionServiceWorker();
  if (!registration) return null;

  await navigator.serviceWorker.ready;
  const existing = await registration.pushManager.getSubscription();
  const sub =
    existing ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey,
    }));

  const json = sub.toJSON();
  const p256dh = json.keys?.["p256dh"] ?? "";
  const auth = json.keys?.["auth"] ?? "";
  if (!json.endpoint || !p256dh || !auth) {
    throw new Error("Payload langganan Web Push dari browser tidak lengkap.");
  }

  return { endpoint: json.endpoint, keys: { p256dh, auth } };
}

export async function unsubscribeCurrentBrowserPush(): Promise<string | null> {
  if (!isWebPushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration("/");
  const sub = await registration?.pushManager.getSubscription();
  if (!sub) return null;
  const endpoint = sub.endpoint;
  await sub.unsubscribe();
  return endpoint;
}

export async function fetchNotificationConfig(
  apiBase: string,
  headers: Record<string, string>,
): Promise<NotificationConfig | null> {
  const res = await fetch(`${apiBase.replace(/\/+$/, "")}/notifications/config`, {
    method: "GET",
    headers: { Accept: "application/json", ...headers },
    cache: "no-store",
  });
  if (!res.ok) return null;

  const rawText = await res.text();
  if (!rawText) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }

  const data = parsed as Record<string, unknown>;
  const rawKey = typeof data["vapid_public_key"] === "string" ? data["vapid_public_key"] : "";
  const keyIsValid = isValidVapidPublicKey(rawKey);
  const serverError =
    typeof data["web_push_config_error"] === "string" && data["web_push_config_error"].trim()
      ? data["web_push_config_error"].trim()
      : null;
  const rawWebPushEnabled = Boolean(data["web_push_enabled"]);

  const configResult: NotificationConfig = {
    alerts_enabled: Boolean(data["alerts_enabled"]),
    web_push_enabled: rawWebPushEnabled && keyIsValid,
    telegram_enabled: Boolean(data["telegram_enabled"]),
    telegram_bot_username:
      typeof data["telegram_bot_username"] === "string" ? data["telegram_bot_username"] : "",
    vapid_public_key: keyIsValid ? stripWrappingQuotesAndWhitespace(rawKey) : "",
    web_push_config_error:
      serverError ?? (rawKey.trim() !== "" && !keyIsValid ? VAPID_INVALID_ERROR_MESSAGE : null),
  };

  if (
    data["whatsapp"] &&
    typeof data["whatsapp"] === "object" &&
    !Array.isArray(data["whatsapp"])
  ) {
    const wa = data["whatsapp"] as Record<string, unknown>;
    configResult.whatsapp = {
      enabled: Boolean(wa["enabled"]),
      driver: typeof wa["driver"] === "string" ? wa["driver"] : "fonnte",
      configured: Boolean(wa["configured"]),
    };
  }

  return configResult;
}

export async function fetchNotificationSubscriptions(
  apiBase: string,
  headers: Record<string, string>,
): Promise<NotificationSubscriptionRecord[]> {
  const res = await fetch(`${apiBase.replace(/\/+$/, "")}/notifications/subscriptions`, {
    method: "GET",
    headers: { Accept: "application/json", ...headers },
    cache: "no-store",
  });
  if (!res.ok) return [];
  const json = (await res.json()) as { subscriptions?: NotificationSubscriptionRecord[] };
  return Array.isArray(json.subscriptions) ? json.subscriptions : [];
}

export async function createNotificationSubscription(
  apiBase: string,
  headers: Record<string, string>,
  payload: {
    channel: NotificationChannel;
    target_address: string;
    branch_id?: number | undefined;
    metadata_json?: Record<string, unknown> | undefined;
    notify_movement: boolean;
    notify_critical: boolean;
    notify_dtc: boolean;
  },
): Promise<
  { ok: true; subscription: NotificationSubscriptionRecord } | { ok: false; message: string }
> {
  const res = await fetch(`${apiBase.replace(/\/+$/, "")}/notifications/subscriptions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", ...headers },
    body: JSON.stringify(payload),
  });
  const body = (await res.json().catch(() => ({}))) as {
    subscription?: NotificationSubscriptionRecord;
    message?: string;
  };
  if (!res.ok || !body.subscription) {
    return {
      ok: false,
      message: body.message ?? `Gagal menyimpan langganan (HTTP ${res.status}).`,
    };
  }
  return { ok: true, subscription: body.subscription };
}

export async function updateNotificationSubscription(
  apiBase: string,
  headers: Record<string, string>,
  id: number,
  patch: Partial<
    Pick<
      NotificationSubscriptionRecord,
      "notify_movement" | "notify_critical" | "notify_dtc" | "is_active"
    >
  >,
): Promise<boolean> {
  const res = await fetch(`${apiBase.replace(/\/+$/, "")}/notifications/subscriptions/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Accept: "application/json", ...headers },
    body: JSON.stringify(patch),
  });
  return res.ok;
}

export async function deleteNotificationSubscription(
  apiBase: string,
  headers: Record<string, string>,
  id: number,
): Promise<boolean> {
  const res = await fetch(`${apiBase.replace(/\/+$/, "")}/notifications/subscriptions/${id}`, {
    method: "DELETE",
    headers: { Accept: "application/json", ...headers },
  });
  return res.ok;
}

export async function sendTestNotification(
  apiBase: string,
  headers: Record<string, string>,
  id: number,
): Promise<{ ok: boolean; message: string }> {
  const res = await fetch(`${apiBase.replace(/\/+$/, "")}/notifications/subscriptions/${id}/test`, {
    method: "POST",
    headers: { Accept: "application/json", ...headers },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string };
    return {
      ok: false,
      message: body.message ?? `Gagal mengantrekan uji coba (HTTP ${res.status}).`,
    };
  }
  return { ok: true, message: "Notifikasi uji coba berhasil dimasukkan ke antrean." };
}

export async function sendTestNotificationChannel(
  apiBase: string,
  headers: Record<string, string>,
  channel: "WHATSAPP" | "TELEGRAM" | "WEB_PUSH" | "ALL",
): Promise<{ ok: boolean; message: string; queued?: number }> {
  const res = await fetch(`${apiBase.replace(/\/+$/, "")}/notifications/test`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", ...headers },
    body: JSON.stringify({ channel }),
  });
  const body = (await res.json().catch(() => ({}))) as { message?: string; queued?: number };
  if (!res.ok) {
    return {
      ok: false,
      message: body.message ?? `Gagal mengantrekan uji coba ${channel} (HTTP ${res.status}).`,
    };
  }
  const queued = typeof body.queued === "number" ? body.queued : 0;
  return {
    ok: true,
    queued,
    message:
      channel === "WEB_PUSH"
        ? `Uji Web Push dikirim ke ${queued} perangkat aktif.`
        : `Uji coba ${channel} masuk antrean (${queued} penerima).`,
  };
}

export async function fetchNotificationLogs(
  apiBase: string,
  headers: Record<string, string>,
  filters?: { channel?: string; status?: string },
): Promise<PaginatedNotificationLogs> {
  const params = new URLSearchParams();
  params.set("per_page", "25");
  if (filters?.channel) params.set("channel", filters.channel);
  if (filters?.status) params.set("status", filters.status);

  const res = await fetch(
    `${apiBase.replace(/\/+$/, "")}/notifications/logs?${params.toString()}`,
    {
      method: "GET",
      headers: { Accept: "application/json", ...headers },
      cache: "no-store",
    },
  );
  if (!res.ok) {
    return { data: [], current_page: 1, last_page: 1, total: 0 };
  }
  return (await res.json()) as PaginatedNotificationLogs;
}
