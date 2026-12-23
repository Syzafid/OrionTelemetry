import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AuthContext, type AuthContextValue } from "@/context/auth-store";
import { TelemetryProvider } from "@/context/TelemetryContext";
import { UNITS } from "@/data/mockTelemetry";
import { buildSimulatorMetricDetail, type DiagnosticMetricDetailResponse } from "@/lib/obd-metrics";
import { ObdMetricLogTable } from "@/components/shared/ObdMetricLogTable";
import { ObdDiagnosticsDrilldownPanel } from "@/components/shared/ObdDiagnosticsDrilldownPanel";

function makeAuth(): AuthContextValue {
  return {
    token: "tok-drill",
    user: {
      id: 1,
      name: "Admin Medan",
      email: "admin.mdn@orion.local",
      role: "BRANCH_ADMIN",
      branch_id: 1,
      is_active: true,
      branch: { id: 1, code: "DIPO-MDN", name: "Mitsubishi DIPO Medan", city: "Medan" },
    },
    permissions: { "fleet.view": true, "diagnostics.view": true },
    branches: [{ id: 1, code: "DIPO-MDN", name: "Mitsubishi DIPO Medan", city: "Medan" }],
    activeBranchId: 1,
    apiBase: "http://localhost:8080/api/v1",
    authRequired: false,
    isAuthenticated: false,
    isLoading: false,
    branchVersion: 0,
    login: async () => ({ ok: true }),
    logout: async () => {},
    refreshSession: async () => {},
    setActiveBranchId: () => {},
    setApiBaseOverride: () => {},
    hasPermission: () => true,
    getAuthHeaders: (extra) => ({
      Authorization: "Bearer tok-drill",
      Accept: "application/json",
      ...(extra ?? {}),
    }),
    clearSessionOnUnauthorized: () => {},
  };
}

function renderWithProviders(ui: React.ReactNode) {
  return render(
    <AuthContext.Provider value={makeAuth()}>
      <TelemetryProvider>{ui}</TelemetryProvider>
    </AuthContext.Provider>,
  );
}

