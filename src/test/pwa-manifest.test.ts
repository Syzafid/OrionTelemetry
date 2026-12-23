import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  getWebPushDiagnostics,
  isIosSafariUserAgent,
  isSecureOriginForServiceWorker,
  isStandaloneDisplayMode,
  registerPwaServiceWorkerSafely,
  subscribeInstallPrompt,
  subscribeServiceWorkerUpdate,
} from "@/lib/pwa-install";

interface ManifestIcon {
  src: string;
  sizes: string;
  type: string;
  purpose?: string;
}

interface WebManifest {
  id: string;
  name: string;
  short_name: string;
  description: string;
  start_url: string;
  scope: string;
  display: string;
  orientation: string;
  background_color: string;
  theme_color: string;
  icons: ManifestIcon[];
}

function readPngDimensions(filePath: string): { width: number; height: number; validSig: boolean } {
  const buf = readFileSync(filePath);
  const sig = buf.subarray(0, 8);
  const validSig =
    sig[0] === 0x89 &&
    sig[1] === 0x50 &&
    sig[2] === 0x4e &&
    sig[3] === 0x47 &&
    sig[4] === 0x0d &&
    sig[5] === 0x0a &&
    sig[6] === 0x1a &&
    sig[7] === 0x0a;
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return { width, height, validSig };
}

describe("PWA manifest and icon integrity", () => {
  const publicDir = path.resolve(process.cwd(), "public");
  const manifestPath = path.join(publicDir, "manifest.webmanifest");

  it("contains valid JSON, standalone display, scope, start_url, and existing PNG icons", () => {
    expect(existsSync(manifestPath)).toBe(true);
    const raw = readFileSync(manifestPath, "utf8");
    const manifest = JSON.parse(raw) as WebManifest;

    expect(manifest.id).toBe("/");
    expect(manifest.name).toBe("ORION Telemetry Console");
    expect(manifest.short_name).toBe("ORION");
    expect(manifest.start_url).toBe("/gcui/dashboard?source=pwa");
    expect(manifest.scope).toBe("/");
    expect(manifest.display).toBe("standalone");
    expect(manifest.orientation).toBe("any");
    expect(manifest.background_color).toMatch(/^#[0-9A-Fa-f]{6}$/);
    expect(manifest.theme_color).toMatch(/^#[0-9A-Fa-f]{6}$/);

    const purposes = manifest.icons.map((i) => `${i.sizes}:${i.purpose}`);
    expect(purposes).toContain("192x192:any");
    expect(purposes).toContain("512x512:any");
    expect(purposes).toContain("512x512:maskable");

    for (const icon of manifest.icons) {
      const relative = icon.src.replace(/^\/+/, "");
      const iconPath = path.join(publicDir, relative);
      expect(existsSync(iconPath), `Missing icon: ${icon.src}`).toBe(true);
      const dims = readPngDimensions(iconPath);
      expect(dims.validSig, `Invalid PNG header: ${icon.src}`).toBe(true);
      expect(`${dims.width}x${dims.height}`).toBe(icon.sizes);
    }

    const appleIconPath = path.join(publicDir, "icons", "apple-touch-icon.png");
    expect(existsSync(appleIconPath)).toBe(true);
    const appleDims = readPngDimensions(appleIconPath);
    expect(appleDims.validSig).toBe(true);
    expect(appleDims.width).toBe(180);
    expect(appleDims.height).toBe(180);
  });
});

describe("pwa-install pure helpers", () => {
  it("safely returns false in jsdom when beforeinstallprompt and matchMedia standalone are absent", async () => {
    expect(isStandaloneDisplayMode()).toBe(false);
    const cleanup = subscribeInstallPrompt(vi.fn());
    expect(typeof cleanup).toBe("function");
    cleanup();
    const reg = await registerPwaServiceWorkerSafely();
    expect(reg).toBeNull();
  });

  it("detects standalone mode via matchMedia or navigator.standalone", () => {
    const fakeMatch = {
      matchMedia: () => ({ matches: true }),
      navigator: {},
    } as unknown as Window;
    expect(isStandaloneDisplayMode(fakeMatch)).toBe(true);

    const fakeIosStandalone = {
      matchMedia: () => ({ matches: false }),
      navigator: { standalone: true },
    } as unknown as Window;
    expect(isStandaloneDisplayMode(fakeIosStandalone)).toBe(true);
  });

  it("detects iOS Safari accurately and ignores Chrome/Firefox/Edge on iOS", () => {
    expect(
      isIosSafariUserAgent(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
      ),
    ).toBe(true);
    expect(
      isIosSafariUserAgent(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/123.0.0.0 Mobile/15E148 Safari/604.1",
      ),
    ).toBe(false);
    expect(
      isIosSafariUserAgent(
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Mobile Safari/537.36",
      ),
    ).toBe(false);
  });

  it("allows service worker registration only on HTTPS or localhost origins", () => {
    expect(
      isSecureOriginForServiceWorker({
        isSecureContext: false,
        location: { protocol: "http:", hostname: "localhost" },
      } as unknown as Window),
    ).toBe(true);
    expect(
      isSecureOriginForServiceWorker({
        isSecureContext: true,
        location: { protocol: "https:", hostname: "www.oriontelemetry.tech" },
      } as unknown as Window),
    ).toBe(true);
    expect(
      isSecureOriginForServiceWorker({
        isSecureContext: false,
        location: { protocol: "http:", hostname: "192.168.1.25" },
      } as unknown as Window),
    ).toBe(false);
  });

  it("reports Web Push diagnostics and iOS Home Screen guidance accurately", () => {
    const iosUa =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
    const iosDiag = getWebPushDiagnostics(
      {
        matchMedia: () => ({ matches: false }),
        navigator: { userAgent: iosUa, standalone: false },
      } as unknown as Window,
      iosUa,
    );
    expect(iosDiag.isIosSafari).toBe(true);
    expect(iosDiag.isStandalone).toBe(false);
    expect(iosDiag.needsIosHomeScreen).toBe(true);
    expect(iosDiag.supported).toBe(false);

    const cleanup = subscribeServiceWorkerUpdate(vi.fn());
    expect(typeof cleanup).toBe("function");
    cleanup();
  });

  it("keeps public/sw.js free of API caching and handles SKIP_WAITING + icon-192", () => {
    const swPath = path.resolve(process.cwd(), "public", "sw.js");
    const sw = readFileSync(swPath, "utf8");
    expect(sw).toContain("SKIP_WAITING");
    expect(sw).toContain("/icons/icon-192.png");
    expect(sw).toContain("renotify: true");
    expect(sw).not.toContain("respondWith(");
    expect(sw).not.toContain("caches.open(");
  });
});
