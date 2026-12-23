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
  whatsapp?: WhatsAppChannelConfig;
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
  const cleaned = base64String.trim();
  const padding = "=".repeat((4 - (cleaned.length % 4)) % 4);
  const base64 = (cleaned + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData =
    typeof atob === "function" ? atob(base64) : Buffer.from(base64, "base64").toString("binary");
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function registerOrionServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!isWebPushSupported()) return null;
  return navigator.serviceWorker.register("/sw.js", { scope: "/" });
}

export async function subscribeCurrentBrowserPush(
  vapidPublicKey: string,
): Promise<{ endpoint: string; keys: { p256dh: string; auth: string } } | null> {
  if (!isWebPushSupported()) return null;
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
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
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
  return (await res.json()) as NotificationConfig;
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
): Promise<{ ok: boolean; message: string }> {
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
  return {
    ok: true,
    message: `Uji coba ${channel} masuk antrean (${body.queued ?? 0} penerima).`,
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