describe("ObdMetricLogTable", () => {
  it("renders 7 columns by default, 8 columns with compare_metric, anomaly badge, delta, search, sort, pagination, and row selection", () => {
    const baseDetail = buildSimulatorMetricDetail(UNITS[0]!, "v_bat", {
      per_page: 25,
      page: 1,
    });
    const detailWithAnom: DiagnosticMetricDetailResponse = {
      ...baseDetail,
      logs: {
        current_page: 1,
        per_page: 25,
        total: 52,
        last_page: 3,
        data: [
          {
            id: 101,
            created_at: "2026-12-19 10:25:00",
            label_time: "10:25:00",
            ts_epoch: 1766114700,
            boot: 87,
            seq: 15001,
            engine_on: false,
            can_ok: true,
            value: 11.4,
            delta: -0.35,
            compare_value: null,
            is_anomaly: true,
            mil_on: false,
            dtc_cnt: 0,
            dtc: "NONE",
            net_zone: "YARD",
            buffer_used: 0,
          },
          {
            id: 102,
            created_at: "2026-12-19 10:24:55",
            label_time: "10:24:55",
            ts_epoch: 1766114695,
            boot: 87,
            seq: 15000,
            engine_on: true,
            can_ok: true,
            value: 11.75,
            delta: 0.12,
            compare_value: null,
            is_anomaly: false,
            mil_on: true,
            dtc_cnt: 1,
            dtc: "P0133",
            net_zone: "YARD",
            buffer_used: 0,
          },
        ],
      },
    };

    const onSelectLogId = vi.fn();
    const onChangeLogQuery = vi.fn();

    const { rerender } = render(
      <ObdMetricLogTable
        detail={detailWithAnom}
        filters={{ sort: "desc", per_page: 25, page: 1 }}
        selectedLogId={null}
        onSelectLogId={onSelectLogId}
        onChangeLogQuery={onChangeLogQuery}
        variant="gcui"
      />,
    );

    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("columnheader")).toHaveLength(7);
    expect(screen.getByText("Anomali")).toBeInTheDocument();
    expect(screen.getByText("-0.35")).toBeInTheDocument();
    expect(screen.getByText("+0.12")).toBeInTheDocument();
    expect(screen.getByText(/MIL P0133/)).toBeInTheDocument();

    // Row click triggers onSelectLogId
    fireEvent.click(screen.getByRole("button", { name: "2026-12-19 10:25:00" }));
    expect(onSelectLogId).toHaveBeenCalledWith(101);

    // Search
    const searchInput = screen.getByLabelText("Cari seq, boot, atau kode DTC");
    fireEvent.change(searchInput, { target: { value: "P0133" } });
    fireEvent.click(screen.getByRole("button", { name: "Cari" }));
    expect(onChangeLogQuery).toHaveBeenCalledWith({ search: "P0133", page: 1 });

    // Sort toggle
    fireEvent.click(screen.getByRole("button", { name: /Terbaru dulu/i }));
    expect(onChangeLogQuery).toHaveBeenCalledWith({ sort: "asc", page: 1 });

    // Pagination Next
    fireEvent.click(screen.getByRole("button", { name: /Berikutnya/i }));
    expect(onChangeLogQuery).toHaveBeenCalledWith({ page: 2 });

    // Re-render with compare_metric active -> 8 columns
    const comparedDetail = buildSimulatorMetricDetail(UNITS[0]!, "v_bat", {
      compare: "ecu_v",
    });
    rerender(
      <ObdMetricLogTable
        detail={comparedDetail}
        filters={{ compare: "ecu_v", sort: "desc", per_page: 25, page: 1 }}
        selectedLogId={101}
        onSelectLogId={onSelectLogId}
        onChangeLogQuery={onChangeLogQuery}
        variant="gcui"
      />,
    );
    expect(within(screen.getByRole("table")).getAllByRole("columnheader")).toHaveLength(8);
  });
});

describe("ObdDiagnosticsDrilldownPanel", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/gcui/dashboard?module=diagnostics");
    window.localStorage.clear();
  });

  it("navigates Overview -> Detail (temp_c) -> Back, handles popstate, and opens v_bat vs ecu_v from calibration banner", async () => {
    renderWithProviders(<ObdDiagnosticsDrilldownPanel variant="gcui" />);

    // Overview grid renders calibration warning banner in SIMULATOR mode
    expect(await screen.findByText(/Periksa V_bat vs ECU_v/i)).toBeInTheDocument();

    // Click Suhu Coolant card -> opens detail & pushes ?metric=temp_c
    fireEvent.click(screen.getByRole("button", { name: /Suhu Coolant/i }));
    expect(await screen.findByText("Kembali ke Semua Parameter")).toBeInTheDocument();
    expect(window.location.search).toContain("metric=temp_c");

    // Click Back -> returns to Overview & removes metric query
    fireEvent.click(screen.getByRole("button", { name: /Kembali ke Semua Parameter/i }));
    expect(await screen.findByRole("region", { name: "Powertrain" })).toBeInTheDocument();
    expect(window.location.search).not.toContain("metric=");

    // Clicking calibration warning shortcut opens v_bat with compare=ecu_v
    fireEvent.click(screen.getByRole("button", { name: /Periksa V_bat vs ECU_v/i }));
    await waitFor(() => {
      expect(window.location.search).toContain("metric=v_bat");
      expect(window.location.search).toContain("compare=ecu_v");
    });
    expect(screen.getByText("Kembali ke Semua Parameter")).toBeInTheDocument();

    // Browser popstate back to Overview
    window.history.replaceState(null, "", "/gcui/dashboard?module=diagnostics");
    fireEvent(window, new PopStateEvent("popstate"));
    expect(await screen.findByRole("region", { name: "Powertrain" })).toBeInTheDocument();
  }, 15000);
});
