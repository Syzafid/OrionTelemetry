import { useEffect } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AuthContext, type AuthContextValue } from "@/context/auth-store";
import { TelemetryProvider, useTelemetry } from "@/context/TelemetryContext";
import { DeviceCredentialsPanel } from "@/components/shared/DeviceCredentialsPanel";

function makeAuth(canManage: boolean): AuthContextValue {
  return {
    token: "tok-admin",
    user: {
      id: 1,
      name: "Admin Medan",
      email: "admin.mdn@orion.local",
      role: canManage ? "BRANCH_ADMIN" : "SERVICE_TECH",
      branch_id: 1,
      is_active: true,
      branch: { id: 1, code: "DIPO-MDN", name: "Mitsubishi DIPO Medan", city: "Medan" },
    },
    permissions: { "fleet.view": true, "node.config.manage": canManage },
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
    hasPermission: (k) => (k === "node.config.manage" ? canManage : k === "fleet.view"),
    getAuthHeaders: (extra) => ({
      Authorization: "Bearer tok-admin",
      Accept: "application/json",
      ...(extra ?? {}),
    }),
    clearSessionOnUnauthorized: () => {},
  };
}

function LiveModeBoot({ children }: { children: React.ReactNode }) {
  const { setApiUrl, setDataSource } = useTelemetry();
  useEffect(() => {
    setApiUrl("http://localhost:8080/api/v1/fleet/live");
    setDataSource("LIVE_API");
  }, [setApiUrl, setDataSource]);
  return <>{children}</>;
}

describe("DeviceCredentialsPanel RBAC & lifecycle", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ status: "OK", units: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
  });

  it("hides completely for roles without node.config.manage", () => {
    const { container } = render(
      <AuthContext.Provider value={makeAuth(false)}>
        <TelemetryProvider>
          <LiveModeBoot>
            <DeviceCredentialsPanel variant="gcui" />
          </LiveModeBoot>
        </TelemetryProvider>
      </AuthContext.Provider>,
    );
    expect(container.innerHTML).toBe("");
  });

  it("shows one-time plain_token on issue and requires 2-step revoke confirmation", async () => {
    let issued = false;
    let revoked = false;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/devices/credentials/issue")) {
        issued = true;
        return new Response(
          JSON.stringify({
            credential: {
              id: 7,
              unit_id: "MITSUBISHI-STOCK-01",
              branch_id: 1,
              label: "Node A-01",
              is_active: true,
              token_fingerprint: "abcd1234",
              last_used_at: null,
              revoked_at: null,
              created_at: "2026-12-22 10:00:00",
            },
            plain_token: "orion_dev_secret_once_1234567890",
            shown_once: true,
          }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/devices/credentials/7/revoke")) {
        revoked = true;
        return new Response(JSON.stringify({ credential: { id: 7, is_active: false } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/devices/credentials")) {
        return new Response(
          JSON.stringify({
            credentials: issued
              ? [
                  {
                    id: 7,
                    unit_id: "MITSUBISHI-STOCK-01",
                    branch_id: 1,
                    label: "Node A-01",
                    is_active: !revoked,
                    token_fingerprint: "abcd1234",
                    last_used_at: null,
                    revoked_at: revoked ? "2026-12-22 10:05:00" : null,
                    created_at: "2026-12-22 10:00:00",
                  },
                ]
              : [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          status: "OK",
          units: [
            {
              unit_id: "MITSUBISHI-STOCK-01",
              bay: "A-01",
              model: "XPANDER",
              trim: "ULTIMATE",
              vin: "MK2NCWTARHJ000206",
              color: "White",
              in_yard: true,
              telemetry: {
                v_bat: 12.6,
                engine_on: false,
                crit_alert: false,
                dtc_cnt: 0,
                dtc: "NONE",
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    render(
      <AuthContext.Provider value={makeAuth(true)}>
        <TelemetryProvider>
          <LiveModeBoot>
            <DeviceCredentialsPanel variant="gcui" />
          </LiveModeBoot>
        </TelemetryProvider>
      </AuthContext.Provider>,
    );

    const issueButtons = await screen.findAllByRole("button", {
      name: /Terbitkan \/ Rotasi Token/i,
    });
    fireEvent.click(issueButtons[0]!);

    expect(await screen.findByText("orion_dev_secret_once_1234567890")).toBeTruthy();
    expect(screen.getByText(/Hanya Ditampilkan Sekali/i)).toBeTruthy();

    const revokeBtn = await screen.findByRole("button", { name: /Cabut \(Revoke\)/i });
    fireEvent.click(revokeBtn);
    const confirmBtn = screen.getByRole("button", { name: "Konfirmasi Cabut" });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(revoked).toBe(true);
    });
  });
});
