import type { ReactNode } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LazyMotion, MotionConfig, domAnimation } from "motion/react";
import { TelemetryProvider, useTelemetry } from "@/context/TelemetryContext";
import { DiagnosticsModule } from "@/components/hmi/DiagnosticsModule";
import {
  computeGaugeGeometry,
  formatObdTimestampId,
  hasGenuineObdSnapshot,
  resolveObdDisplayState,
  resolveWiringRows,
  type ObdReadMode,
  type ObdValuesSnapshot,
  type ResolvedObdState,
} from "@/lib/obd-diagnostics";
import { UNITS } from "@/data/mockTelemetry";

vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>();
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children?: ReactNode }) => (
      <div style={{ width: 320, height: 180 }}>{children}</div>
    ),
  };
});

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

let originalResizeObserver: typeof globalThis.ResizeObserver | undefined;
let originalFetch: typeof globalThis.fetch;

beforeAll(() => {
  originalResizeObserver = globalThis.ResizeObserver;
  globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver;
  originalFetch = globalThis.fetch;
});

afterEach(() => {
  cleanup();
  globalThis.fetch = originalFetch;
  window.localStorage.clear();
});

afterAll(() => {
  if (originalResizeObserver) {
    globalThis.ResizeObserver = originalResizeObserver;
  }
});

function DiagnosticsTestHarness({ showLiveToggle = false }: { showLiveToggle?: boolean }) {
  const { setDataSource, activeModule, selectedId } = useTelemetry();
  return (
    <>
      <div data-testid="telemetry-bridge" data-module={activeModule} data-selected={selectedId} />
      {showLiveToggle && (
        <button type="button" onClick={() => setDataSource("LIVE_API")}>
          Switch Live Test
        </button>
      )}
      <DiagnosticsModule />
    </>
  );
}

function renderDiagnostics(showLiveToggle = false) {
  return render(
    <MotionConfig reducedMotion="always">
      <LazyMotion features={domAnimation}>
        <TelemetryProvider>
          <DiagnosticsTestHarness showLiveToggle={showLiveToggle} />
        </TelemetryProvider>
      </LazyMotion>
    </MotionConfig>,
  );
}

