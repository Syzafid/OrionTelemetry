export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
  prompt: () => Promise<void>;
}

/**
 * Deteksi apakah aplikasi sedang berjalan dalam mode PWA standalone
 * (Android Chrome, Desktop Chrome/Edge, atau iOS Safari Home Screen).
 */
export function isStandaloneDisplayMode(win?: Window): boolean {
  const target = win ?? (typeof window !== "undefined" ? window : undefined);
  if (!target) return false;

  try {
    if (
      typeof target.matchMedia === "function" &&
      target.matchMedia("(display-mode: standalone)").matches
    ) {
      return true;
    }
  } catch {
    // Abaika error matchMedia di lingkungan lama / non-standar
  }

  const nav = target.navigator as Navigator & { standalone?: boolean };
  return nav?.standalone === true;
}

/**
 * Deteksi Safari pada iPhone/iPad (bukan Chrome/Firefox/Edge iOS) agar panduan
 * "Bagikan -> Tambah ke Layar Utama" hanya muncul pada perangkat yang memerlukannya.
 */
export function isIosSafariUserAgent(userAgent?: string): boolean {
  const ua = userAgent ?? (typeof navigator !== "undefined" ? navigator.userAgent : "");
  if (!ua) return false;
  const isIosDevice = /iPad|iPhone|iPod/i.test(ua);
  const isWebkit = /WebKit/i.test(ua);
  const isThirdPartyIosBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(ua);
  return isIosDevice && isWebkit && !isThirdPartyIosBrowser;
}

/**
 * Pastikan origin aman untuk registrasi Service Worker (HTTPS, localhost, atau 127.0.0.1).
 */
export function isSecureOriginForServiceWorker(win?: Window): boolean {
  const target = win ?? (typeof window !== "undefined" ? window : undefined);
  if (!target) return false;
  if (target.isSecureContext === true) return true;
  const host = target.location?.hostname ?? "";
  return (
    target.location?.protocol === "https:" ||
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "[::1]"
  );
}

/**
 * Registrasi Service Worker `/sw.js` secara aman (no-op di SSR, Vitest,
 * atau origin HTTP non-localhost agar tidak memicu unhandled rejection).
 */
export async function registerPwaServiceWorkerSafely(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return null;
  }
  if (!("serviceWorker" in navigator) || !isSecureOriginForServiceWorker(window)) {
    return null;
  }
  try {
    return await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  } catch {
    return null;
  }
}

/**
 * Pasang listener `beforeinstallprompt` dan `appinstalled` secara aman di browser.
 * Mengembalikan fungsi cleanup untuk dilepas saat komponen unmount.
 */
export function subscribeInstallPrompt(
  onPromptChange: (event: BeforeInstallPromptEvent | null) => void,
  onInstalled?: () => void,
): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  const handleBeforeInstall = (evt: Event) => {
    evt.preventDefault();
    onPromptChange(evt as BeforeInstallPromptEvent);
  };

  const handleInstalled = () => {
    onPromptChange(null);
    onInstalled?.();
  };

  window.addEventListener("beforeinstallprompt", handleBeforeInstall);
  window.addEventListener("appinstalled", handleInstalled);

  return () => {
    window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
    window.removeEventListener("appinstalled", handleInstalled);
  };
}

export interface WebPushDiagnostics {
  serviceWorker: boolean;
  pushManager: boolean;
  notification: boolean;
  supported: boolean;
  permission: NotificationPermission | "unsupported";
  isIosSafari: boolean;
  isStandalone: boolean;
  needsIosHomeScreen: boolean;
}

/**
 * Ringkasan kesiapan Web Push perangkat ini (aman di SSR dan jsdom).
 */
export function getWebPushDiagnostics(win?: Window, userAgent?: string): WebPushDiagnostics {
  const target = win ?? (typeof window !== "undefined" ? window : undefined);
  const nav = target?.navigator;
  const serviceWorker = Boolean(nav && "serviceWorker" in nav);
  const pushManager = Boolean(target && "PushManager" in target);
  const notification = Boolean(target && "Notification" in target);
  const supported = serviceWorker && pushManager && notification;

  let permission: NotificationPermission | "unsupported" = "unsupported";
  if (notification && target) {
    try {
      const notifApi = (target as Window & { Notification?: typeof Notification }).Notification;
      permission = notifApi?.permission ?? "unsupported";
    } catch {
      permission = "unsupported";
    }
  }

  const isIosSafari = isIosSafariUserAgent(userAgent ?? nav?.userAgent ?? "");
  const isStandalone = isStandaloneDisplayMode(target);
  const needsIosHomeScreen = isIosSafari && !isStandalone;

  return {
    serviceWorker,
    pushManager,
    notification,
    supported,
    permission,
    isIosSafari,
    isStandalone,
    needsIosHomeScreen,
  };
}

