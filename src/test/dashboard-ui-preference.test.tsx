import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LazyMotion, MotionConfig, domAnimation } from "motion/react";
import { DashboardUiProvider } from "@/context/DashboardUiContext";
import { useDashboardUi } from "@/context/dashboard-ui-store";
import { TelemetryProvider } from "@/context/TelemetryContext";
import { ConfigModule } from "@/components/hmi/ConfigModule";
import { GcuiConfigPage } from "@/components/gcui/GcuiConfigPage";
import { GcuiTopBar } from "@/components/gcui/GcuiTopBar";
import { parseGcuiSearchParams } from "@/components/gcui/gcui-types";
import {
  DEFAULT_PRIMARY_DASHBOARD_UI,
  PRIMARY_UI_STORAGE_KEY,
  parseDashboardUiQueryOverride,
  resolveUiSettingsEndpointUrl,
} from "@/lib/dashboard-ui-preference";

let originalFetch: typeof globalThis.fetch;

beforeAll(() => {
  originalFetch = globalThis.fetch;
});

afterEach(() => {
  cleanup();
  globalThis.fetch = originalFetch;
  window.localStorage.clear();
  window.history.replaceState({}, "", "/");
});

afterAll(() => {
  globalThis.fetch = originalFetch;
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

describe("Primary Dashboard UI Selector & Hybrid Sync", () => {
  it("defaults to gcui, parses ?ui override, derives ui_settings.php, and maps ?module= to GCUI views", () => {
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

    expect(parseGcuiSearchParams("?unit=MITSUBISHI-STOCK-04&module=fleet")).toEqual({
      view: "fleet",
      unitId: "MITSUBISHI-STOCK-04",
      requires12Scale: true,
    });
  });

  it("syncs primary UI preference globally via ui_settings.php and falls back to localStorage cleanly", async () => {
    globalThis.fetch = vi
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
      .mockRejectedValueOnce(new Error("Offline")) as unknown as typeof fetch;

    render(
      <DashboardUiProvider>
        <UiPreferenceProbe />
      </DashboardUiProvider>,
    );

    const probe = screen.getByTestId("ui-probe");
    await waitFor(() => {
      expect(probe).toHaveAttribute("data-source", "server");
      expect(probe).toHaveAttribute("data-ui", "gcui");
    });

    fireEvent.click(screen.getByRole("button", { name: "Toggle Primary UI" }));
    await waitFor(() => {
      expect(probe).toHaveAttribute("data-ui", "classic");
      expect(probe).toHaveAttribute("data-source", "server");
    });
    expect(window.localStorage.getItem(PRIMARY_UI_STORAGE_KEY)).toBe("classic");

    // Offline fallback still saves locally
    fireEvent.click(screen.getByRole("button", { name: "Toggle Primary UI" }));
    await waitFor(() => {
      expect(probe).toHaveAttribute("data-ui", "gcui");
      expect(probe).toHaveAttribute("data-source", "local");
    });
    expect(window.localStorage.getItem(PRIMARY_UI_STORAGE_KEY)).toBe("gcui");
  });

  it("renders UI Utama selector inside both GCUI Config and Classic HMI Config, and links GCUI topbar to /classic", async () => {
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

    expect(screen.getByRole("link", { name: /HMI Klasik/i })).toHaveAttribute("href", "/classic");
    fireEvent.click(screen.getByRole("tab", { name: /Sumber Data & API/i }));
    expect(
      screen.getByText(/Pengaturan Tampilan Dashboard Utama \(UI Utama\)/i),
    ).toBeInTheDocument();

    const makePrimaryBtns = screen.getAllByRole("button", { name: /Jadikan UI Utama/i });
    expect(makePrimaryBtns).toHaveLength(1);
    fireEvent.click(makePrimaryBtns[0]!);
    await waitFor(() => {
      expect(window.localStorage.getItem(PRIMARY_UI_STORAGE_KEY)).toBe("classic");
    });
    unmount();

    render(
      <DashboardUiProvider>
        <MotionConfig reducedMotion="always">
          <LazyMotion features={domAnimation}>
            <TelemetryProvider>
              <ConfigModule />
            </TelemetryProvider>
          </LazyMotion>
        </MotionConfig>
      </DashboardUiProvider>,
    );

    fireEvent.click(screen.getByRole("tab", { name: /02\. Pengaturan & Kalibrasi Tegangan/i }));
    const switchPanel = screen
      .getByText(/Pengaturan Tampilan Dashboard Utama \(UI Utama\)/i)
      .closest("section");
    expect(switchPanel).not.toBeNull();
    const restoreBtn = within(switchPanel!).getByRole("button", { name: /Jadikan UI Utama/i });
    fireEvent.click(restoreBtn);
    await waitFor(() => {
      expect(window.localStorage.getItem(PRIMARY_UI_STORAGE_KEY)).toBe("gcui");
    });
  }, 20000);
});