describe("Menu 04 DiagnosticsModule (OBD-II Honesty, Accessibility & Pure Helpers)", () => {
  it("clamps needle geometry cleanly when value exceeds max and accurately classifies wiring rows", () => {
    const atMax = computeGaugeGeometry(5000, 5000, 4200);
    const overMax = computeGaugeGeometry(9500, 5000, 4200);
    expect(overMax.needleEnd[0]).toBeCloseTo(atMax.needleEnd[0], 4);
    expect(overMax.needleEnd[1]).toBeCloseTo(atMax.needleEnd[1], 4);

    const standbyUnit = {
      ...UNITS[0]!,
      telemetry: {
        ...UNITS[0]!.telemetry,
        v_bat: 11.82,
        adc_raw_mv: 2170,
        engine_on: false,
        crit_alert: false,
        can_ok: true,
      },
    };
    const rows = resolveWiringRows(standbyUnit, 11.85);
    const w01 = rows.find((r) => r.id === "W-01");
    const w02 = rows.find((r) => r.id === "W-02");
    const w03 = rows.find((r) => r.id === "W-03");
    const w04 = rows.find((r) => r.id === "W-04");

    expect(w01?.liveStatus).toBe("WARN");
    expect(w02?.sourceKind).toBe("REFERENSI");
    expect(w03?.sourceKind).toBe("REFERENSI");
    expect(w04?.liveReading).toMatch(/Pulsa 40ms/i);
  });

  it("supports accessible tablist ARIA roles and keyboard navigation across all 4 tabs", () => {
    renderDiagnostics();

    const tablist = screen.getByRole("tablist", { name: /Kategori Diagnostik OBD-II/i });
    const tabs = within(tablist).getAllByRole("tab");
    expect(tabs).toHaveLength(4);
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(tabs[0]!, { key: "ArrowRight" });
    expect(tabs[1]).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel", { name: /02\. Emisi, BBM & DTC/i })).toBeInTheDocument();

    fireEvent.keyDown(tabs[1]!, { key: "ArrowRight" });
    expect(tabs[2]).toHaveAttribute("aria-selected", "true");
    expect(
      screen.getByRole("tabpanel", { name: /03\. Kelistrikan & Pinout CAN/i }),
    ).toBeInTheDocument();

    fireEvent.keyDown(tabs[2]!, { key: "ArrowRight" });
    expect(tabs[3]).toHaveAttribute("aria-selected", "true");
    expect(tabs[3]).toHaveTextContent(/04\. Detail & Log Parameter OBD-II/i);

    fireEvent.keyDown(tabs[3]!, { key: "ArrowLeft" });
    expect(tabs[2]).toHaveAttribute("aria-selected", "true");
  });

  it("auto-opens Tab 04 when URL contains a valid metric deep-link query", () => {
    window.history.replaceState(null, "", "/classic?module=diagnostics&metric=v_bat&compare=ecu_v");
    try {
      renderDiagnostics();
      const tablist = screen.getByRole("tablist", { name: /Kategori Diagnostik OBD-II/i });
      const tabs = within(tablist).getAllByRole("tab");
      expect(tabs[3]).toHaveAttribute("aria-selected", "true");
      expect(tabs[3]).toHaveTextContent(/04\. Detail & Log Parameter OBD-II/i);
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  it("handles interactive Simulator workflow (Engine ON, Mode 03 DTC inspection, Search & Cross-Module)", () => {
    renderDiagnostics();

    expect(screen.getByText(/Mesin Standby \(0 RPM\)/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Simulasikan Mesin ON/i }));
    expect(screen.getByText("03m 00d")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /Putaran \(Bensin\): 850 RPM/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Simulasi DTC P0133/i }));
    fireEvent.click(screen.getByRole("tab", { name: /02\. Emisi, BBM & DTC \[P0133\]/i }));

    expect(
      screen.getByText(/O2 SENSOR CIRCUIT SLOW RESPONSE \(BANK 1 SENSOR 1\)/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/Langkah Inspeksi SOP Teknisi/i)).toBeInTheDocument();
    expect(screen.getAllByText(/MIL ON \(PERINGATAN\)/i)).toHaveLength(1);

    const searchInput = screen.getByLabelText(/Cari unit diagnostik OBD-II/i);
    fireEvent.change(searchInput, { target: { value: "TIDAKADA" } });
    expect(screen.getByText(/Tidak ada unit cocok/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Reset Filter/i }));
    expect(screen.getByRole("button", { name: /A-01 \(MIRAGE\)/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Monitor Armada \(02\)/i }));
    expect(screen.getByTestId("telemetry-bridge")).toHaveAttribute("data-module", "02");
  }, 15000);

  it("enforces strict LIVE_API honesty when standby/offline (no fake warmup curve, Mode 07 honesty, CAN Off masking, crit_v threshold)", async () => {
    const historyPts = Array.from({ length: 24 }, (_, idx) => ({
      t: `17:${String(idx).padStart(2, "0")}:00`,
      v: 11.82,
      ts: 1794997000 + idx * 5,
      rpm: 0,
      temp_c: 0,
      engine_on: false,
    }));

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        status: "OK",
        units: [
          {
            ...UNITS[0]!,
            last_obd_snapshot: null,
            status_label: "Standby (Deep Sleep)",
            state: "STANDBY",
            in_yard: true,
            net_zone: "YARD",
            sync_ssid: "POCOF6",
            online_status: "OFFLINE",
            last_seen_sec: 3600,
            last_seen: "2026-11-18 17:18:41",
            connection_badge: "OFFLINE / DEEP SLEEP",
            buffer_used: 0,
            telemetry: {
              ...UNITS[0]!.telemetry,
              v_bat: 11.82,
              adc_raw_mv: 2170,
              rtc_temp_c: 26.0,
              engine_on: false,
              crit_alert: false,
              rpm: 0,
              temp_c: 0,
              fuel_pct: 74.5,
              dist_clr_km: 1420,
              net_zone: "YARD",
              sync_ssid: "POCOF6",
              ts_epoch: 1794997118,
            },
          },
        ],
        configs: {
          "MITSUBISHI-STOCK-01": {
            unit_id: "MITSUBISHI-STOCK-01",
            sleep_cfg: 21600,
            fast_poll_s: 10,
            crit_v: 11.85,
            debounce_cnt: 3,
            cal_slope: 0.005412,
            cal_offset: 0.069,
            pending_ack: false,
          },
        },
        history: { "MITSUBISHI-STOCK-01": historyPts },
        movement: [],
        audit_logs: [],
        tickets: [],
      }),
    }) as unknown as typeof fetch;

    renderDiagnostics(true);
    fireEvent.click(screen.getByRole("button", { name: "Switch Live Test" }));

    await waitFor(() => {
      expect(screen.getAllByText(/2026-11-18 17:18:41/i).length).toBeGreaterThan(0);
    });

    // Sandbox test controls & fake warmup curve must not appear in LIVE_API
    expect(screen.queryByRole("button", { name: /Simulasikan Mesin ON/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Simulasi DTC P0133/i })).not.toBeInTheDocument();
    expect(
      screen.getByText(/Mesin Standby \(0 RPM\) pada 24 Rekaman Terakhir/i),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/OFFLINE \/ DEEP SLEEP/i).length).toBeGreaterThan(0);

    // Tab 02: Honest Fuel masking (not 74.5% / 50.7L) & honest Mode 07 (not 0 PENDING FAULT)
    fireEvent.click(screen.getByRole("tab", { name: /02\. Emisi, BBM & DTC/i }));
    expect(screen.getAllByText(/STANDBY \(CAN Off\)/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/50\.7 Liter/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/0 PENDING FAULT/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Belum Dipoling \(FW v1\.6\.0\)/i)).toBeInTheDocument();

    // Tab 03: Honest Dist Clr masking (not 1.420 km) & real DB crit_v=11.85 flagging 11.82V
    fireEvent.click(screen.getByRole("tab", { name: /03\. Kelistrikan & Pinout CAN/i }));
    expect(screen.queryByText(/1\.420/)).not.toBeInTheDocument();
    expect(screen.getAllByText(/Batas 11\.85V/i).length).toBeGreaterThan(0);
    const batReadout = screen.getByText("11.82");
    expect(batReadout).toHaveClass("text-crimson");
  }, 15000);

  it("plots real LIVE_API engine history and uses exact OEM Xforce 42L fuel tank capacity when engine is ON", async () => {
    const activePts = [
      { t: "10:00:00", v: 14.05, ts: 1794997000, rpm: 1150, temp_c: 72, engine_on: true },
      { t: "10:00:05", v: 14.18, ts: 1794997005, rpm: 920, temp_c: 85, engine_on: true },
    ];

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        status: "OK",
        units: [
          {
            ...UNITS[1]!,
            unit_id: "MITSUBISHI-XFORCE-01",
            bay: "A-04",
            model: "XFORCE",
            status_label: "Engine Warm-up Active",
            state: "WARMUP",
            in_yard: true,
            online_status: "ONLINE",
            connection_badge: "LIVE / ONLINE",
            telemetry: {
              ...UNITS[1]!.telemetry,
              unit_id: "MITSUBISHI-XFORCE-01",
              v_bat: 14.18,
              engine_on: true,
              rpm: 920,
              temp_c: 85,
              fuel_pct: 50.0,
              ecu_v: 14.1,
              run_time_s: 245,
            },
          },
        ],
        configs: {},
        history: { "MITSUBISHI-XFORCE-01": activePts },
        movement: [],
        audit_logs: [],
        tickets: [],
      }),
    }) as unknown as typeof fetch;

    renderDiagnostics(true);
    fireEvent.click(screen.getByRole("button", { name: "Switch Live Test" }));

    await waitFor(() => {
      expect(screen.getByRole("img", { name: /Putaran \(Bensin\): 920 RPM/i })).toBeInTheDocument();
    });

    expect(screen.queryByText(/Mesin Standby \(0 RPM\)/i)).not.toBeInTheDocument();
    expect(screen.getByText("04m 05d")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /02\. Emisi, BBM & DTC/i }));
    expect(screen.getByText(/Kapasitas OEM 42L \(Bensin\)/i)).toBeInTheDocument();
    expect(screen.getByText(/21\.0 Liter/i)).toBeInTheDocument();
  }, 15000);

  it("resolves LIVE, LAST_KNOWN, and NO_HISTORY OBD-II display states deterministically", () => {
    expect(formatObdTimestampId("2026-11-18 14:20:00")).toEqual({
      full: "18 Nov 2026, 14:20 WIB",
      short: "14:20 WIB",
    });
    expect(formatObdTimestampId(null)).toEqual({
      full: "Belum tercatat",
      short: "--",
    });

    const mirageWithHistory: ResolvedObdState = resolveObdDisplayState(UNITS[0]!);
    const expectedLastKnownMode: ObdReadMode = "LAST_KNOWN";
    expect(mirageWithHistory.mode).toBe(expectedLastKnownMode);
    expect(mirageWithHistory.hasData).toBe(true);
    expect(mirageWithHistory.recordedAtLabel).toBe("15 Des 2026, 08:15 WIB");
    const snapValues: ObdValuesSnapshot | null = mirageWithHistory.values;
    expect(snapValues?.rpm).toBe(820);

    const standbyNoHistory = resolveObdDisplayState(UNITS[1]!);
    expect(standbyNoHistory.mode).toBe("NO_HISTORY");
    expect(standbyNoHistory.hasData).toBe(false);
    expect(standbyNoHistory.values).toBeNull();

    const runningUnit = UNITS.find((u) => u.telemetry.engine_on) ?? {
      ...UNITS[1]!,
      telemetry: { ...UNITS[1]!.telemetry, engine_on: true, rpm: 920 },
    };
    const activeUnit = resolveObdDisplayState(runningUnit);
    expect(activeUnit.mode).toBe("LIVE");
    expect(activeUnit.isLive).toBe(true);
    expect(activeUnit.values?.rpm).toBeGreaterThan(0);
  });

  it("ignores legacy fuel-only last_obd_snapshot rows without real ECU signals", () => {
    const legacyFuelOnlyUnit = {
      ...UNITS[1]!,
      telemetry: {
        ...UNITS[1]!.telemetry,
        engine_on: false,
        rpm: 0,
        temp_c: 0,
        map_kpa: 0,
        ecu_v: 0,
        fuel_pct: 0,
        dist_clr_km: 0,
      },
      last_obd_snapshot: {
        recorded_at: "2026-12-14 10:54:39",
        ts_epoch: 1778046410,
        rpm: 0,
        temp_c: 0,
        speed_kmh: 0,
        iat_c: 0,
        map_kpa: 0,
        load_pct: 0,
        tps_pct: 0,
        ign_deg: 0,
        maf_gs: 0,
        run_time_s: 0,
        fuel_pct: 74.5,
        fuel_rate_lh: 0,
        o2_v: 0,
        stft_pct: 0,
        mil_on: false,
        ecu_v: 0,
        dist_clr_km: 1420,
        dtc_cnt: 0,
        dtc: "NONE",
      },
    };

    expect(hasGenuineObdSnapshot(legacyFuelOnlyUnit.last_obd_snapshot)).toBe(false);
    const resolved = resolveObdDisplayState(legacyFuelOnlyUnit);
    expect(resolved.mode).toBe("NO_HISTORY");
    expect(resolved.hasData).toBe(false);
    expect(resolved.values).toBeNull();
    expect(resolved.recordedAtLabel).toBe("Belum ada riwayat ECU");
  });

  it("displays last-known OBD-II Mode 01 values with log timestamp while updating 24/7 PCB sensors live", async () => {
    const historyPts = Array.from({ length: 6 }, (_, i) => ({
      t: `14:${String(20 + i).padStart(2, "0")}:00`,
      v: 12.48,
      rpm: 0,
      temp_c: 0,
      engine_on: false,
    }));

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        status: "OK",
        units: [
          {
            ...UNITS[0]!,
            unit_id: "MITSUBISHI-STOCK-01",
            online_status: "ONLINE",
            connection_badge: "LIVE / ONLINE",
            last_seen: "2026-11-18 17:18:41",
            last_obd_snapshot: {
              recorded_at: "2026-11-18 14:20:00",
              ts_epoch: 1794986400,
              rpm: 840,
              temp_c: 88,
              speed_kmh: 0,
              iat_c: 39,
              map_kpa: 32,
              load_pct: 22.5,
              tps_pct: 14.2,
              ign_deg: 9.5,
              maf_gs: 3.15,
              run_time_s: 365,
              fuel_pct: 68.5,
              fuel_rate_lh: 0.92,
              o2_v: 0.64,
              stft_pct: -1.6,
              mil_on: false,
              ecu_v: 13.95,
              dist_clr_km: 1420,
              dtc_cnt: 0,
              dtc: "NONE",
            },
            telemetry: {
              ...UNITS[0]!.telemetry,
              v_bat: 12.48,
              adc_raw_mv: 2295,
              rtc_temp_c: 29.4,
              shunt_sleep_ua: 68,
              rssi: -58,
              engine_on: false,
              crit_alert: false,
              rpm: 0,
              temp_c: 0,
              fuel_pct: 0,
              ecu_v: 0,
              dist_clr_km: 0,
              run_time_s: 0,
            },
          },
        ],
        configs: {},
        history: { "MITSUBISHI-STOCK-01": historyPts },
        movement: [],
        audit_logs: [],
        tickets: [],
      }),
    }) as unknown as typeof fetch;

    renderDiagnostics(true);
    fireEvent.click(screen.getByRole("button", { name: "Switch Live Test" }));

    await waitFor(() => {
      expect(screen.getByText(/DATA TERAKHIR · 18 Nov 2026, 14:20 WIB/i)).toBeInTheDocument();
    });

    // Ignition status stays STANDBY / KUNCI OFF while live 24/7 PCB sensors update in real time
    expect(screen.getByText(/STANDBY \/ KUNCI OFF/i)).toBeInTheDocument();
    expect(screen.getByText("12.48 V")).toBeInTheDocument();
    expect(screen.getByText("29.4 °C")).toBeInTheDocument();
    expect(screen.getByText("2295 mV")).toBeInTheDocument();

    // Gauges and Mode 01 cards preserve last-known ECU values from 14:20 WIB
    expect(screen.getByRole("img", { name: /Putaran \(Bensin\): 840 RPM/i })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /Suhu Coolant: 88 °C/i })).toBeInTheDocument();
    expect(screen.getByText("06m 05d")).toBeInTheDocument();

    // Tab 02 shows last-known Fuel Level + timestamp instead of STANDBY (CAN Off)
    fireEvent.click(screen.getByRole("tab", { name: /02\. Emisi, BBM & DTC/i }));
    expect(screen.queryByText(/STANDBY \(CAN Off\)/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Terekam 18 Nov 2026, 14:20 WIB/i)).toBeInTheDocument();
    expect(screen.getByText("68.5")).toBeInTheDocument();

    // Tab 03 shows last-known ECU Voltage & Dist Clr alongside REAL-TIME badges on PCB cards
    fireEvent.click(screen.getByRole("tab", { name: /03\. Kelistrikan & Pinout CAN/i }));
    expect(screen.getByText("1.420")).toBeInTheDocument();
    expect(screen.getByText("13.95")).toBeInTheDocument();
    expect(screen.getAllByText("REAL-TIME").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("12.48")).toBeInTheDocument();
  }, 15000);
});
