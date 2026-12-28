import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { AuthContext, type AuthContextValue } from "@/context/auth-store";
import { TelemetryProvider, useTelemetry } from "@/context/TelemetryContext";
import { DtcDiagnosticsWorkspace } from "@/components/shared/DtcDiagnosticsWorkspace";
import {
  buildSimulatorDtcDataset,
  decodeDtcClient,
  formatDtcDuration,
  formatWibTimestamp,
} from "@/lib/dtc-diagnostics";
import { EXPANDED_YARD_UNITS } from "@/data/mockTelemetry";

function makeAuth(overrides?: Partial<AuthContextValue>): AuthContextValue {
  return {
    token: "sanctum-tok-dtc",
    user: {
      id: 1,
      name: "Admin SMR",
      email: "admin.smraja@orion.local",
      role: "BRANCH_ADMIN",
      branch_id: 1,
      is_active: true,
      branch: { id: 1, code: "DIPO-SMR", name: "Mitsubishi DIPO SM Raja", city: "Medan" },
    },
    permissions: {
      "fleet.view": true,
      "diagnostics.view": true,
      "ops.ticket.manage": true,
    },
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
    hasPermission: (key) =>
      Boolean(
        (overrides?.permissions ?? {
          "fleet.view": true,
          "diagnostics.view": true,
          "ops.ticket.manage": true,
        })[key],
      ),
    getAuthHeaders: (extra) => ({
      Accept: "application/json",
      Authorization: "Bearer sanctum-tok-dtc",
      ...(extra ?? {}),
    }),
    clearSessionOnUnauthorized: () => {},
    ...overrides,
  };
}

function LiveDtcBoot({ children }: { children: React.ReactNode }) {
  const { setApiUrl, setDataSource } = useTelemetry();
  useEffect(() => {
    setApiUrl("https://api.oriontelemetry.tech/api/v1/fleet/live");
    setDataSource("LIVE_API");
  }, [setApiUrl, setDataSource]);
  return <>{children}</>;
}

const SAMPLE_EVENT = {
  id: 42,
  branch_id: 1,
  branch_code: "DIPO-SMR",
  branch_name: "Mitsubishi DIPO SM Raja",
  vehicle_id: "MITSUBISHI-STOCK-01",
  unit_id: "MITSUBISHI-STOCK-01",
  bay: "A-01",
  model: "MITSUBISHI XPANDER",
  code: "P0300",
  system: "P" as const,
  severity: "critical" as const,
  status: "active" as const,
  first_seen_at: "2026-12-23T08:00:00+07:00",
  last_seen_at: "2026-12-23T09:15:00+07:00",
  cleared_at: null,
  first_seen_wib: "23/12/2026 08:00:00 WIB",
  last_seen_wib: "23/12/2026 09:15:00 WIB",
  cleared_wib: null,
  duration_minutes: 75,
  occurrence_count: 3,
  freeze_frame: {
    v_bat: 11.82,
    ecu_v: 11.75,
    temp_c: 86,
    rtc_temp_c: 30.2,
    rpm: 940,
    speed_kmh: 0,
    engine_on: true,
    mil_on: true,
    rssi: -59,
  },
  acknowledged_by: null,
  acknowledged_by_name: null,
  acknowledged_at: null,
  acknowledged_wib: null,
  resolution_note: null,
  ticket_id: null,
  ticket_code: null,
  ticket_status: null,
  decoded: decodeDtcClient("P0300"),
};

describe("DTC pure helpers", () => {
  it("decodes exact SAE J2012 codes and unknown prefixes cleanly", () => {
    expect(decodeDtcClient("P0300").is_exact_match).toBe(true);
    expect(decodeDtcClient("U0100").system).toBe("U");
    expect(decodeDtcClient("C0999").is_exact_match).toBe(false);
    expect(decodeDtcClient("C0999").system).toBe("C");
    expect(decodeDtcClient("PENDING").title_id).toContain("0x0A");
  });

  it("formats duration and WIB timestamps without throwing", () => {
    expect(formatDtcDuration(45)).toBe("45 mnt");
    expect(formatDtcDuration(125)).toBe("2 jam 5 mnt");
    expect(formatDtcDuration(1500)).toBe("1 hari 1 jam");
    expect(formatWibTimestamp("2026-12-23T02:00:00Z")).toContain("WIB");
    expect(formatWibTimestamp(null)).toBe("-");
  });

  it("builds simulator dataset from units carrying active DTCs", () => {
    const sampleUnit = {
      ...EXPANDED_YARD_UNITS[0]!,
      telemetry: { ...EXPANDED_YARD_UNITS[0]!.telemetry, dtc_cnt: 1, dtc: "P0300" },
    };
    const items = buildSimulatorDtcDataset([sampleUnit]);
    expect(items.length).toBe(1);
    expect(items[0]?.code).toBe("P0300");
  });
});

