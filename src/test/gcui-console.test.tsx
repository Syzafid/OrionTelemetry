import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LazyMotion, MotionConfig, domAnimation } from "motion/react";
import { TelemetryProvider } from "@/context/TelemetryContext";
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

    const rootEl = container.querySelector(".gcui-root");
    expect(rootEl).toHaveAttribute("data-gcui-theme", "light");
    expect(document.documentElement.dataset["theme"]).toBeUndefined();

    const toggleBtn = screen.getByRole("button", { name: /Aktifkan mode gelap/i });
    fireEvent.click(toggleBtn);

    expect(rootEl).toHaveAttribute("data-gcui-theme", "dark");
    expect(window.localStorage.getItem(GCUI_THEME_KEY)).toBe("dark");
    expect(document.documentElement.dataset["theme"]).toBeUndefined();
  });

  it("navigates across all 7 console views and opens the unit inspection drawer", async () => {
    renderGcuiShell();

    expect(
      await screen.findByRole("heading", { name: "Ringkasan Armada" }, { timeout: 8000 }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Inventaris Armada/i }));
    expect(
      await screen.findByRole("heading", { name: "Inventaris Armada" }, { timeout: 8000 }),
    ).toBeInTheDocument();

    const filterInput = screen.getByLabelText("Filter inventaris armada");
    fireEvent.change(filterInput, { target: { value: "MIRAGE" } });
    expect(screen.getByText(/MIRAGE EXCEED CVT/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Inspeksi" }));
    expect(
      await screen.findByText("Tautan Langsung Unit", {}, { timeout: 5000 }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Close/i }));

    fireEvent.click(screen.getByRole("button", { name: /Monitoring & Topologi/i }));
    expect(
      await screen.findByRole("heading", { name: "Monitoring & Topologi Unit" }, { timeout: 8000 }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Antrean Pemanasan/i }));
    expect(
      await screen.findByRole("heading", { name: "Antrean Pemanasan Mesin" }, { timeout: 8000 }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Diagnostik OBD-II/i }));
    expect(
      await screen.findByRole("heading", { name: "Diagnostik OBD-II" }, { timeout: 8000 }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Kehadiran & Log/i }));
    expect(
      await screen.findByRole(
        "heading",
        { name: "Kehadiran Gerbang & Log Audit" },
        { timeout: 8000 },
      ),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Konfigurasi & Kalibrasi/i }));
    expect(
      await screen.findByRole(
        "heading",
        { name: "Konfigurasi & Kalibrasi Node" },
        { timeout: 8000 },
      ),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Kalibrasi ADC \(SOP C\.1\)/i }));
    expect(screen.getByText(/Hasil Regresi Linear OLS/i)).toBeInTheDocument();
    expect(screen.getByText(/0\.00470/)).toBeInTheDocument();
  }, 20000);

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
});
