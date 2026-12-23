import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LazyMotion, MotionConfig, domAnimation } from "motion/react";
import { TelemetryProvider, useTelemetry } from "@/context/TelemetryContext";
import { UNITS, voltageHistory } from "@/data/mockTelemetry";
import { TelemetryChartTooltip } from "@/components/shared/TelemetryChartTooltip";
import { GcuiOverviewPage } from "@/components/gcui/GcuiOverviewPage";
import {
  buildSparklinePath,
  computeVoltageChartDomain,
  describeDtcCode,
  filterSeriesByTimeRange,
  formatGcuiDuration,
  formatGcuiPredictionStatus,
  formatGcuiRssi,
  formatGcuiStatusLabel,
  formatSyncRelativeLabel,
  resolveUnitVoltageSeries,
} from "@/components/gcui/gcui-formatters";
import { GcuiShell } from "@/components/gcui/GcuiShell";
import { GCUI_THEME_KEY } from "@/components/gcui/gcui-theme";
import { buildGcuiDeepLinkUrl, parseGcuiSearchParams } from "@/components/gcui/gcui-types";

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

let originalResizeObserver: typeof globalThis.ResizeObserver | undefined;

beforeAll(() => {
  originalResizeObserver = globalThis.ResizeObserver;
  globalThis.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;
});

afterAll(() => {
  if (originalResizeObserver) {
    globalThis.ResizeObserver = originalResizeObserver;
  }
});

function renderGcuiShell(initialSearch = "") {
  window.history.replaceState({}, "", `/gcui/dashboard${initialSearch}`);
  return render(
    <MotionConfig reducedMotion="always">
      <LazyMotion features={domAnimation}>
        <TelemetryProvider>
          <GcuiShell />
        </TelemetryProvider>
      </LazyMotion>
    </MotionConfig>,
  );
}

