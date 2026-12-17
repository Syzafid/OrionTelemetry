import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LazyMotion, MotionConfig, domAnimation } from "motion/react";
import { toast } from "sonner";
import type { AnchorHTMLAttributes, ReactNode } from "react";

vi.mock("@tanstack/react-router", async () => {
  const actual =
    await vi.importActual<typeof import("@tanstack/react-router")>("@tanstack/react-router");
  return {
    ...actual,
    Link: ({
      to,
      children,
      ...rest
    }: { to?: string; children?: ReactNode } & AnchorHTMLAttributes<HTMLAnchorElement>) => (
      <a href={typeof to === "string" ? to : "/"} {...rest}>
        {children}
      </a>
    ),
  };
});
import { TelemetryProvider, useTelemetry } from "@/context/TelemetryContext";
import { UNITS } from "@/data/mockTelemetry";
import { ClassicDashboardShell } from "@/components/hmi/ClassicDashboardShell";
import { ShowroomModule } from "@/components/hmi/ShowroomModule";
import { GcuiDiagnosticsPage } from "@/components/gcui/GcuiDiagnosticsPage";
import { GcuiConfigPage } from "@/components/gcui/GcuiConfigPage";
import { GcuiPdiCertificateDialog } from "@/components/gcui/GcuiPdiCertificateDialog";
import { GcuiShell } from "@/components/gcui/GcuiShell";

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

let originalResizeObserver: typeof globalThis.ResizeObserver | undefined;
let originalFetch: typeof globalThis.fetch;

beforeAll(() => {
  originalResizeObserver = globalThis.ResizeObserver;
  originalFetch = globalThis.fetch;
  globalThis.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;
});

afterAll(() => {
  if (originalResizeObserver) {
    globalThis.ResizeObserver = originalResizeObserver;
  }
  globalThis.fetch = originalFetch;
});

function LiveDiagnosticsHarness() {
  const { setDataSource, dataSource } = useTelemetry();
  return (
    <div>
      <button type="button" onClick={() => setDataSource("LIVE_API")}>
        Aktifkan Live
      </button>
      <span data-testid="diag-source">{dataSource}</span>
      <GcuiDiagnosticsPage />
    </div>
  );
}

function ExpandShowroomFleetHarness() {
  const { setFleetScale, units } = useTelemetry();
  return (
    <div>
      <button type="button" onClick={() => setFleetScale(3)}>
        Mode 3 Unit
      </button>
      <button type="button" onClick={() => setFleetScale(12)}>
        Mode 12 Unit ({units.length})
      </button>
      <ShowroomModule active={true} />
    </div>
  );
}

