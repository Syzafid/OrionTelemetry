import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { AuthContext, type AuthContextValue } from "@/context/auth-store";
import { TelemetryProvider, useTelemetry } from "@/context/TelemetryContext";
import {
  API_URL_STORAGE_KEY,
  AUTH_TOKEN_STORAGE_KEY,
  isLegacyGetDataUrl,
  loginWithSanctum,
  normalizeOrionApiBase,
  resolveDefaultPollingUrl,
  resolveLaravelApiBase,
  shouldDeferLivePolling,
} from "@/lib/orion-auth";

function makeAuth(overrides?: Partial<AuthContextValue>): AuthContextValue {
  return {
    token: "sanctum-tok-123",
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
      Accept: "application/json",
      ...(overrides?.token === null ? {} : { Authorization: "Bearer sanctum-tok-123" }),
      ...(extra ?? {}),
    }),
    clearSessionOnUnauthorized: () => {},
    ...overrides,
  };
}

function LiveProbe() {
  const { apiUrl, apiStatus, dataSource, setDataSource, selected } = useTelemetry();
  useEffect(() => {
    setDataSource("LIVE_API");
  }, [setDataSource]);
  return (
    <div>
      <span data-testid="api-url">{apiUrl}</span>
      <span data-testid="api-status">{apiStatus}</span>
      <span data-testid="data-source">{dataSource}</span>
      <span data-testid="vbat">{selected.telemetry.v_bat.toFixed(2)}</span>
    </div>
  );
}