describe("DtcDiagnosticsWorkspace interactions", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders KPI cards, active table, switches to logs tab, and opens detail drawer", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/dtc/summary")) {
        return new Response(
          JSON.stringify({
            active_count: 1,
            acknowledged_count: 0,
            open_count: 1,
            critical_count: 1,
            warning_count: 0,
            recurring_count: 1,
            cleared_7d_count: 2,
            top_codes: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/dtc/active") || url.includes("/dtc/logs")) {
        return new Response(
          JSON.stringify({
            data: [SAMPLE_EVENT],
            current_page: 1,
            last_page: 1,
            per_page: 50,
            total: 1,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/dtc/42") && !url.includes("/acknowledge") && !url.includes("/ticket")) {
        return new Response(JSON.stringify({ event: SAMPLE_EVENT, unit_history: [SAMPLE_EVENT] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ status: "OK", units: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    render(
      <AuthContext.Provider value={makeAuth()}>
        <TelemetryProvider>
          <LiveDtcBoot>
            <DtcDiagnosticsWorkspace variant="gcui" />
          </LiveDtcBoot>
        </TelemetryProvider>
      </AuthContext.Provider>,
    );

    expect(await screen.findByText("DTC Diagnostics & Log Riwayat")).toBeTruthy();
    expect((await screen.findAllByText("P0300")).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Cleared 7 Hari")).toBeTruthy();

    // Klik baris untuk membuka detail drawer
    fireEvent.click(screen.getAllByText("P0300")[0]!);
    await waitFor(() => {
      expect(screen.getByText("Freeze-Frame Snapshot")).toBeTruthy();
      expect(screen.getByText("11.82 V")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Tandai Ditangani" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Buat Tiket Servis" })).toBeTruthy();
    });

    // Tutup drawer & pindah ke tab Log Riwayat DTC
    fireEvent.click(screen.getByLabelText("Tutup drawer DTC"));
    fireEvent.click(screen.getByRole("button", { name: "Log Riwayat DTC" }));
    expect(await screen.findByRole("button", { name: "Export CSV" })).toBeTruthy();
    expect(screen.getByLabelText("Tanggal awal log DTC")).toBeTruthy();

    // Uji preset cepat 7 Hari, 30 Hari, dan Semua
    const fromInput = screen.getByLabelText("Tanggal awal log DTC") as HTMLInputElement;
    const toInput = screen.getByLabelText("Tanggal akhir log DTC") as HTMLInputElement;
    fireEvent.click(screen.getByRole("button", { name: "7 Hari" }));
    await waitFor(() => {
      expect(fromInput.value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(toInput.value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });
    const from7d = fromInput.value;

    fireEvent.click(screen.getByRole("button", { name: "30 Hari" }));
    await waitFor(() => {
      expect(fromInput.value).not.toBe(from7d);
      expect(fromInput.value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    fireEvent.click(screen.getByRole("button", { name: "Semua" }));
    await waitFor(() => {
      expect(fromInput.value).toBe("");
      expect(toInput.value).toBe("");
    });
  });

  it("shows retry button on API error and reset filter button on empty filtered result", async () => {
    let failActive = true;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/dtc/summary")) {
        return new Response(
          JSON.stringify({
            active_count: 0,
            acknowledged_count: 0,
            open_count: 0,
            critical_count: 0,
            warning_count: 0,
            recurring_count: 0,
            cleared_7d_count: 0,
            top_codes: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/dtc/active")) {
        if (failActive) {
          return new Response(JSON.stringify({ message: "Server sibuk" }), {
            status: 500,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(
          JSON.stringify({ data: [], current_page: 1, last_page: 1, per_page: 50, total: 0 }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ status: "OK", units: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    render(
      <AuthContext.Provider value={makeAuth()}>
        <TelemetryProvider>
          <LiveDtcBoot>
            <DtcDiagnosticsWorkspace variant="gcui" />
          </LiveDtcBoot>
        </TelemetryProvider>
      </AuthContext.Provider>,
    );

    const retryBtn = await screen.findByRole("button", { name: "Coba lagi" });
    expect(retryBtn.className).toContain("min-h-[44px]");
    failActive = false;
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Coba lagi" })).toBeNull();
      expect(
        screen.getByText("Tidak ada kejadian DTC yang cocok dengan filter saat ini."),
      ).toBeTruthy();
    });

    const searchInput = screen.getByPlaceholderText("Cari unit, bay, atau kode DTC...");
    fireEvent.change(searchInput, { target: { value: "P9999" } });
    const resetBtn = await screen.findByRole("button", { name: "Reset Filter" });
    expect(resetBtn.className).toContain("min-h-[44px]");
    fireEvent.click(resetBtn);
    await waitFor(() => {
      expect((searchInput as HTMLInputElement).value).toBe("");
    });
  });
});