describe("GCUI parity, bug fixes & mobile UX", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
    globalThis.fetch = originalFetch;
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    globalThis.fetch = originalFetch;
    window.history.replaceState({}, "", "/");
  });

  it("mounts Sonner Toaster inside ClassicDashboardShell so classic notifications render", async () => {
    const { container } = render(<ClassicDashboardShell />);
    await waitFor(
      () => {
        expect(container.querySelector('section[aria-label*="Notifications"]')).toBeInTheDocument();
      },
      { timeout: 8000 },
    );

    toast.success("Uji Toaster Classic HMI");
    expect(
      await screen.findByText("Uji Toaster Classic HMI", {}, { timeout: 5000 }),
    ).toBeInTheDocument();
  }, 15000);

  it("passes isLiveApi to getUnitConnectionState in GcuiDiagnosticsPage and renders wiring table", async () => {
    const liveOfflineUnit = {
      ...UNITS[0],
      last_seen_sec: 1,
      in_yard: true,
      online_status: "OFFLINE" as const,
      connection_badge: "DEEP SLEEP / STANDBY",
    };

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        status: "ok",
        units: [liveOfflineUnit],
        configs: {},
      }),
    } as Response);

    render(
      <MotionConfig reducedMotion="always">
        <LazyMotion features={domAnimation}>
          <TelemetryProvider>
            <LiveDiagnosticsHarness />
          </TelemetryProvider>
        </LazyMotion>
      </MotionConfig>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Aktifkan Live" }));

    expect(
      await screen.findByText("DEEP SLEEP / STANDBY", {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Kurva Putaran Mesin \(RPM\) & Suhu Coolant/i)).toBeInTheDocument();
    expect(screen.getByText(/Verifikasi Jalur Kelistrikan & Pinout CAN Bus/i)).toBeInTheDocument();
  });

  it("renders all 6 PDI checklist rows and QR code inside GcuiPdiCertificateDialog", () => {
    render(
      <GcuiPdiCertificateDialog
        unit={UNITS[0]!}
        isLiveApi={false}
        gcuiTheme="light"
        open={true}
        onOpenChange={() => {}}
      />,
    );

    expect(screen.getByText("Sertifikat Inspeksi PDI Kendaraan")).toBeInTheDocument();
    expect(screen.getByText(/Tegangan Baterai Terbuka/i)).toBeInTheDocument();
    expect(screen.getByText(/Kalibrasi Node ADC/i)).toBeInTheDocument();
    expect(screen.getByText(/Arus Kuras Parasitik/i)).toBeInTheDocument();
    expect(screen.getByText(/Memori Kode Kerusakan ECU/i)).toBeInTheDocument();
    expect(screen.getByText(/Jalur Komunikasi TWAI/i)).toBeInTheDocument();
    expect(screen.getByText(/Suhu Kabin DS3231SN/i)).toBeInTheDocument();
    expect(document.querySelector("svg")).toBeInTheDocument();
  });

  it("supports 2-step Unpair and Re-pair with ISO 3779 VIN decoding in GcuiConfigPage", async () => {
    render(
      <MotionConfig reducedMotion="always">
        <LazyMotion features={domAnimation}>
          <TelemetryProvider>
            <GcuiConfigPage />
          </TelemetryProvider>
        </LazyMotion>
      </MotionConfig>,
    );

    fireEvent.click(screen.getByRole("tab", { name: /Siklus Unit & Pairing/i }));

    expect(
      await screen.findByText(
        /Daftar Node Aktif & Lepas Perangkat \(Unpair\)/i,
        {},
        { timeout: 5000 },
      ),
    ).toBeInTheDocument();

    const firstUnpairBtn = screen.getAllByRole("button", { name: /Lepas \(Unpair\)/i })[0]!;
    fireEvent.click(firstUnpairBtn);
    fireEvent.click(screen.getByRole("button", { name: /Konfirmasi Lepas/i }));

    expect(
      await screen.findByText("Menunggu Unit Baru", {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.getByText("1 node lepas")).toBeInTheDocument();

    const vinInput = screen.getByLabelText(/Nomor Rangka Kendaraan Baru \(VIN 17-Digit\)/i);
    fireEvent.change(vinInput, { target: { value: "MK2NCWPARJ000088" } });
    fireEvent.change(screen.getByLabelText(/Lokasi Bay Parkir/i), {
      target: { value: "Bay-Z9" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Tautkan Ulang Node/i }));

    await waitFor(
      () => {
        expect(screen.queryByText("1 node lepas")).not.toBeInTheDocument();
        expect(screen.getByText("Bay BAY-Z9")).toBeInTheDocument();
      },
      { timeout: 5000 },
    );
  }, 15000);

  it("supports Alt+2 view navigation and ? shortcut dialog in GcuiShell", async () => {
    window.history.replaceState({}, "", "/gcui/dashboard");
    render(
      <MotionConfig reducedMotion="always">
        <LazyMotion features={domAnimation}>
          <TelemetryProvider>
            <GcuiShell />
          </TelemetryProvider>
        </LazyMotion>
      </MotionConfig>,
    );

    expect(
      await screen.findByRole("heading", { name: "Ringkasan Armada" }, { timeout: 8000 }),
    ).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "2", altKey: true });
    expect(
      await screen.findByRole("heading", { name: "Inventaris Armada" }, { timeout: 5000 }),
    ).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "?" });
    expect(
      await screen.findByText("Pintasan Keyboard ORION Console", {}, { timeout: 5000 }),
    ).toBeInTheDocument();
  }, 15000);

  it("renders mobile quick-jump select in ShowroomModule when fleet exceeds 6 units", async () => {
    render(
      <MotionConfig reducedMotion="always">
        <LazyMotion features={domAnimation}>
          <TelemetryProvider>
            <ExpandShowroomFleetHarness />
          </TelemetryProvider>
        </LazyMotion>
      </MotionConfig>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Mode 3 Unit" }));
    expect(screen.queryByLabelText("Lompat cepat ke unit")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Mode 12 Unit/i }));

    const jumpSelect = await screen.findByLabelText("Lompat cepat ke unit", {}, { timeout: 5000 });
    expect(jumpSelect).toBeInTheDocument();
    expect((jumpSelect as HTMLSelectElement).options.length).toBeGreaterThan(6);
  }, 15000);
});