describe("Laravel polling URL resolution & migration", () => {
  it("detects legacy dipo_api/get_data.php URLs", () => {
    expect(isLegacyGetDataUrl("https://www.oriontelemetry.tech/dipo_api/get_data.php")).toBe(true);
    expect(isLegacyGetDataUrl("http://localhost/dipo_api/get_data.php?_t=1")).toBe(true);
    expect(isLegacyGetDataUrl("https://api.oriontelemetry.tech/api/v1/fleet/live")).toBe(false);
  });

  it("prefers VITE_ORION_API_BASE/fleet/live and auto-migrates legacy stored URL", () => {
    expect(
      resolveDefaultPollingUrl({
        storedUrl: "https://www.oriontelemetry.tech/dipo_api/get_data.php",
        envApiBase: "https://api.oriontelemetry.tech/api/v1/",
      }),
    ).toBe("https://api.oriontelemetry.tech/api/v1/fleet/live");

    expect(
      resolveDefaultPollingUrl({
        storedUrl: null,
        envApiBase: "https://api.oriontelemetry.tech/api/v1",
        windowOrigin: "https://www.oriontelemetry.tech",
      }),
    ).toBe("https://api.oriontelemetry.tech/api/v1/fleet/live");

    expect(
      resolveDefaultPollingUrl({
        storedUrl: "https://custom.example.com/api/v1/fleet/live",
        envApiBase: "https://api.oriontelemetry.tech/api/v1",
      }),
    ).toBe("https://custom.example.com/api/v1/fleet/live");
  });

  it("normalizes malformed/markdown VITE_ORION_API_BASE values and protects login POST URL", async () => {
    const mdBase =
      "[https://api.oriontelemetry.tech/api/v1](https://api.oriontelemetry.tech/api/v1)";
    expect(normalizeOrionApiBase(mdBase)).toBe("https://api.oriontelemetry.tech/api/v1");
    expect(normalizeOrionApiBase('  "https://api.oriontelemetry.tech/api/v1/" \r\n')).toBe(
      "https://api.oriontelemetry.tech/api/v1",
    );
    expect(normalizeOrionApiBase("api.oriontelemetry.tech/api/v1")).toBe(
      "https://api.oriontelemetry.tech/api/v1",
    );
    expect(normalizeOrionApiBase("not-a-valid-url")).toBeNull();
    expect(resolveLaravelApiBase(mdBase)).toBe("https://api.oriontelemetry.tech/api/v1");

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          token: "tok-ok",
          user: {
            id: 1,
            name: "Admin",
            email: "admin@orion.test",
            role: "BRANCH_ADMIN",
            branch_id: 1,
            is_active: true,
          },
          active_branch_id: 1,
          permissions: {},
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const okRes = await loginWithSanctum(mdBase, "admin@orion.test", "secret");
    expect(okRes.ok).toBe(true);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toBe(
      "https://api.oriontelemetry.tech/api/v1/auth/login",
    );

    fetchSpy.mockClear();
    const badRes = await loginWithSanctum("invalid-relative-path", "admin@orion.test", "secret");
    expect(badRes.ok).toBe(false);
    if (!badRes.ok) {
      expect(badRes.status).toBe(0);
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("defers live polling when Laravel or authRequired lacks token", () => {
    expect(
      shouldDeferLivePolling({
        apiUrl: "https://api.oriontelemetry.tech/api/v1/fleet/live",
        authRequired: false,
        hasToken: false,
      }),
    ).toBe(true);
    expect(
      shouldDeferLivePolling({
        apiUrl: "https://api.oriontelemetry.tech/api/v1/fleet/live",
        authRequired: true,
        hasToken: true,
      }),
    ).toBe(false);
  });
});

describe("TelemetryContext Laravel polling", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it("migrates legacy stored URL to /api/v1/fleet/live and sends Bearer + Accept JSON headers", async () => {
    window.localStorage.setItem(
      API_URL_STORAGE_KEY,
      "https://www.oriontelemetry.tech/dipo_api/get_data.php",
    );
    window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "sanctum-tok-123");

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          status: "OK",
          mass_disconnect_guard: false,
          units: [
            {
              unit_id: "MITSUBISHI-STOCK-01",
              bay: "A-01",
              model: "MITSUBISHI XPANDER",
              trim: "ULTIMATE",
              vin: "MK2NCWTARHJ000206",
              color: "White",
              in_yard: true,
              online_status: "ONLINE",
              buffer_used: 0,
              telemetry: {
                unit_id: "MITSUBISHI-STOCK-01",
                v_bat: 12.88,
                adc_raw_mv: 2680,
                rtc_temp_c: 29.5,
                seq: 101,
                boot: 2,
              },
            },
          ],
          configs: {},
          movement: [],
          movement_pairs: [],
          history: {},
          audit_logs: [],
          tickets: [],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    render(
      <AuthContext.Provider value={makeAuth()}>
        <TelemetryProvider>
          <LiveProbe />
        </TelemetryProvider>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("api-url").textContent).toBe(
        "https://api.oriontelemetry.tech/api/v1/fleet/live",
      );
      expect(screen.getByTestId("api-status").textContent).toBe("CONNECTED");
      expect(screen.getByTestId("vbat").textContent).toBe("12.88");
    });

    expect(window.localStorage.getItem(API_URL_STORAGE_KEY)).toBe(
      "https://api.oriontelemetry.tech/api/v1/fleet/live",
    );

    expect(fetchSpy).toHaveBeenCalled();
    const [calledUrl, calledInit] = fetchSpy.mock.calls[0]!;
    expect(String(calledUrl)).toContain("https://api.oriontelemetry.tech/api/v1/fleet/live");
    const headers = (calledInit?.headers ?? {}) as Record<string, string>;
    expect(headers["Accept"]).toBe("application/json");
    expect(headers["Authorization"]).toBe("Bearer sanctum-tok-123");
  });

  it("does not poll /api/v1/fleet/live when token is missing", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    render(
      <AuthContext.Provider
        value={makeAuth({
          token: null,
          user: null,
          isAuthenticated: false,
        })}
      >
        <TelemetryProvider>
          <LiveProbe />
        </TelemetryProvider>
      </AuthContext.Provider>,
    );

    await new Promise((r) => setTimeout(r, 80));
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId("api-status").textContent).toBe("CONNECTING");
  });
});
