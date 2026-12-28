import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AuthContext, type AuthContextValue } from "@/context/auth-store";
import { UNITS } from "@/data/mockTelemetry";
import {
  buildSimulatorDiagnosticsOverview,
  buildSimulatorMetricDetail,
  downloadDiagnosticMetricCsv,
  fetchDiagnosticMetricDetail,
  fetchDiagnosticsOverview,
  formatMetricDelta,
  formatMetricValue,
  type DiagnosticMetricDetailResponse,
  type DiagnosticsOverviewResponse,
} from "@/lib/obd-metrics";
import { ObdMetricsOverviewGrid } from "@/components/shared/ObdMetricsOverviewGrid";
import { ObdMetricDetailView } from "@/components/shared/ObdMetricDetailView";

function makeAuth(token = "tok-super"): AuthContextValue {
  return {
    token,
    user: {
      id: 1,
      name: "Super Admin",
      email: "super@orion.local",
      role: "SUPER_ADMIN",
      branch_id: null,
      is_active: true,
      branch: null,
    },
    permissions: { "fleet.view": true, "diagnostics.view": true },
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
    hasPermission: () => true,
    getAuthHeaders: (extra) => ({
      Authorization: `Bearer ${token}`,
      "X-Branch-Id": "1",
      Accept: "application/json",
      ...(extra ?? {}),
    }),
    clearSessionOnUnauthorized: () => {},
  };
}

function renderWithAuth(ui: React.ReactNode) {
  return render(<AuthContext.Provider value={makeAuth()}>{ui}</AuthContext.Provider>);
}

