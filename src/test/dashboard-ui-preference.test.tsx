import type { ComponentType, MouseEvent, ReactNode } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LazyMotion, MotionConfig, domAnimation } from "motion/react";
import { AuthContext, type AuthContextValue } from "@/context/auth-store";
import { DashboardUiProvider } from "@/context/DashboardUiContext";
import { useDashboardUi } from "@/context/dashboard-ui-store";
import { AUTH_TOKEN_STORAGE_KEY } from "@/lib/orion-auth";
import { TelemetryProvider, parseDeepLinkParams, useTelemetry } from "@/context/TelemetryContext";
import { ConfigModule } from "@/components/hmi/ConfigModule";
import { TopNav } from "@/components/hmi/TopNav";
import { GcuiConfigPage } from "@/components/gcui/GcuiConfigPage";
import { GcuiTopBar } from "@/components/gcui/GcuiTopBar";
import { parseGcuiSearchParams } from "@/components/gcui/gcui-types";
import { WELCOME_SESSION_KEY } from "@/components/LandingWelcomeModal";
import { Route as LandingRoute } from "@/routes/index";
import {
  DEFAULT_PRIMARY_DASHBOARD_UI,
  PRIMARY_UI_STORAGE_KEY,
  buildCrossUiSwitchPath,
  getCrossUiContextLabel,
  mapGcuiViewToModule,
  mapModuleToGcuiView,
  parseDashboardUiQueryOverride,
  resolveUiSettingsEndpointUrl,
} from "@/lib/dashboard-ui-preference";

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    Link: ({
      to,
      children,
      onClick,
      ...rest
    }: {
      to: string;
      children: ReactNode;
      onClick?: (e: MouseEvent<HTMLAnchorElement>) => void;
      [key: string]: unknown;
    }) => (
      <a
        href={to}
        onClick={(e) => {
          e.preventDefault();
          onClick?.(e);
        }}
        {...rest}
      >
        {children}
      </a>
    ),
  };
});

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

let originalFetch: typeof globalThis.fetch;
let originalResizeObserver: typeof globalThis.ResizeObserver | undefined;

beforeAll(() => {
  originalFetch = globalThis.fetch;
  originalResizeObserver = globalThis.ResizeObserver;
  globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver;
});

afterEach(() => {
  cleanup();
  globalThis.fetch = originalFetch;
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState({}, "", "/");
});

afterAll(() => {
  globalThis.fetch = originalFetch;
  if (originalResizeObserver) {
    globalThis.ResizeObserver = originalResizeObserver;
  }
});

function UiPreferenceProbe() {
  const { primaryUi, source, isHydrated, setPrimaryUi } = useDashboardUi();
  return (
    <div>
      <div
        data-testid="ui-probe"
        data-ui={primaryUi}
        data-source={source}
        data-hydrated={isHydrated ? "1" : "0"}
      />
      <button
        type="button"
        onClick={() => void setPrimaryUi(primaryUi === "gcui" ? "classic" : "gcui")}
      >
        Toggle Primary UI
      </button>
    </div>
  );
}

function TopNavContextHarness() {
  const { setActiveModule, selectUnit } = useTelemetry();
  return (
    <>
      <button
        type="button"
        onClick={() => {
          selectUnit("MITSUBISHI-STOCK-04");
          setActiveModule("04");
        }}
      >
        Set Stock 04 OBD
      </button>
      <TopNav />
    </>
  );
}

