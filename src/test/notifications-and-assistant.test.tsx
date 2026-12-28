import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AuthContext, type AuthContextValue } from "@/context/auth-store";
import { TelemetryProvider, useTelemetry } from "@/context/TelemetryContext";
import {
  VAPID_INVALID_ERROR_MESSAGE,
  decodeVapidPublicKey,
  detectBrowserDeviceLabel,
  fetchNotificationConfig,
  formatWhatsAppDriverLabel,
  getSubscriptionDeviceLabel,
  isValidVapidPublicKey,
  isValidWhatsAppTargetInput,
  isWebPushSupported,
  urlBase64ToUint8Array,
} from "@/lib/notifications";

function makeValidVapidPublicKeyBase64Url(): string {
  const bytes = new Uint8Array(65);
  bytes[0] = 0x04;
  for (let i = 1; i < bytes.length; i += 1) {
    bytes[i] = (i * 7 + 13) & 0xff;
  }
  const binary = Array.from(bytes, (b) => String.fromCharCode(b)).join("");
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const VALID_VAPID_TEST_KEY = makeValidVapidPublicKeyBase64Url();
import {
  fetchAssistantStatus,
  formatAssistantSourceBadge,
  sendAssistantMessage,
} from "@/lib/assistant";
import { NotificationSettingsPanel } from "@/components/shared/NotificationSettingsPanel";
import { OrionAssistantDrawer } from "@/components/shared/OrionAssistantDrawer";
import { useEffect } from "react";

function makeAuthValue(overrides?: Partial<AuthContextValue>): AuthContextValue {
  return {
    token: "tok-test",
    user: {
      id: 1,
      name: "Admin Medan",
      email: "admin.mdn@orion.local",
      role: "BRANCH_ADMIN",
      branch_id: 1,
      is_active: true,
      branch: { id: 1, code: "DIPO-MDN", name: "Mitsubishi DIPO Medan", city: "Medan" },
    },
    permissions: {
      "fleet.view": true,
      "node.config.manage": true,
    },
    branches: [{ id: 1, code: "DIPO-MDN", name: "Mitsubishi DIPO Medan", city: "Medan" }],
    activeBranchId: 1,
    apiBase: "http://localhost:8080/api/v1",
    authRequired: true,
    isAuthenticated: true,
    isLoading: false,
    branchVersion: 0,
    login: async () => ({ ok: true }),
    logout: async () => {},
    refreshSession: async () => {},
    setActiveBranchId: () => {},
    setApiBaseOverride: () => {},
    hasPermission: (key) =>
      Boolean((overrides?.permissions ?? { "fleet.view": true, "node.config.manage": true })[key]),
    getAuthHeaders: (extra) => ({
      Authorization: "Bearer tok-test",
      Accept: "application/json",
      ...(extra ?? {}),
    }),
    clearSessionOnUnauthorized: () => {},
    ...overrides,
  };
}

function LiveModeBoot({ children }: { children: React.ReactNode }) {
  const { setApiUrl, setDataSource } = useTelemetry();
  useEffect(() => {
    setApiUrl("http://localhost:8080/api/v1/fleet/live");
    setDataSource("LIVE_API");
  }, [setApiUrl, setDataSource]);
  return <>{children}</>;
}

describe("notifications pure helpers", () => {
  it("converts base64url VAPID public key to Uint8Array and checks browser support safely", () => {
    const bytes = urlBase64ToUint8Array("SGVsbG8");
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(Array.from(bytes)).toEqual([72, 101, 108, 108, 111]);
    expect(typeof isWebPushSupported()).toBe("boolean");
  });

  it("validates 65-byte P-256 VAPID keys, strips quotes/whitespace, and rejects malformed inputs without raw atob errors", () => {
    const decoded = decodeVapidPublicKey(VALID_VAPID_TEST_KEY);
    expect(decoded.length).toBe(65);
    expect(decoded[0]).toBe(0x04);
    expect(isValidVapidPublicKey(VALID_VAPID_TEST_KEY)).toBe(true);

    // Wrapped quotes, CR/LF, spaces, and optional padding '=' are handled safely
    const mid = Math.floor(VALID_VAPID_TEST_KEY.length / 2);
    const dirtyValid = `  "${VALID_VAPID_TEST_KEY.slice(0, mid)}\r\n ${VALID_VAPID_TEST_KEY.slice(mid)}="  `;
    expect(isValidVapidPublicKey(dirtyValid)).toBe(true);
    expect(Array.from(decodeVapidPublicKey(dirtyValid))).toEqual(Array.from(decoded));

    // Empty / whitespace / PEM / corrupted Base64URL / wrong length / wrong prefix
    const wrongPrefixBytes = new Uint8Array(65);
    wrongPrefixBytes[0] = 0x02;
    const wrongPrefixKey = btoa(
      Array.from(wrongPrefixBytes, (b) => String.fromCharCode(b)).join(""),
    )
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");

    for (const bad of [
      "",
      "   \n\t  ",
      "-----BEGIN PUBLIC KEY-----\nMFkwEwYHKoZIzj0CAQ==\n-----END PUBLIC KEY-----",
      "not!valid@base64#key",
      "abcde", // length % 4 === 1
      "SGVsbG8", // valid base64url but only 5 bytes
      wrongPrefixKey, // 65 bytes but does not start with 0x04
    ]) {
      expect(isValidVapidPublicKey(bad)).toBe(false);
      expect(() => decodeVapidPublicKey(bad)).toThrowError(VAPID_INVALID_ERROR_MESSAGE);
    }

    // Raw urlBase64ToUint8Array also throws friendly message rather than DOMException
    expect(() => urlBase64ToUint8Array("abcde")).toThrow(/Base64URL tidak valid/i);
    expect(() => urlBase64ToUint8Array("invalid***")).toThrow(/Base64URL tidak valid/i);
  });

  it("handles incomplete or HTML responses safely in fetchNotificationConfig", async () => {
    const htmlSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("<html><body>Error</body></html>", {
        status: 200,
        headers: { "Content-Type": "text/html" },
      }),
    );
    expect(await fetchNotificationConfig("http://localhost:8080/api/v1", {})).toBeNull();

    htmlSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          alerts_enabled: true,
          web_push_enabled: true,
          vapid_public_key: "CORRUPTED_KEY!!!",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const parsed = await fetchNotificationConfig("http://localhost:8080/api/v1", {});
    expect(parsed?.web_push_enabled).toBe(false);
    expect(parsed?.vapid_public_key).toBe("");
    expect(parsed?.web_push_config_error).toBe(VAPID_INVALID_ERROR_MESSAGE);
    htmlSpy.mockRestore();
  });

  it("formats WhatsApp driver labels and validates targets by driver", () => {
    expect(formatWhatsAppDriverLabel("fonnte")).toBe("FONNTE");
    expect(formatWhatsAppDriverLabel("waha")).toBe("WAHA");
    expect(formatWhatsAppDriverLabel("meta_cloud")).toBe("META CLOUD");
    expect(isValidWhatsAppTargetInput("081234567890", "fonnte")).toBe(true);
    expect(isValidWhatsAppTargetInput("1203630123456@g.us", "waha")).toBe(true);
    expect(isValidWhatsAppTargetInput("1203630123456@g.us", "meta_cloud")).toBe(false);
    expect(isValidWhatsAppTargetInput("+6281234567890", "meta_cloud")).toBe(true);
  });

  it("detects readable device labels and hides full push endpoints", () => {
    expect(
      detectBrowserDeviceLabel(
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36",
        false,
      ),
    ).toBe("Chrome Android");
    expect(
      detectBrowserDeviceLabel(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1",
        true,
      ),
    ).toBe("Safari iOS PWA");
    expect(
      detectBrowserDeviceLabel(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0",
        false,
      ),
    ).toBe("Edge Windows");

    expect(
      getSubscriptionDeviceLabel({
        target_address: "https://fcm.googleapis.com/fcm/send/secret-endpoint",
        metadata_json: { device_label: "Chrome Android Utama" },
      }),
    ).toBe("Chrome Android Utama");
    expect(
      getSubscriptionDeviceLabel({
        target_address: "https://web.push.apple.com/secret-token",
        metadata_json: null,
      }),
    ).toBe("Safari iOS (Apple Push)");
  });
});