describe("obd-metrics pure helpers", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("formats values and signed deltas accurately", () => {
    expect(formatMetricValue(14.6, 2)).toBe("14.60");
    expect(formatMetricValue(1140, 0)).toBe("1140");
    expect(formatMetricValue(null, 2)).toBe("-");
    expect(formatMetricDelta(0.82, 2)).toBe("+0.82");
    expect(formatMetricDelta(-0.4, 2)).toBe("-0.40");
    expect(formatMetricDelta(0, 1)).toBe("0.0");
    expect(formatMetricDelta(null, 1)).toBe("-");
  });

  it("attaches Authorization and X-Branch-Id headers and never leaks token in URL", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/csv") || url.includes("/csv?")) {
        return new Response("created_at_wib,v_bat\n2026-12-19 10:20:00,14.10\n", {
          status: 200,
          headers: { "Content-Type": "text/csv; charset=UTF-8" },
        });
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    vi.useFakeTimers();
    const createObjSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:http://localhost/fake-csv");
    const revokeSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const headers = {
      Authorization: "Bearer secret-tok-123",
      "X-Branch-Id": "2",
    };

    try {
      const ovRes = await fetchDiagnosticsOverview(
        "http://localhost:8080/api/v1",
        "MITSUBISHI-STOCK-01",
        { preset: "7D", phase: "ENGINE_ON" },
        headers,
      );
      expect(ovRes.ok).toBe(true);

      const detailRes = await fetchDiagnosticMetricDetail(
        "http://localhost:8080/api/v1",
        "MITSUBISHI-STOCK-01",
        "v_bat",
        { compare: "ecu_v", min_val: 12, anomaly_only: true },
        headers,
      );
      expect(detailRes.ok).toBe(true);

      const csvRes = await downloadDiagnosticMetricCsv(
        "http://localhost:8080/api/v1",
        "MITSUBISHI-STOCK-01",
        "v_bat",
        { compare: "ecu_v" },
        headers,
      );
      expect(csvRes.ok).toBe(true);
      expect(createObjSpy).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(1600);
      expect(revokeSpy).toHaveBeenCalledTimes(1);

      for (const [urlArg, initArg] of fetchSpy.mock.calls) {
        const urlStr = String(urlArg);
        expect(urlStr).not.toContain("secret-tok-123");
        expect(urlStr).not.toContain("token=");
        const reqHeaders = (initArg?.headers ?? {}) as Record<string, string>;
        expect(reqHeaders["Authorization"]).toBe("Bearer secret-tok-123");
        expect(reqHeaders["X-Branch-Id"]).toBe("2");
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("builds honest simulator overview and filtered detail", () => {
    const unit = UNITS[0]!;
    const ov = buildSimulatorDiagnosticsOverview(unit);
    expect(ov.meta.isSimulator).toBe(true);
    expect(ov.metrics).toHaveLength(22);

    const speed = ov.metrics.find((m) => m.key === "speed_kmh");
    const maf = ov.metrics.find((m) => m.key === "maf_gs");
    expect(speed?.status).toBe("ZERO_STATIONARY");
    expect(maf?.status).toBe("ZERO_OR_UNSUPPORTED");

    const detail = buildSimulatorMetricDetail(unit, "v_bat", {
      compare: "ecu_v",
      per_page: 25,
      page: 1,
    });
    expect(detail.compare_metric?.key).toBe("ecu_v");
    expect(detail.logs.per_page).toBe(25);
    expect(detail.meta.isSimulator).toBe(true);
  });
});

describe("ObdMetricsOverviewGrid", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders 22 cards across 4 categories, supports filter/search, honest zero badges, and card click", async () => {
    const onSelect = vi.fn();
    renderWithAuth(
      <ObdMetricsOverviewGrid
        unitId={UNITS[0]!.unit_id}
        unitLabel="MITSUBISHI-STOCK-01 (XPANDER)"
        dataSource="SIMULATOR"
        simulatorUnit={UNITS[0]!}
        onSelectMetric={onSelect}
      />,
    );

    // 4 category sections (avoid expensive getByRole accessible-name scans over 22 SVG subtrees)
    expect(screen.getByLabelText("Powertrain").tagName).toBe("SECTION");
    expect(screen.getByLabelText("Termal & Udara").tagName).toBe("SECTION");
    expect(screen.getByLabelText("Pembakaran & BBM").tagName).toBe("SECTION");
    expect(screen.getByLabelText("Kelistrikan & Sistem").tagName).toBe("SECTION");

    // 22 clickable metric cards (queried via data-testid to avoid expensive jsdom role+SVG scans)
    const cardButtons = screen.getAllByTestId("obd-metric-card");
    expect(cardButtons).toHaveLength(22);

    // Honest stationary & unsupported badges
    const speedCard = cardButtons.find((el) => el.getAttribute("data-metric-key") === "speed_kmh");
    expect(speedCard).toBeDefined();
    expect(within(speedCard!).getByText("0 Stasioner")).toBeInTheDocument();

    const mafCard = cardButtons.find((el) => el.getAttribute("data-metric-key") === "maf_gs");
    expect(mafCard).toBeDefined();
    expect(within(mafCard!).getByText("Non-Aktif")).toBeInTheDocument();

    // Category filter (direct selector avoids scanning the 22 SVG card buttons)
    fireEvent.click(screen.getByText("Termal & Udara", { selector: "button" }));
    expect(screen.getAllByTestId("obd-metric-card")).toHaveLength(5);

    // Search by PID hex
    const searchInput = screen.getByLabelText("Cari Parameter");
    fireEvent.change(searchInput, { target: { value: "0x05" } });
    const filteredCards = screen.getAllByTestId("obd-metric-card");
    expect(filteredCards).toHaveLength(1);
    expect(filteredCards[0]!.getAttribute("data-metric-key")).toBe("temp_c");
    expect(within(filteredCards[0]!).getByText(/Suhu Coolant/i)).toBeInTheDocument();

    // Click card
    fireEvent.click(filteredCards[0]!);
    expect(onSelect).toHaveBeenCalledWith("temp_c");
  });
});

