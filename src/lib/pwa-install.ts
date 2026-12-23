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