describe("Primary Dashboard UI Selector & Hybrid Sync", () => {
  it("defaults to gcui, parses ?ui override, derives ui_settings.php, maps modules/views, and preserves cross-UI switch paths", () => {
    expect(DEFAULT_PRIMARY_DASHBOARD_UI).toBe("gcui");
    expect(parseDashboardUiQueryOverride("?ui=classic")).toBe("classic");
    expect(parseDashboardUiQueryOverride("?ui=GCUI")).toBe("gcui");
    expect(parseDashboardUiQueryOverride("?ui=invalid")).toBeNull();

    expect(
      resolveUiSettingsEndpointUrl("https://www.oriontelemetry.tech/dipo_api/get_data.php"),
    ).toBe("https://www.oriontelemetry.tech/dipo_api/ui_settings.php");
    expect(resolveUiSettingsEndpointUrl("http://localhost/dipo_api/get_live_status.php")).toBe(
      "http://localhost/dipo_api/ui_settings.php",
    );
    expect(resolveUiSettingsEndpointUrl("http://127.0.0.1:8000/api/v1/fleet/live")).toBe(
      "http://127.0.0.1:8000/api/v1/ui-settings",
    );

    expect(parseGcuiSearchParams("?unit=MITSUBISHI-STOCK-04&module=fleet")).toEqual({
      view: "fleet",
      unitId: "MITSUBISHI-STOCK-04",
      requires12Scale: true,
    });

    expect(mapModuleToGcuiView("01")).toBe("monitoring");
    expect(mapModuleToGcuiView("04")).toBe("diagnostics");
    expect(mapGcuiViewToModule("warmup")).toBe("03");
    expect(mapGcuiViewToModule("overview")).toBe("01");
    expect(getCrossUiContextLabel("gcui", { moduleId: "04" })).toBe("Diagnostik OBD-II");
    expect(getCrossUiContextLabel("classic", { gcuiView: "warmup" })).toBe("Menu 03 · Pemanasan");

    expect(
      buildCrossUiSwitchPath("gcui", {
        unitId: "MITSUBISHI-STOCK-04",
        moduleId: "04",
        dataSource: "SIMULATOR",
        fleetScale: 12,
      }),
    ).toBe("/gcui/dashboard?view=diagnostics&unit=MITSUBISHI-STOCK-04&source=sim&scale=12");

    expect(
      buildCrossUiSwitchPath("classic", {
        unitId: "MITSUBISHI-STOCK-02",
        gcuiView: "warmup",
        dataSource: "LIVE_API",
      }),
    ).toBe("/classic?module=03&unit=MITSUBISHI-STOCK-02&source=live");

    const liveDeepLink = parseDeepLinkParams(
      "?view=diagnostics&unit=MITSUBISHI-STOCK-02&source=live",
    );
    expect(liveDeepLink.moduleId).toBe("04");
    expect(liveDeepLink.unitId).toBe("MITSUBISHI-STOCK-02");
    expect(liveDeepLink.dataSource).toBe("LIVE_API");

    const simScaleLink = parseDeepLinkParams("?module=02&source=sim&scale=3");
    expect(simScaleLink.dataSource).toBe("SIMULATOR");
    expect(simScaleLink.fleetScale).toBe(3);
  });

  it("skips ui-settings GET when unauthenticated so /login never requests dipo_api/ui_settings.php", async () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    render(
      <DashboardUiProvider>
        <UiPreferenceProbe />
      </DashboardUiProvider>,
    );

    const probe = screen.getByTestId("ui-probe");
    await waitFor(() => {
      expect(probe).toHaveAttribute("data-hydrated", "1");
    });
    expect(probe).toHaveAttribute("data-source", "default");
    expect(probe).toHaveAttribute("data-ui", "gcui");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("syncs primary UI preference via Laravel /api/v1/ui-settings with Bearer token when authenticated and falls back to localStorage cleanly", async () => {
    window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "tok-ui-test");

    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        headers: { get: () => "application/json" },
        json: async () => ({
          status: "OK",
          primary_dashboard_ui: "gcui",
          source: "database",
          updated_at: "2026-12-14 16:45:00",
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        headers: { get: () => "application/json" },
        json: async () => ({
          status: "OK",
          primary_dashboard_ui: "classic",
          source: "database",
          updated_at: "2026-12-14 16:50:00",
        }),
      })
      .mockRejectedValueOnce(new Error("Offline"));
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const authValue: AuthContextValue = {
      token: "tok-ui-test",
      user: {
        id: 1,
        name: "Admin",
        email: "admin@orion.local",
        role: "SUPER_ADMIN",
        branch_id: null,
        is_active: true,
      },
      permissions: { "ui.global.manage": true },
      branches: [],
      activeBranchId: null,
      apiBase: "http://127.0.0.1:8000/api/v1",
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
        Authorization: "Bearer tok-ui-test",
        ...(extra ?? {}),
      }),
      clearSessionOnUnauthorized: () => {},
    };

    render(
      <AuthContext.Provider value={authValue}>
        <DashboardUiProvider>
          <UiPreferenceProbe />
        </DashboardUiProvider>
      </AuthContext.Provider>,
    );

    const probe = screen.getByTestId("ui-probe");
    await waitFor(() => {
      expect(probe).toHaveAttribute("data-source", "server");
      expect(probe).toHaveAttribute("data-ui", "gcui");
    });

    expect(fetchSpy).toHaveBeenNthCalledWith(
      1,
      "http://127.0.0.1:8000/api/v1/ui-settings",
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({
          Authorization: "Bearer tok-ui-test",
        }),
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Toggle Primary UI" }));
    await waitFor(() => {
      expect(probe).toHaveAttribute("data-ui", "classic");
      expect(probe).toHaveAttribute("data-source", "server");
    });
    expect(fetchSpy).toHaveBeenNthCalledWith(
      2,
      "http://127.0.0.1:8000/api/v1/ui-settings",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Bearer tok-ui-test",
        }),
      }),
    );
    expect(window.localStorage.getItem(PRIMARY_UI_STORAGE_KEY)).toBe("classic");

    // Offline fallback still saves locally
    fireEvent.click(screen.getByRole("button", { name: "Toggle Primary UI" }));
    await waitFor(() => {
      expect(probe).toHaveAttribute("data-ui", "gcui");
      expect(probe).toHaveAttribute("data-source", "local");
    });
    expect(window.localStorage.getItem(PRIMARY_UI_STORAGE_KEY)).toBe("gcui");
  });

  it("supports header split switchers (with unit/view continuity) and UI Utama selection in Config & Popover", async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error("Offline")) as unknown as typeof fetch;

    const { unmount } = render(
      <DashboardUiProvider>
        <MotionConfig reducedMotion="always">
          <LazyMotion features={domAnimation}>
            <TelemetryProvider>
              <GcuiTopBar
                gcuiTheme="light"
                onToggleTheme={() => {}}
                onToggleSidebar={() => {}}
                activeView="config"
                onSelectUnitForDrawer={() => {}}
                onNavigateView={() => {}}
                searchOpen={false}
                onSearchOpenChange={() => {}}
              />
              <GcuiConfigPage />
            </TelemetryProvider>
          </LazyMotion>
        </MotionConfig>
      </DashboardUiProvider>,
    );

    const classicHeaderLink = screen.getByRole("link", { name: /HMI Klasik/i });
    expect(classicHeaderLink.getAttribute("href")).toBe(
      "/classic?module=06&unit=MITSUBISHI-STOCK-01&source=sim&scale=12",
    );

    // 1-click UI Utama via GCUI header popover
    fireEvent.click(screen.getByRole("button", { name: /Opsi antarmuka dan UI utama/i }));
    const popoverPrimaryBtn = await screen.findByRole("button", { name: /Jadikan UI Utama/i });
    fireEvent.click(popoverPrimaryBtn);
    await waitFor(() => {
      expect(window.localStorage.getItem(PRIMARY_UI_STORAGE_KEY)).toBe("classic");
    });

    fireEvent.click(screen.getByRole("tab", { name: /Sumber Data & API/i }));
    expect(
      screen.getByText(/Pengaturan Tampilan Dashboard Utama \(UI Utama\)/i),
    ).toBeInTheDocument();
    unmount();

    // Render Classic TopNav + ConfigModule and verify mapped GCUI href + 1-click restore from TopNav popover
    render(
      <DashboardUiProvider>
        <MotionConfig reducedMotion="always">
          <LazyMotion features={domAnimation}>
            <TelemetryProvider>
              <TopNavContextHarness />
              <ConfigModule />
            </TelemetryProvider>
          </LazyMotion>
        </MotionConfig>
      </DashboardUiProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Set Stock 04 OBD" }));
    const gcuiHeaderLink = screen.getByRole("link", { name: /Buka Google Cloud Console UI/i });
    expect(gcuiHeaderLink.getAttribute("href")).toBe(
      "/gcui/dashboard?view=diagnostics&unit=MITSUBISHI-STOCK-04&source=sim&scale=12",
    );

    fireEvent.click(screen.getByRole("button", { name: /Opsi antarmuka dan UI utama/i }));
    const switchPopoverBtn = await screen.findByRole("button", { name: /Jadikan UI Utama/i });
    fireEvent.click(switchPopoverBtn);
    await waitFor(() => {
      expect(window.localStorage.getItem(PRIMARY_UI_STORAGE_KEY)).toBe("gcui");
    });

    fireEvent.click(screen.getByRole("tab", { name: /02\. Pengaturan & Kalibrasi Tegangan/i }));
    const switchPanel = screen
      .getByText(/Pengaturan Tampilan Dashboard Utama \(UI Utama\)/i)
      .closest("section");
    expect(switchPanel).not.toBeNull();
    expect(
      within(switchPanel!).getByRole("button", { name: /Sedang Menjadi UI Utama/i }),
    ).toBeDisabled();
  }, 25000);

  it("adapts Landing Page visually to active primaryUi, shows Mirage Exceed CVT reference, and allows live switching on /", async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error("Offline")) as unknown as typeof fetch;
    window.sessionStorage.setItem(WELCOME_SESSION_KEY, "1");

    const LandingComponent = LandingRoute.options.component as ComponentType;
    render(
      <DashboardUiProvider>
        <LandingComponent />
      </DashboardUiProvider>,
    );

    const rootEl = document.querySelector("[data-landing-ui]");
    expect(rootEl).toHaveAttribute("data-landing-ui", "gcui");
    expect(screen.getAllByText(/Mirage Exceed CVT/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/\+0\.80 V di atas 11\.80 V/i)).toBeInTheDocument();
    expect(
      screen.queryByText(/^UI Utama Aktif: Google Cloud Console UI$/i),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Pajero Sport Dakar 4x4/i)).not.toBeInTheDocument();

    // Switch to Classic HMI directly on Landing Page and verify live UI adaptation
    const makePrimaryBtn = screen.getByRole("button", { name: /Jadikan UI Utama/i });
    fireEvent.click(makePrimaryBtn);
    await waitFor(() => {
      expect(document.querySelector("[data-landing-ui]")).toHaveAttribute(
        "data-landing-ui",
        "classic",
      );
      expect(window.localStorage.getItem(PRIMARY_UI_STORAGE_KEY)).toBe("classic");
    });
  });
});