describe("ObdMetricDetailView & ObdMetricDetailChart", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders 5 stat cards, calibration warning banner, compare optgroup, filter apply, and CSV download", async () => {
    const unit = UNITS[0]!;
    const mockOverview: DiagnosticsOverviewResponse = buildSimulatorDiagnosticsOverview(unit);
    const baseDetail = buildSimulatorMetricDetail(unit, "v_bat", {
      compare: "ecu_v",
      phase: "ENGINE_ON",
    });

    const liveDetail: DiagnosticMetricDetailResponse = {
      ...baseDetail,
      meta: { ...baseDetail.meta, isSimulator: false },
      stats: {
        ...baseDetail.stats,
        voltage_delta: {
          sample_count: 79,
          min_v: 0.55,
          avg_v: 0.82,
          max_v: 1.04,
          calibration_warning: true,
        },
      },
    };

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/diagnostics/metrics/v_bat/csv")) {
        return new Response("created_at_wib,v_bat,ecu_v\n2026-12-19 10:25:00,14.60,13.78\n", {
          status: 200,
          headers: { "Content-Type": "text/csv; charset=UTF-8" },
        });
      }
      return new Response(JSON.stringify(liveDetail), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:http://localhost/vbat-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

    const onChangeCompare = vi.fn();

    renderWithAuth(
      <ObdMetricDetailView
        unitId={unit.unit_id}
        unitLabel="MITSUBISHI-STOCK-01 (XPANDER)"
        metricKey="v_bat"
        compareKey="ecu_v"
        availableMetrics={mockOverview.metrics}
        dataSource="LIVE_API"
        onBack={() => {}}
        onChangeMetric={() => {}}
        onChangeCompare={onChangeCompare}
      />,
    );

    // 5 stat cards visible
    expect(await screen.findByText("Nilai Terakhir")).toBeInTheDocument();
    expect(screen.getByText("Minimum")).toBeInTheDocument();
    expect(screen.getByText("Rata-rata")).toBeInTheDocument();
    expect(screen.getByText("Maksimum")).toBeInTheDocument();
    expect(screen.getByText("Anomali / Sampel")).toBeInTheDocument();

    // Calibration warning banner
    expect(screen.getByText(/Peringatan Kalibrasi SOP C\.1/i)).toBeInTheDocument();
    expect(screen.getByText(/\+0\.82 V/)).toBeInTheDocument();

    // Compare dropdown includes Rekomendasi Pasangan optgroup
    const compareSelect = screen.getByLabelText("Bandingkan dengan");
    expect(within(compareSelect).getByRole("group", { name: "Rekomendasi Pasangan" })).toBeTruthy();

    // Apply min_val and anomaly_only filters
    fireEvent.change(screen.getByLabelText("Nilai Min"), { target: { value: "12.5" } });
    fireEvent.click(screen.getByRole("button", { name: "Terapkan Filter" }));
    fireEvent.click(screen.getByLabelText("Hanya Anomali"));

    await waitFor(() => {
      const calls = fetchSpy.mock.calls.map(([u]) => String(u));
      expect(calls.some((u) => u.includes("min_val=12.5") && u.includes("anomaly_only=true"))).toBe(
        true,
      );
    });

    // Trigger CSV export
    fireEvent.click(screen.getByRole("button", { name: "Unduh CSV" }));
    await waitFor(() => {
      expect(fetchSpy.mock.calls.some(([u]) => String(u).includes("/csv"))).toBe(true);
    });
  });

  it("shows zero_hint banner with quick jump on maf_gs and honest empty state in LIVE_API", async () => {
    const unit = UNITS[0]!;
    const mafDetail = buildSimulatorMetricDetail(unit, "maf_gs");
    const emptyLiveMaf: DiagnosticMetricDetailResponse = {
      ...mafDetail,
      meta: { ...mafDetail.meta, total_matched: 0, chart_points: 0, isSimulator: false },
      stats: {
        ...mafDetail.stats,
        sample_count: 0,
        non_zero_count: 0,
        status: "ZERO_OR_UNSUPPORTED",
      },
      chart_series: [],
      logs: { data: [], current_page: 1, per_page: 25, total: 0, last_page: 1 },
    };

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(emptyLiveMaf), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const onChangeMetric = vi.fn();

    renderWithAuth(
      <ObdMetricDetailView
        unitId={unit.unit_id}
        unitLabel="MITSUBISHI-STOCK-01 (XPANDER)"
        metricKey="maf_gs"
        dataSource="LIVE_API"
        onBack={() => {}}
        onChangeMetric={onChangeMetric}
      />,
    );

    expect(await screen.findByText(/non-MAF/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Belum ada rekaman untuk parameter dan filter ini/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Lihat Tekanan Manifold \(MAP\)/i }));
    expect(onChangeMetric).toHaveBeenCalledWith("map_kpa", null);
  });
});