describe("NotificationSettingsPanel RBAC", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/notifications/config")) {
        return new Response(
          JSON.stringify({
            alerts_enabled: true,
            web_push_enabled: true,
            telegram_enabled: true,
            telegram_bot_username: "orion_test_bot",
            vapid_public_key: VALID_VAPID_TEST_KEY,
            whatsapp: {
              enabled: true,
              driver: "waha",
              configured: true,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/notifications/subscriptions")) {
        return new Response(JSON.stringify({ subscriptions: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/notifications/logs")) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 1,
                branch_id: 1,
                unit_id: "MITSUBISHI-STOCK-01",
                subscription_id: 10,
                channel: "WHATSAPP",
                event_type: "CRITICAL_BATTERY",
                dedup_key: "wa:1",
                payload_summary: "Aki 11.40 V",
                status: "SENT",
                http_code: 200,
                error_msg: null,
                sent_at: "2026-12-23 10:00:00",
                created_at: "2026-12-23 10:00:00",
              },
            ],
            current_page: 1,
            last_page: 1,
            total: 1,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ status: "OK", units: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
  });

  it("shows Telegram, WhatsApp form, driver badge, and delivery logs for BRANCH_ADMIN", async () => {
    render(
      <AuthContext.Provider value={makeAuthValue()}>
        <TelemetryProvider>
          <LiveModeBoot>
            <NotificationSettingsPanel variant="gcui" />
          </LiveModeBoot>
        </TelemetryProvider>
      </AuthContext.Provider>,
    );

    expect(await screen.findByText("Web Push Perangkat Ini")).toBeTruthy();
    expect(screen.getByText("Grup & Chat Telegram Cabang")).toBeTruthy();
    expect(screen.getByText("Notifikasi WhatsApp")).toBeTruthy();
    expect(screen.getByText("Riwayat Pengiriman Notifikasi")).toBeTruthy();
    expect(await screen.findByText("@orion_test_bot")).toBeTruthy();
    expect(screen.getAllByText("WAHA").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("button", { name: "Kirim Tes WhatsApp" })).toBeTruthy();

    const channelFilter = screen.getByLabelText("Filter kanal log notifikasi");
    expect(channelFilter.textContent).toContain("WHATSAPP");
    expect(screen.getAllByText("WHATSAPP").length).toBeGreaterThanOrEqual(1);
  });

  it("hides Telegram, WhatsApp management, and delivery logs for SERVICE_TECH", async () => {
    const techAuth = makeAuthValue({
      user: {
        id: 2,
        name: "Teknisi Medan",
        email: "tech.mdn@orion.local",
        role: "SERVICE_TECH",
        branch_id: 1,
        is_active: true,
        branch: { id: 1, code: "DIPO-MDN", name: "Mitsubishi DIPO Medan", city: "Medan" },
      },
      permissions: { "fleet.view": true, "node.config.manage": false },
    });

    render(
      <AuthContext.Provider value={techAuth}>
        <TelemetryProvider>
          <LiveModeBoot>
            <NotificationSettingsPanel variant="classic" />
          </LiveModeBoot>
        </TelemetryProvider>
      </AuthContext.Provider>,
    );

    expect(await screen.findByText("Web Push Perangkat Ini")).toBeTruthy();
    expect(screen.queryByText("Grup & Chat Telegram Cabang")).toBeNull();
    expect(screen.queryByText("Notifikasi WhatsApp")).toBeNull();
    expect(screen.queryByText("Riwayat Pengiriman Notifikasi")).toBeNull();
  });

  it("submits a new WhatsApp recipient from the form", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/notifications/config")) {
        return new Response(
          JSON.stringify({
            alerts_enabled: true,
            web_push_enabled: false,
            telegram_enabled: false,
            telegram_bot_username: "",
            vapid_public_key: "",
            whatsapp: { enabled: true, driver: "fonnte", configured: true },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/notifications/subscriptions") && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        return new Response(
          JSON.stringify({
            subscription: {
              id: 77,
              branch_id: 1,
              user_id: null,
              channel: body["channel"],
              target_address: body["target_address"],
              metadata_json: body["metadata_json"],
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

    render(
      <AuthContext.Provider value={makeAuthValue()}>
        <TelemetryProvider>
          <LiveModeBoot>
            <NotificationSettingsPanel variant="gcui" />
          </LiveModeBoot>
        </TelemetryProvider>
      </AuthContext.Provider>,
    );

    const targetInput = await screen.findByLabelText("Nomor WA / ID Grup");
    const labelInput = screen.getByLabelText("Label Penerima");
    fireEvent.change(targetInput, { target: { value: "081234567890" } });
    fireEvent.change(labelInput, { target: { value: "PIC PDI" } });
    fireEvent.click(screen.getByRole("button", { name: "Tambah WhatsApp" }));

    await waitFor(() => {
      const postCall = fetchSpy.mock.calls.find(
        ([url, init]) =>
          String(url).includes("/notifications/subscriptions") && init?.method === "POST",
      );
      expect(postCall).toBeTruthy();
      const sent = JSON.parse(String(postCall?.[1]?.body)) as {
        channel: string;
        target_address: string;
        metadata_json?: { label?: string };
      };
      expect(sent.channel).toBe("WHATSAPP");
      expect(sent.target_address).toBe("081234567890");
      expect(sent.metadata_json?.label).toBe("PIC PDI");
    });
  });

  it("renders readable device labels without full endpoint URLs and broadcasts test push to all devices", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/notifications/config")) {
        return new Response(
          JSON.stringify({
            alerts_enabled: true,
            web_push_enabled: true,
            telegram_enabled: false,
            telegram_bot_username: "",
            vapid_public_key: VALID_VAPID_TEST_KEY,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/notifications/subscriptions")) {
        return new Response(
          JSON.stringify({
            subscriptions: [
              {
                id: 11,
                branch_id: 1,
                user_id: 1,
                channel: "WEB_PUSH",
                target_address: "https://fcm.googleapis.com/fcm/send/secret-desktop-id",
                metadata_json: { device_label: "Edge Windows" },
                notify_movement: true,
                notify_critical: true,
                notify_dtc: true,
                is_active: true,
              },
              {
                id: 12,
                branch_id: 1,
                user_id: 1,
                channel: "WEB_PUSH",
                target_address: "https://web.push.apple.com/secret-iphone-id",
                metadata_json: { device_label: "Safari iOS PWA" },
                notify_movement: true,
                notify_critical: true,
                notify_dtc: true,
                is_active: true,
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/notifications/test") && init?.method === "POST") {
        return new Response(JSON.stringify({ status: "queued", queued: 2, log_ids: [1, 2] }), {
          status: 202,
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

    render(
      <AuthContext.Provider value={makeAuthValue()}>
        <TelemetryProvider>
          <LiveModeBoot>
            <NotificationSettingsPanel variant="gcui" />
          </LiveModeBoot>
        </TelemetryProvider>
      </AuthContext.Provider>,
    );

    expect(await screen.findByText("Edge Windows")).toBeTruthy();
    expect(screen.getByText("Safari iOS PWA")).toBeTruthy();
    expect(screen.queryByText(/secret-desktop-id/)).toBeNull();
    expect(screen.queryByText(/secret-iphone-id/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Kirim Uji ke Semua Perangkat" }));
    await waitFor(() => {
      const broadcastCall = fetchSpy.mock.calls.find(
        ([url, init]) => String(url).includes("/notifications/test") && init?.method === "POST",
      );
      expect(broadcastCall).toBeTruthy();
      expect(JSON.parse(String(broadcastCall?.[1]?.body))).toEqual({ channel: "WEB_PUSH" });
    });
  });
});

describe("OrionAssistantDrawer interactions", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders branch badge, clicks quick prompt, sends message, and displays answer", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/assistant/status")) {
        return new Response(
          JSON.stringify({
            enabled: true,
            provider_configured: "gemini",
            model: "gemini-2.5-flash-lite",
            suggested_prompts: ["Mobil mana saja yang sedang di luar yard?"],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/assistant/chat")) {
        return new Response(
          JSON.stringify({
            answer: "1 unit berada di luar yard: MITSUBISHI-MDN-01 (Bay A-01).",
            provider: "gemini",
            tools_used: ["get_units_outside_yard"],
            branch_scope: "DIPO-MDN (Mitsubishi DIPO Medan)",
            generated_at: "2026-12-22 10:15:00",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ status: "OK", units: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    render(
      <AuthContext.Provider value={makeAuthValue()}>
        <TelemetryProvider>
          <LiveModeBoot>
            <OrionAssistantDrawer open={true} onOpenChange={vi.fn()} variant="gcui" />
          </LiveModeBoot>
        </TelemetryProvider>
      </AuthContext.Provider>,
    );

    expect(screen.getByText(/Cabang: Mitsubishi DIPO Medan/)).toBeTruthy();
    const promptBtn = await screen.findByRole("button", {
      name: "Mobil mana saja yang sedang di luar yard?",
    });
    fireEvent.click(promptBtn);

    await waitFor(() => {
      expect(
        screen.getByText("1 unit berada di luar yard: MITSUBISHI-MDN-01 (Bay A-01)."),
      ).toBeTruthy();
    });
    expect(screen.getByText("Sumber: Data Live Cabang")).toBeTruthy();
    expect(screen.getAllByText("Gemini Live").length).toBeGreaterThanOrEqual(1);
  });

  it("displays Groq Live fallback badge, fallback reason, and handles disabled / non-JSON responses safely", async () => {
    expect(formatAssistantSourceBadge({ provider: "gemini", mode: "live" }).label).toBe(
      "Gemini Live",
    );
    expect(
      formatAssistantSourceBadge({ provider: "groq", mode: "live", is_fallback: true }).label,
    ).toBe("Groq Live");
    expect(formatAssistantSourceBadge({ provider: "disabled", mode: "fallback" }).label).toBe(
      "Fallback Lokal",
    );

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("<html><body>Bad Gateway</body></html>", {
        status: 200,
        headers: { "Content-Type": "text/html" },
      }),
    );
    expect(await fetchAssistantStatus("http://localhost:8080/api/v1", {})).toBeNull();

    fetchSpy.mockResolvedValueOnce(
      new Response("<html><body>Error</body></html>", {
        status: 200,
        headers: { "Content-Type": "text/html" },
      }),
    );
    const badChat = await sendAssistantMessage("http://localhost:8080/api/v1", {}, "Tes DTC", []);
    expect(badChat.ok).toBe(false);
    if (!badChat.ok) {
      expect(badChat.message).toContain("JSON");
    }

    fetchSpy.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/assistant/status")) {
        return new Response(
          JSON.stringify({
            enabled: false,
            provider_configured: "none",
            model: "",
            config_reason: "API key Gemini atau Groq belum dikonfigurasi pada server.",
            suggested_prompts: [
              "Ringkas kondisi armada cabang saat ini",
              "Analisis DTC aktif dan data freeze-frame terbaru",
              "Prioritaskan unit dengan tegangan aki rendah",
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/assistant/chat")) {
        return new Response(
          JSON.stringify({
            answer: "Cadangan Groq: 1 DTC P0300 aktif di MITSUBISHI-MDN-01.",
            provider: "groq",
            model: "openai/gpt-oss-120b",
            mode: "live",
            is_fallback: true,
            fallback_reason: "Gemini sedang terkena batas kuota/rate limit (HTTP 429).",
            tools_used: ["get_active_dtc_events"],
            branch_scope: "DIPO-MDN",
            generated_at: "2026-12-24 02:10:00",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ status: "OK", units: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    render(
      <AuthContext.Provider value={makeAuthValue()}>
        <TelemetryProvider>
          <LiveModeBoot>
            <OrionAssistantDrawer open={true} onOpenChange={vi.fn()} variant="classic" />
          </LiveModeBoot>
        </TelemetryProvider>
      </AuthContext.Provider>,
    );

    expect(
      await screen.findByText(/API key Gemini atau Groq belum dikonfigurasi pada server/),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Analisis DTC aktif dan data freeze-frame terbaru" }),
    );

    await waitFor(() => {
      expect(
        screen.getByText("Cadangan Groq: 1 DTC P0300 aktif di MITSUBISHI-MDN-01."),
      ).toBeTruthy();
    });
    expect(screen.getByText("Groq Live")).toBeTruthy();
    expect(screen.getByText(/HTTP 429/)).toBeTruthy();

    // Tombol Reset Chat muncul setelah ada pesan dan membersihkan riwayat
    const resetBtn = screen.getByRole("button", { name: "Bersihkan percakapan" });
    fireEvent.click(resetBtn);
    await waitFor(() => {
      expect(
        screen.queryByText("Cadangan Groq: 1 DTC P0300 aktif di MITSUBISHI-MDN-01."),
      ).toBeNull();
    });
    expect(screen.queryByRole("button", { name: "Bersihkan percakapan" })).toBeNull();
  });

  it("closes OrionAssistantDrawer on Escape key and marks scrim button type=button", () => {
    const onOpenChange = vi.fn();
    render(
      <AuthContext.Provider value={makeAuthValue()}>
        <TelemetryProvider>
          <OrionAssistantDrawer open={true} onOpenChange={onOpenChange} variant="gcui" />
        </TelemetryProvider>
      </AuthContext.Provider>,
    );

    const scrim = screen.getByRole("button", { name: "Tutup area luar Asisten AI" });
    expect(scrim.getAttribute("type")).toBe("button");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("ignores stale in-flight AI responses after user clicks Bersihkan percakapan", async () => {
    let resolveChat!: (value: Response) => void;
    const deferredChat = new Promise<Response>((resolve) => {
      resolveChat = resolve;
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/assistant/status")) {
        return new Response(
          JSON.stringify({
            enabled: true,
            provider_configured: "gemini",
            model: "gemini-2.5-flash-lite",
            config_reason: null,
            suggested_prompts: ["Ringkas kondisi armada cabang saat ini"],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/assistant/chat")) {
        return deferredChat;
      }
      return new Response(JSON.stringify({ status: "OK", units: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    render(
      <AuthContext.Provider value={makeAuthValue()}>
        <TelemetryProvider>
          <LiveModeBoot>
            <OrionAssistantDrawer open={true} onOpenChange={vi.fn()} variant="gcui" />
          </LiveModeBoot>
        </TelemetryProvider>
      </AuthContext.Provider>,
    );

    const promptBtn = await screen.findByRole("button", {
      name: "Ringkas kondisi armada cabang saat ini",
    });
    fireEvent.click(promptBtn);

    expect(await screen.findByText("Memproses pertanyaan ke layanan AI...")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Bersihkan percakapan" }));
    expect(screen.queryByText("Memproses pertanyaan ke layanan AI...")).toBeNull();

    resolveChat(
      new Response(
        JSON.stringify({
          answer: "RESPONS_LAMA_HARUS_DIABAIKAN",
          provider: "gemini",
          model: "gemini-2.5-flash-lite",
          mode: "live",
          is_fallback: false,
          fallback_reason: null,
          tools_used: [],
          branch_scope: "DIPO-MDN",
          generated_at: "2026-12-28 21:25:00",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    await waitFor(() => {
      expect(screen.queryByText("RESPONS_LAMA_HARUS_DIABAIKAN")).toBeNull();
    });
  });
});
