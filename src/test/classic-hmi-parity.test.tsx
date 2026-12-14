import type { ReactNode } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LazyMotion, MotionConfig, domAnimation } from "motion/react";
import { TelemetryProvider } from "@/context/TelemetryContext";
import { FleetModule } from "@/components/hmi/FleetModule";
import { WarmupQueueModule } from "@/components/hmi/WarmupQueueModule";
import { ConfigModule } from "@/components/hmi/ConfigModule";
import { VehicleTopologyMap } from "@/components/hmi/VehicleTopologyMap";
import { UNITS, DEFAULT_CONFIG } from "@/data/mockTelemetry";
import {
  computeAvgValidRssi,
  describeDtcCode,
  formatUnitStatusLabel,
} from "@/lib/telemetry-formatters";

vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>();
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children?: ReactNode }) => (
      <div style={{ width: 320, height: 128 }}>{children}</div>
    ),
  };
});

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

let originalResizeObserver: typeof globalThis.ResizeObserver | undefined;

beforeAll(() => {
  originalResizeObserver = globalThis.ResizeObserver;
  globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver;
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

afterAll(() => {
  if (originalResizeObserver) {
    globalThis.ResizeObserver = originalResizeObserver;
  }
});

describe("Classic HMI Parity Upgrades & Shared Telemetry Formatters", () => {
  it("normalizes Indonesian unit status labels and ignores sentinel RSSI when averaging", () => {
    expect(formatUnitStatusLabel("Standby (Deep Sleep)", 12.6, 11.8, false)).toBe("Siaga Sehat");
    expect(formatUnitStatusLabel("Low Battery Warning", 12.1, 11.8, false)).toBe("Aki Menurun");
    expect(formatUnitStatusLabel("Critical Battery Drain", 11.5, 11.8, false)).toBe("Aki Kritis");
    expect(formatUnitStatusLabel("Engine Warm-up Active", 14.1, 11.8, true)).toBe(
      "Pemanasan Mesin Aktif",
    );
    expect(formatUnitStatusLabel("Warm-Up Dispatched", 12.1, 11.8, false)).toBe(
      "Pemanasan Terjadwal",
    );
    expect(formatUnitStatusLabel("Out of Yard (Test Drive)", 12.5, 11.8, false)).toBe(
      "Di Luar Gudang",
    );

    expect(
      computeAvgValidRssi([
        { telemetry: { rssi: -127 } },
        { telemetry: { rssi: 0 } },
        { telemetry: { rssi: -50 } },
        { telemetry: { rssi: -60 } },
      ]),
    ).toBe(-55);
    expect(computeAvgValidRssi([{ telemetry: { rssi: -127 } }])).toBeNull();
    expect(describeDtcCode("P0505").subsystem).toBe("Katup Idle & Throttle");
  });

  it("renders unclipped CL centerline markers and sanitizes sentinel -127 dBm on VehicleTopologyMap", () => {
    const unit = {
      ...UNITS[0]!,
      telemetry: { ...UNITS[0]!.telemetry, rssi: -127 },
    };
    render(
      <VehicleTopologyMap
        unit={unit}
        activeNode="rf_network"
        onSelectNode={() => {}}
        config={DEFAULT_CONFIG(unit.unit_id)}
      />,
    );

    expect(screen.queryByText(/CL VEHICLE CENTERLINE/i)).not.toBeInTheDocument();
    expect(screen.getAllByText("CL").length).toBe(2);
    expect(screen.queryByText(/-127 dBm/i)).not.toBeInTheDocument();
    expect(screen.getAllByText(/-- dBm/i).length).toBeGreaterThan(0);
  });

  it("supports Saved Views, removable active filter chips, and inline Table sparklines in FleetModule", () => {
    render(
      <MotionConfig reducedMotion="always">
        <LazyMotion features={domAnimation}>
          <TelemetryProvider>
            <FleetModule />
          </TelemetryProvider>
        </LazyMotion>
      </MotionConfig>,
    );

    const actionPreset = screen.getByRole("button", { name: /Perlu Tindakan/i });
    fireEvent.click(actionPreset);
    expect(actionPreset).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/Filter aktif:/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Hapus tampilan tersimpan/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Reset semua$/i }));
    expect(actionPreset).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByText(/Filter aktif:/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Tabel$/i }));
    expect(
      screen.getAllByRole("img", { name: /Grafik tren voltase mini/i }).length,
    ).toBeGreaterThan(0);
  }, 20000);

  it("renders SOC 25C progress bars in WarmupQueueModule and residual verification in ConfigModule", () => {
    const { unmount } = render(
      <MotionConfig reducedMotion="always">
        <LazyMotion features={domAnimation}>
          <TelemetryProvider>
            <WarmupQueueModule />
          </TelemetryProvider>
        </LazyMotion>
      </MotionConfig>,
    );

    expect(screen.getAllByText(/SOC 25°C/i).length).toBeGreaterThan(0);
    unmount();

    render(
      <MotionConfig reducedMotion="always">
        <LazyMotion features={domAnimation}>
          <TelemetryProvider>
            <ConfigModule />
          </TelemetryProvider>
        </LazyMotion>
      </MotionConfig>,
    );

    fireEvent.click(screen.getByRole("tab", { name: /02\. Pengaturan & Kalibrasi Tegangan/i }));
    expect(screen.getByText(/Verifikasi Residual Titik Uji \(SOP C\.1\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Lulus SOP \(Maks/i)).toBeInTheDocument();
  }, 20000);
});
