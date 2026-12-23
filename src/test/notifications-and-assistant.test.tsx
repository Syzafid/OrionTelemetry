import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AuthContext, type AuthContextValue } from "@/context/auth-store";
import { TelemetryProvider, useTelemetry } from "@/context/TelemetryContext";
import { isWebPushSupported, urlBase64ToUint8Array } from "@/lib/notifications";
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
            vapid_public_key: "VAPID_PUB_TEST",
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
  });

  it("shows Telegram form and delivery logs for BRANCH_ADMIN", async () => {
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
    expect(screen.getByText("Riwayat Pengiriman Notifikasi")).toBeTruthy();
    expect(await screen.findByText("@orion_test_bot")).toBeTruthy();
  });

  it("hides Telegram management and delivery logs for SERVICE_TECH", async () => {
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
    expect(screen.queryByText("Riwayat Pengiriman Notifikasi")).toBeNull();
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
    expect(screen.getByText("Knowledge Base · Gemini")).toBeTruthy();
  });
});