/**
 * Deteksi Service Worker baru yang berstatus `waiting` agar pengguna HP dapat
 * memuat ulang versi terbaru ORION tanpa terjebak cache lama.
 */
export function subscribeServiceWorkerUpdate(
  onUpdateReady: (registration: ServiceWorkerRegistration) => void,
): () => void {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return () => {};
  }
  if (!("serviceWorker" in navigator) || !isSecureOriginForServiceWorker(window)) {
    return () => {};
  }

  let disposed = false;
  let trackedRegistration: ServiceWorkerRegistration | null = null;
  let trackedInstalling: ServiceWorker | null = null;

  const handleStateChange = () => {
    if (
      !disposed &&
      trackedInstalling?.state === "installed" &&
      navigator.serviceWorker.controller &&
      trackedRegistration
    ) {
      onUpdateReady(trackedRegistration);
    }
  };

  const handleUpdateFound = () => {
    if (!trackedRegistration) return;
    if (trackedInstalling) {
      trackedInstalling.removeEventListener("statechange", handleStateChange);
    }
    trackedInstalling = trackedRegistration.installing;
    if (trackedInstalling) {
      trackedInstalling.addEventListener("statechange", handleStateChange);
    }
  };

  void navigator.serviceWorker
    .getRegistration("/")
    .then((reg) => {
      if (disposed || !reg) return;
      trackedRegistration = reg;
      if (reg.waiting && navigator.serviceWorker.controller) {
        onUpdateReady(reg);
      }
      reg.addEventListener("updatefound", handleUpdateFound);
    })
    .catch(() => {
      // Abaikan error saat environment memblokir akses service worker
    });

  return () => {
    disposed = true;
    trackedInstalling?.removeEventListener("statechange", handleStateChange);
    trackedRegistration?.removeEventListener("updatefound", handleUpdateFound);
  };
}

export type WebPushGuidePlatform = "android" | "ios" | "desktop-edge" | "desktop-chrome";

export const WEB_PUSH_GUIDE_DISMISSED_KEY = "orion_web_push_guide_dismissed";

/**
 * Deteksi platform panduan Web Push agar tab yang paling relevan otomatis terpilih.
 */
export function detectWebPushGuidePlatform(userAgent?: string): WebPushGuidePlatform {
  const ua = userAgent ?? (typeof navigator !== "undefined" ? navigator.userAgent : "");
  if (/iPad|iPhone|iPod/i.test(ua)) return "ios";
  if (/Android/i.test(ua)) return "android";
  if (/Edg\//i.test(ua)) return "desktop-edge";
  return "desktop-chrome";
}

export function isWebPushGuideDismissed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(WEB_PUSH_GUIDE_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function setWebPushGuideDismissed(dismissed: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (dismissed) {
      window.localStorage.setItem(WEB_PUSH_GUIDE_DISMISSED_KEY, "1");
    } else {
      window.localStorage.removeItem(WEB_PUSH_GUIDE_DISMISSED_KEY);
    }
  } catch {
    // Abaikan error storage pada mode privat / terkunci
  }
}

/**
 * Aktifkan Service Worker baru yang sedang menunggu lalu muat ulang halaman.
 */
export function activateWaitingServiceWorker(registration: ServiceWorkerRegistration): void {
  const waiting = registration.waiting;
  if (!waiting) {
    if (typeof window !== "undefined") {
      window.location.reload();
    }
    return;
  }

  if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    let reloaded = false;
    navigator.serviceWorker.addEventListener(
      "controllerchange",
      () => {
        if (reloaded) return;
        reloaded = true;
        window.location.reload();
      },
      { once: true },
    );
  }

  waiting.postMessage({ type: "SKIP_WAITING" });
}