describe("ORION Google Cloud Console UI (/gcui/dashboard)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    window.history.replaceState({}, "", "/");
  });

  it("defaults strictly to light theme and persists toggle without touching global HMI theme", async () => {
    const { container } = renderGcuiShell();

    expect(
      await screen.findByRole("heading", { name: "Ringkasan Armada" }, { timeout: 8000 }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Menu utama ORION Cloud Console")).toBeInTheDocument();
    expect(screen.getByTitle("Ringkasan")).toBeInTheDocument();

    const rootEl = container.querySelector(".gcui-root");
    expect(rootEl).toHaveAttribute("data-gcui-theme", "light");
    expect(document.documentElement.dataset["theme"]).toBeUndefined();
    expect(screen.getByLabelText("Navigasi cepat mobile")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Inspeksi unit aktif MITSUBISHI-STOCK-01/i }),
    ).toBeInTheDocument();

    const toggleBtn = screen.getByRole("button", { name: /Aktifkan mode gelap/i });
    fireEvent.click(toggleBtn);

    expect(rootEl).toHaveAttribute("data-gcui-theme", "dark");
    expect(window.localStorage.getItem(GCUI_THEME_KEY)).toBe("dark");
    expect(document.documentElement.dataset["theme"]).toBeUndefined();
  }, 15000);

  it("supports Fleet Saved Views, removable Filter Chips, Unit Drawer, and Config SOP C.1 OLS", async () => {
    renderGcuiShell("?view=fleet");

    expect(
      await screen.findByRole("heading", { name: "Inventaris Armada" }, { timeout: 10000 }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Perlu Tindakan" }));
    expect(screen.getByText("Filter aktif:")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Tampilan: Perlu Tindakan/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reset semua" }));
    expect(screen.queryByText("Filter aktif:")).not.toBeInTheDocument();

    const filterInput = screen.getByLabelText("Filter inventaris armada");
    fireEvent.change(filterInput, { target: { value: "MIRAGE" } });
    expect(screen.getByRole("button", { name: /MIRAGE EXCEED CVT/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Inspeksi" }));
    expect(
      await screen.findByText("Tautan Langsung Unit", {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.getByText("Aktivitas Unit Terbaru")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Close/i }));

    fireEvent.click(screen.getByRole("button", { name: /Konfigurasi & Kalibrasi/i }));
    expect(
      await screen.findByRole(
        "heading",
        { name: "Konfigurasi & Kalibrasi Node" },
        { timeout: 10000 },
      ),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Kalibrasi ADC \(SOP C\.1\)/i }));
    expect(screen.getByText(/Hasil Regresi Linear OLS/i)).toBeInTheDocument();
    expect(screen.getByText(/0\.00470/)).toBeInTheDocument();
    expect(screen.getByText("Verifikasi Residual Titik Uji")).toBeInTheDocument();
  }, 35000);

  it("navigates Monitoring 6-subsystems, Warmup, Diagnostics engine-off masking, and Presence", async () => {
    renderGcuiShell("?view=monitoring");

    expect(
      await screen.findByRole(
        "heading",
        { name: "Monitoring & Topologi Unit" },
        { timeout: 10000 },
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Topologi Kelistrikan" }));
    expect(screen.getByText("Status 6 Subsistem Kelistrikan")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Wi-Fi RF" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Antrean Pemanasan/i }));
    expect(
      await screen.findByRole("heading", { name: "Antrean Pemanasan Mesin" }, { timeout: 10000 }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole(
        "heading",
        { name: "Riwayat Sesi Pemanasan Otomatis" },
        { timeout: 5000 },
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Kirim Pemanasan/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Diagnostik OBD-II/i }));
    expect(
      await screen.findByRole("heading", { name: "Diagnostik OBD-II" }, { timeout: 10000 }),
    ).toBeInTheDocument();
    expect(screen.getByText("Sensor Real-Time Node (Aktif 24/7)")).toBeInTheDocument();
    expect(screen.getByText("Mesin & Pembakaran")).toBeInTheDocument();
    expect(screen.getByText("Beban, Throttle & Bahan Bakar")).toBeInTheDocument();
    expect(screen.getByText("Kelistrikan ECU & Pengapian")).toBeInTheDocument();
    // Mirage default unit shows last recorded ECU snapshot + timestamp while engine is OFF
    expect(screen.getByText("Data Terakhir · 15 Des 2026, 08:15 WIB")).toBeInTheDocument();
    expect(screen.getByText("820")).toBeInTheDocument();

    // Unit without prior ECU history (MITSUBISHI-STOCK-02) shows Mesin mati masking
    const unitSelect = screen.getByLabelText("Pilih unit diagnostik OBD-II");
    fireEvent.change(unitSelect, { target: { value: "MITSUBISHI-STOCK-02" } });
    expect(screen.getAllByText("Mesin mati").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "+P0102" }));
    expect(screen.getByText("Gangguan Terkonfirmasi")).toBeInTheDocument();
    expect(
      screen.getByText("Tegangan Sinyal Sensor Aliran Udara (MAF) Terlalu Rendah"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Kehadiran & Log/i }));
    expect(
      await screen.findByRole(
        "heading",
        { name: "Kehadiran Gerbang & Log Audit" },
        { timeout: 10000 },
      ),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/Tag operasional untuk perjalanan/i)).not.toBeInTheDocument();
    expect(screen.queryByText("Status Deteksi")).not.toBeInTheDocument();
    expect(screen.queryByText("Tercatat Otomatis")).not.toBeInTheDocument();
  }, 35000);

  it("formats telemetry presenters, sanitizes sentinel RSSI, and keeps critV visible in chart Y domain", () => {
    expect(formatGcuiPredictionStatus("Critical Now (0.0h)")).toBe("Kritis sekarang (0.0 jam)");
    expect(formatGcuiPredictionStatus("Stable (> 72h Safe)")).toBe("Stabil (> 72 jam aman)");
    expect(formatGcuiPredictionStatus("Charging (+420 mV/h)")).toBe("Mengisi (+420 mV/jam)");

    expect(formatGcuiRssi(-127, false)).toEqual({
      value: "-- dBm",
      note: "Offline / Deep Sleep",
    });
    expect(formatGcuiRssi(-58, true)).toEqual({
      value: "-58 dBm",
      note: "Terhubung",
    });

    expect(formatGcuiDuration("5d")).toBe("5 dtk");
    expect(formatGcuiDuration("51m 26d")).toBe("51 mnt 26 dtk");
    expect(formatGcuiDuration("1j 45m")).toBe("1 jam 45 mnt");

    // Critical 11.80 V must remain inside computed bounds even when voltage is 11.30..11.39 V
    const [yMin, yMax] = computeVoltageChartDomain([{ v: 11.3 }, { v: 11.39 }], 11.8);
    expect(yMin).toBeLessThanOrEqual(11.1);
    expect(yMax).toBeGreaterThanOrEqual(12.0);

    const samplePts = Array.from({ length: 24 }, (_, i) => ({ v: 12.1, ts: 1000 + i * 60 }));
    expect(filterSeriesByTimeRange(samplePts, "15m").length).toBeLessThan(samplePts.length);
    expect(filterSeriesByTimeRange(samplePts, "all").length).toBe(24);

    expect(formatSyncRelativeLabel("13:14:00", 10000, 12000)).toBe("Baru saja");
    expect(formatSyncRelativeLabel("13:14:00", 10000, 25000)).toBe("15 dtk lalu");

    expect(formatGcuiStatusLabel("Critical Battery", 11.6, 11.8, false)).toBe("Aki Kritis");
    expect(formatGcuiStatusLabel("Low Battery", 12.1, 11.8, false)).toBe("Aki Menurun");
    expect(formatGcuiStatusLabel("Charging", 14.1, 11.8, true)).toBe("Mengisi Daya");

    const spark = buildSparklinePath([{ v: 12.6 }, { v: 12.2 }, { v: 11.9 }], 76, 24, 11.8);
    expect(spark.polyline.split(" ")).toHaveLength(3);
    expect(spark.trend).toBe("down");
    expect(spark.critY).toBeGreaterThan(0);
    expect(spark.critY).toBeLessThan(24);

    expect(describeDtcCode("p0102").subsystem).toBe("Intake Udara & Sensor MAF");
    expect(describeDtcCode("U0100").subsystem).toBe("Jaringan CAN Bus ISO 15765-4");
  });

  it("parses and builds shareable GCUI deep-link query parameters", () => {
    const resolved = parseGcuiSearchParams("?view=diagnostics&unit=MITSUBISHI-STOCK-08");
    expect(resolved).toEqual({
      view: "diagnostics",
      unitId: "MITSUBISHI-STOCK-08",
      requires12Scale: true,
    });

    const url = buildGcuiDeepLinkUrl(
      "MITSUBISHI-STOCK-01",
      "monitoring",
      "https://www.oriontelemetry.tech",
    );
    expect(url).toBe(
      "https://www.oriontelemetry.tech/gcui/dashboard?view=monitoring&unit=MITSUBISHI-STOCK-01",
    );
  });

  it("never injects synthetic simulator curves in LIVE_API mode and renders shared decision tooltip", () => {
    const unit = UNITS[0]!;
    const simSpy = vi.fn(voltageHistory);

    const liveRes = resolveUnitVoltageSeries(
      { ...unit, last_seen: "2026-12-15 10:15:00" },
      undefined,
      "LIVE_API",
      simSpy,
    );
    expect(simSpy).not.toHaveBeenCalled();
    expect(liveRes.isSynthetic).toBe(false);
    expect(liveRes.isSinglePointLive).toBe(true);
    expect(liveRes.points).toHaveLength(1);
    expect(liveRes.points[0]!.t).toBe("10:15:00");
    expect(liveRes.points[0]!.v).toBe(unit.telemetry.v_bat);

    const simRes = resolveUnitVoltageSeries(unit, undefined, "SIMULATOR", simSpy);
    expect(simSpy).toHaveBeenCalledTimes(1);
    expect(simRes.isSynthetic).toBe(true);
    expect(simRes.isSinglePointLive).toBe(false);
    expect(simRes.points.length).toBeGreaterThanOrEqual(2);

    const { rerender } = render(
      <TelemetryChartTooltip
        active={true}
        label="10:15"
        critV={11.8}
        altVerifyV={13.5}
        variant="gcui"
        payload={[{ name: "Tegangan Aki (V)", dataKey: "v", value: 12.6, stroke: "#1967d2" }]}
      />,
    );
    expect(screen.getByText("Pukul 10:15")).toBeInTheDocument();
    expect(screen.getByText("12.60 V")).toBeInTheDocument();
    expect(screen.getByText("+0.80 V di atas ambang 11.80 V")).toBeInTheDocument();

    rerender(
      <TelemetryChartTooltip
        active={true}
        label="10:20"
        critV={11.8}
        altVerifyV={13.5}
        variant="classic"
        payload={[{ name: "Tegangan Aki (V)", dataKey: "v", value: 11.6, stroke: "#ff7e83" }]}
      />,
    );
    expect(screen.getByText("11.60 V")).toBeInTheDocument();
    expect(screen.getByText("-0.20 V di bawah ambang 11.80 V")).toBeInTheDocument();
  });

  it("renders keyboard-focusable Overview zone buttons and honest live single-sample notice", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        status: "OK",
        units: [{ ...UNITS[0]!, last_seen: "2026-12-15 10:22:00" }],
        configs: {},
        history: {},
        movement: [],
        movement_pairs: [],
        audit_logs: [],
        tickets: [],
      }),
    }) as unknown as typeof fetch;

    try {
      function OverviewHarness() {
        const { setDataSource } = useTelemetry();
        return (
          <>
            <button type="button" onClick={() => setDataSource("LIVE_API")}>
              Aktifkan Live
            </button>
            <GcuiOverviewPage
              onNavigateView={() => {}}
              onInspectUnit={() => {}}
              onOpenRegister={() => {}}
            />
          </>
        );
      }

      render(
        <MotionConfig reducedMotion="always">
          <LazyMotion features={domAnimation}>
            <TelemetryProvider>
              <OverviewHarness />
            </TelemetryProvider>
          </LazyMotion>
        </MotionConfig>,
      );

      expect(screen.getByRole("heading", { name: /^Tren Tegangan Aki$/i })).toBeInTheDocument();
      expect(screen.getByText(/Ambang 11\.80 V/i)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Blok A/i })).toBeInTheDocument();
      expect(
        screen.getAllByRole("button", { name: /Inspeksi [A-C]-\d{2}/i }).length,
      ).toBeGreaterThan(0);

      fireEvent.click(screen.getByRole("button", { name: "Aktifkan Live" }));
      expect(
        await screen.findByText(/Baru 1 sampel asli tersimpan di MySQL/i, {}, { timeout: 5000 }),
      ).toBeInTheDocument();
    } finally {
      globalThis.fetch = originalFetch;
    }
  }, 15_000);
});
