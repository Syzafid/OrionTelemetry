import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { AuthContext, type AuthContextValue } from "@/context/auth-store";
import { TelemetryProvider, useTelemetry } from "@/context/TelemetryContext";
import { WebPushDeviceGuideModal } from "@/components/shared/WebPushDeviceGuideModal";
import { NotificationSettingsPanel } from "@/components/shared/NotificationSettingsPanel";
import * as notificationsLib from "@/lib/notifications";
import {
  WEB_PUSH_GUIDE_DISMISSED_KEY,
  detectWebPushGuidePlatform,
  isWebPushGuideDismissed,
  setWebPushGuideDismissed,
} from "@/lib/pwa-install";

function makeValidVapidKey(): string {
  const bytes = new Uint8Array(65);
  bytes[0] = 0x04;
  for (let i = 1; i < bytes.length; i += 1) {
    bytes[i] = (i * 11 + 5) & 0xff;
  }
  return btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

const VALID_VAPID = makeValidVapidKey();

function makeAuth(): AuthContextValue {
  return {
    token: "tok-guide",
    user: {
      id: 1,
      name: "Admin SMR",
      email: "admin.smraja@orion.local",
      role: "BRANCH_ADMIN",
      branch_id: 1,
      is_active: true,
      branch: { id: 1, code: "DIPO-SMR", name: "Mitsubishi DIPO SM Raja", city: "Medan" },
    },
    permissions: { "fleet.view": true, "node.config.manage": true },
    branches: [{ id: 1, code: "DIPO-SMR", name: "Mitsubishi DIPO SM Raja", city: "Medan" }],
    activeBranchId: 1,
    apiBase: "https://api.oriontelemetry.tech/api/v1",
    authRequired: true,
    isAuthenticated: true,
    isLoading: false,
    branchVersion: 0,
    login: async () => ({ ok: true }),
    logout: async () => {},
    refreshSession: async () => {},
    setActiveBranchId: () => {},
    setApiBaseOverride: () => {},
    hasPermission: () => true,
    getAuthHeaders: (extra) => ({
      Authorization: "Bearer tok-guide",
      Accept: "application/json",
      ...(extra ?? {}),
    }),
    clearSessionOnUnauthorized: () => {},
  };
}

function LiveBoot({ children }: { children: React.ReactNode }) {
  const { setApiUrl, setDataSource } = useTelemetry();
  useEffect(() => {
    setApiUrl("https://api.oriontelemetry.tech/api/v1/fleet/live");
    setDataSource("LIVE_API");
  }, [setApiUrl, setDataSource]);
  return <>{children}</>;
}

describe("WebPushDeviceGuideModal", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("detects all 4 platforms accurately", () => {
    expect(
      detectWebPushGuidePlatform(
        "Mozilla/5.0 (Linux; Android 14; 23127PN0CG) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36",
      ),
    ).toBe("android");
    expect(
      detectWebPushGuidePlatform(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1",
      ),
    ).toBe("ios");
    expect(
      detectWebPushGuidePlatform(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0",
      ),
    ).toBe("desktop-edge");
    expect(
      detectWebPushGuidePlatform(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
      ),
    ).toBe("desktop-chrome");
  });

  it("switches tabs, copies desktop settings URL, persists dismiss checkbox, and closes on Escape", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    const onClose = vi.fn();
    render(<WebPushDeviceGuideModal open={true} onClose={onClose} initialPlatform="android" />);

    expect(screen.getByRole("tab", { name: "Android" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText(/Unrestricted/)).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "Edge Desktop" }));
    expect(screen.getByText("edge://settings/system")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Salin" }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith("edge://settings/system");
      expect(screen.getByRole("button", { name: "Tersalin" })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("tab", { name: "Chrome Desktop" }));
    expect(screen.getByText("chrome://settings/system")).toBeTruthy();

    const checkbox = screen.getByLabelText("Jangan tampilkan otomatis lagi di perangkat ini");
    fireEvent.click(checkbox);
    expect(window.localStorage.getItem(WEB_PUSH_GUIDE_DISMISSED_KEY)).toBe("1");
    expect(isWebPushGuideDismissed()).toBe(true);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByLabelText("Tutup area luar panduan notifikasi"));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("auto-opens after successful Web Push activation, respects dismissed flag, and reopens manually", async () => {
    const origNav = navigator;
    Object.defineProperty(window, "Notification", {
      value: { permission: "granted", requestPermission: vi.fn().mockResolvedValue("granted") },
      configurable: true,
    });
    Object.defineProperty(window, "PushManager", {
      value: function PushManager() {},
      configurable: true,
    });
    Object.defineProperty(origNav, "serviceWorker", {
      value: {
        register: vi.fn(),
        ready: Promise.resolve({}),
        getRegistration: vi.fn(),
      },
      configurable: true,
    });

    vi.spyOn(notificationsLib, "subscribeCurrentBrowserPush").mockResolvedValue({
      endpoint: "https://fcm.googleapis.com/fcm/send/fake-device",
      keys: { p256dh: "p", auth: "a" },
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/notifications/config")) {
        return new Response(
          JSON.stringify({
            alerts_enabled: true,
            web_push_enabled: true,
            telegram_enabled: false,
            telegram_bot_username: "",
            vapid_public_key: VALID_VAPID,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/notifications/subscriptions") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            subscription: {
              id: 99,
              branch_id: 1,
              user_id: 1,
              channel: "WEB_PUSH",
              target_address: "https://fcm.googleapis.com/fcm/send/fake-device",
              metadata_json: { device_label: "Chrome Desktop" },
              notify_movement: true,
              notify_critical: true,
              notify_dtc: true,
              is_active: true,
            },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/notifications/subscriptions")) {
        return new Response(JSON.stringify({ subscriptions: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/notifications/logs")) {
        return new Response(JSON.stringify({ data: [], current_page: 1, last_page: 1, total: 0 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ status: "OK", units: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    setWebPushGuideDismissed(false);

    const { unmount } = render(
      <AuthContext.Provider value={makeAuth()}>
        <TelemetryProvider>
          <LiveBoot>
            <NotificationSettingsPanel variant="gcui" />
          </LiveBoot>
        </TelemetryProvider>
      </AuthContext.Provider>,
    );

    const enableBtn = await screen.findByRole("button", {
      name: "Aktifkan Notifikasi Perangkat Ini",
    });
    fireEvent.click(enableBtn);

    expect(await screen.findByRole("dialog")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Jangan tampilkan otomatis lagi di perangkat ini"));
    fireEvent.click(screen.getByRole("button", { name: "Mengerti, Tutup" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    // Reopen manually even after dismissed flag is set
    fireEvent.click(screen.getByRole("button", { name: "Panduan Agar Notifikasi Tetap Aktif" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mengerti, Tutup" }));
    unmount();

    // Remount and activate again -> should NOT auto-open
    render(
      <AuthContext.Provider value={makeAuth()}>
        <TelemetryProvider>
          <LiveBoot>
            <NotificationSettingsPanel variant="classic" />
          </LiveBoot>
        </TelemetryProvider>
      </AuthContext.Provider>,
    );

    fireEvent.click(
      await screen.findByRole("button", { name: "Aktifkan Notifikasi Perangkat Ini" }),
    );
    await waitFor(() => {
      expect(notificationsLib.subscribeCurrentBrowserPush).toHaveBeenCalledTimes(2);
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
