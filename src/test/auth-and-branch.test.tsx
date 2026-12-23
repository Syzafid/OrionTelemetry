import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import {
  ACTIVE_BRANCH_STORAGE_KEY,
  AUTH_TOKEN_STORAGE_KEY,
  buildOrionAuthHeaders,
  clearStoredAuthToken,
  isLaravelApiUrl,
  readStoredActiveBranchId,
  readStoredAuthToken,
  resolveLaravelApiBase,
  writeStoredActiveBranchId,
  writeStoredAuthToken,
} from "@/lib/orion-auth";
import { AuthProvider } from "@/context/AuthContext";
import { AuthContext, type AuthContextValue, useAuth } from "@/context/auth-store";
import { DashboardUiProvider } from "@/context/DashboardUiContext";
import { TelemetryProvider } from "@/context/TelemetryContext";
import { OrionSessionControls } from "@/components/auth/OrionSessionControls";
import { GcuiSidebar } from "@/components/gcui/GcuiSidebar";
import { GcuiTopBar } from "@/components/gcui/GcuiTopBar";
import { TopNav } from "@/components/hmi/TopNav";
import { TooltipProvider } from "@/components/ui/tooltip";
import { LazyMotion, MotionConfig, domAnimation } from "motion/react";
import { resolveExportEndpointUrl } from "@/lib/battery-analytics";
import { resolveUiSettingsEndpointUrl } from "@/lib/dashboard-ui-preference";
import { resolveUpdateEndpointUrl } from "@/context/TelemetryContext";

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    Link: ({
      to,
      children,
      className,
    }: {
      to: string;
      children: ReactNode;
      className?: string;
    }) => (
      <a href={to} className={className}>
        {children}
      </a>
    ),
  };
});

import { Route as LoginRoute } from "@/routes/login";

describe("orion-auth helpers & endpoint resolution", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it("saves, reads, and clears Sanctum token and active branch id", () => {
    expect(readStoredAuthToken()).toBeNull();
    writeStoredAuthToken("sanctum-token-123");
    expect(window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY)).toBe("sanctum-token-123");
    expect(readStoredAuthToken()).toBe("sanctum-token-123");

    writeStoredActiveBranchId(4);
    expect(window.localStorage.getItem(ACTIVE_BRANCH_STORAGE_KEY)).toBe("4");
    expect(readStoredActiveBranchId()).toBe(4);

    writeStoredActiveBranchId(null);
    expect(readStoredActiveBranchId()).toBeNull();

    clearStoredAuthToken();
    expect(readStoredAuthToken()).toBeNull();
  });

  it("injects Authorization and X-Branch-Id only for SUPER_ADMIN with a selected branch", () => {
    const superHeaders = buildOrionAuthHeaders({
      token: "tok-super",
      role: "SUPER_ADMIN",
      activeBranchId: 2,
    });
    expect(superHeaders["Accept"]).toBe("application/json");
    expect(superHeaders["Authorization"]).toBe("Bearer tok-super");
    expect(superHeaders["X-Branch-Id"]).toBe("2");

    const superAllHeaders = buildOrionAuthHeaders({
      token: "tok-super",
      role: "SUPER_ADMIN",
      activeBranchId: null,
    });
    expect(superAllHeaders["Authorization"]).toBe("Bearer tok-super");
    expect(superAllHeaders["X-Branch-Id"]).toBeUndefined();

    const branchAdminHeaders = buildOrionAuthHeaders({
      token: "tok-mdn",
      role: "BRANCH_ADMIN",
      activeBranchId: 9,
    });
    expect(branchAdminHeaders["Authorization"]).toBe("Bearer tok-mdn");
    expect(branchAdminHeaders["X-Branch-Id"]).toBeUndefined();
  });

  it("resolves Laravel /api/v1 endpoints alongside legacy dipo_api URLs", () => {
    expect(isLaravelApiUrl("https://api.oriontelemetry.tech/api/v1/fleet/live")).toBe(true);
    expect(isLaravelApiUrl("https://www.oriontelemetry.tech/dipo_api/get_data.php")).toBe(false);

    expect(resolveLaravelApiBase("http://localhost:8080/api/v1/fleet/live")).toBe(
      "http://localhost:8080/api/v1",
    );
    expect(resolveUpdateEndpointUrl("http://localhost:8080/api/v1/fleet/live")).toBe(
      "http://localhost:8080/api/v1/mutations",
    );
    expect(resolveUiSettingsEndpointUrl("http://localhost:8080/api/v1/fleet/live")).toBe(
      "http://localhost:8080/api/v1/ui-settings",
    );
    expect(
      resolveExportEndpointUrl("http://localhost:8080/api/v1/fleet/live", "export_csv.php", "ALL"),
    ).toContain("http://localhost:8080/api/v1/exports/csv?");
    expect(
      resolveExportEndpointUrl(
        "http://localhost:8080/api/v1/fleet/live",
        "export_excel.php",
        "ALL",
      ),
    ).toContain("http://localhost:8080/api/v1/exports/excel?");
  });
});

function AuthHarness() {
  const { user, isAuthenticated, login, hasPermission, activeBranchId } = useAuth();
  return (
    <div>
      <button
        type="button"
        onClick={() =>
          void login("super@orion.local", "secret12345", "http://localhost:8080/api/v1")
        }
      >
        Trigger Login
      </button>
      <div data-testid="auth-state">{isAuthenticated ? user?.email : "GUEST"}</div>
      <div data-testid="branch-state">{activeBranchId ?? "ALL"}</div>
      <div data-testid="perm-node">{hasPermission("node.config.manage") ? "ALLOW" : "DENY"}</div>
      <div data-testid="perm-ui">{hasPermission("ui.global.manage") ? "ALLOW" : "DENY"}</div>
      <OrionSessionControls variant="gcui" />
    </div>
  );
}

describe("AuthProvider, RBAC permissions & SUPER_ADMIN branch selector", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it("hydrates SUPER_ADMIN session, renders branch selector, and updates activeBranchId", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/auth/login")) {
        return new Response(
          JSON.stringify({
            token: "tok-login-super",
            user: {
              id: 1,
              name: "Super Operator",
              email: "super@orion.local",
              role: "SUPER_ADMIN",
              branch_id: null,
              is_active: true,
            },
            active_branch_id: null,
            permissions: {
              "fleet.view": true,
              "node.config.manage": true,
              "ui.global.manage": true,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/branches")) {
        return new Response(
          JSON.stringify({
            branches: [
              { id: 1, code: "DIPO-MDN", name: "Mitsubishi DIPO Medan", city: "Medan" },
              { id: 2, code: "DIPO-JKT", name: "Mitsubishi DIPO Jakarta", city: "Jakarta" },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("{}", { status: 404 });
    });

    render(
      <AuthProvider>
        <AuthHarness />
      </AuthProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Trigger Login" }));

    await waitFor(() => {
      expect(screen.getByTestId("auth-state").textContent).toBe("super@orion.local");
    });

    expect(window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY)).toBe("tok-login-super");
    expect(screen.getByTestId("perm-node").textContent).toBe("ALLOW");
    expect(screen.getByTestId("perm-ui").textContent).toBe("ALLOW");

    const branchSelect = await screen.findByLabelText("Pilih cabang aktif");
    fireEvent.change(branchSelect, { target: { value: "2" } });

    await waitFor(() => {
      expect(screen.getByTestId("branch-state").textContent).toBe("2");
    });
    expect(window.localStorage.getItem(ACTIVE_BRANCH_STORAGE_KEY)).toBe("2");
    expect(fetchMock).toHaveBeenCalled();
  });

  it("enforces restricted RBAC permissions for SERVICE_TECH without branch selector", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/auth/login")) {
        return new Response(
          JSON.stringify({
            token: "tok-tech",
            user: {
              id: 3,
              name: "Teknisi Medan",
              email: "tech.medan@orion.local",
              role: "SERVICE_TECH",
              branch_id: 1,
              is_active: true,
              branch: { id: 1, code: "DIPO-MDN", name: "Mitsubishi DIPO Medan", city: "Medan" },
            },
            active_branch_id: 1,
            permissions: {
              "fleet.view": true,
              "ops.ticket.manage": true,
              "node.config.manage": false,
              "ui.global.manage": false,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/branches")) {
        return new Response(
          JSON.stringify({
            branches: [{ id: 1, code: "DIPO-MDN", name: "Mitsubishi DIPO Medan", city: "Medan" }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("{}", { status: 404 });
    });

    render(
      <AuthProvider>
        <AuthHarness />
      </AuthProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Trigger Login" }));

    await waitFor(() => {
      expect(screen.getByTestId("auth-state").textContent).toBe("tech.medan@orion.local");
    });

    expect(screen.getByTestId("perm-node").textContent).toBe("DENY");
    expect(screen.getByTestId("perm-ui").textContent).toBe("DENY");
    expect(screen.queryByLabelText("Pilih cabang aktif")).toBeNull();
  });
});

describe("/login route UI", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it("renders Indonesian login form, validates empty input, and surfaces HTTP 429 alerts", async () => {
    const LoginComponent = LoginRoute.options.component!;
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ message: "Too Many Attempts." }), {
        status: 429,
        headers: { "Content-Type": "application/json" },
      }),
    );

    render(
      <AuthProvider>
        <LoginComponent />
      </AuthProvider>,
    );

    expect(screen.getByRole("heading", { name: "Masuk ke Konsol ORION" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Buka Mode Simulator Demo" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Masuk ke Dashboard" }));
    expect(await screen.findByText("Email dan kata sandi wajib diisi.")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Email Operator"), {
      target: { value: "admin@orion.local" },
    });
    fireEvent.change(screen.getByPlaceholderText("Masukkan kata sandi"), {
      target: { value: "salah123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Masuk ke Dashboard" }));

    expect(await screen.findByText(/Batas Percobaan Tercapai \(HTTP 429\)/)).toBeTruthy();
  });
});

function buildMockAuthValue(overrides: Partial<AuthContextValue>): AuthContextValue {
  return {
    token: "tok-header-test",
    user: {
      id: 1,
      name: "ORION Super Admin",
      email: "superadmin@orion.local",
      role: "SUPER_ADMIN",
      branch_id: null,
      is_active: true,
    },
    permissions: {
      "fleet.view": true,
      "diagnostics.view": true,
      "node.config.manage": true,
      "ui.global.manage": true,
    },
    branches: [
      { id: 1, code: "DIPO-SMR", name: "Mitsubishi DIPO SM Raja", city: "Medan" },
      { id: 2, code: "DIPO-MDN", name: "Mitsubishi DIPO Medan", city: "Medan" },
    ],
    activeBranchId: null,
    apiBase: "http://127.0.0.1:8000/api/v1",
    authRequired: true,
    isAuthenticated: true,
    isLoading: false,
    branchVersion: 0,
    login: async () => ({ ok: true }),
    logout: vi.fn(async () => {}),
    refreshSession: async () => {},
    setActiveBranchId: vi.fn(),
    setApiBaseOverride: () => {},
    hasPermission: () => true,
    getAuthHeaders: (extra) => ({
      Accept: "application/json",
      Authorization: "Bearer tok-header-test",
      ...(extra ?? {}),
    }),
    clearSessionOnUnauthorized: () => {},
    ...overrides,
  };
}

describe("Header 3-zone layout, Logout visibility & single Dokumen Teknis link", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
    if (typeof globalThis.ResizeObserver === "undefined") {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
    }
  });

  it("renders SUPER_ADMIN branch select, visible Keluar triggering logout(), and exactly 1 Dokumen Teknis link in GCUI", async () => {
    const logoutSpy = vi.fn(async () => {});
    const authValue = buildMockAuthValue({ logout: logoutSpy });

    render(
      <AuthContext.Provider value={authValue}>
        <DashboardUiProvider>
          <MotionConfig reducedMotion="always">
            <LazyMotion features={domAnimation}>
              <TooltipProvider>
                <TelemetryProvider>
                  <GcuiTopBar
                    gcuiTheme="light"
                    onToggleTheme={() => {}}
                    onToggleSidebar={() => {}}
                    activeView="overview"
                    onNavigateView={() => {}}
                    onSelectUnitForDrawer={() => {}}
                    searchOpen={false}
                    onSearchOpenChange={() => {}}
                  />
                  <GcuiSidebar
                    gcuiTheme="light"
                    activeView="overview"
                    onSelectView={() => {}}
                    collapsed={false}
                    onToggleCollapse={() => {}}
                    mobileOpen={false}
                    onMobileOpenChange={() => {}}
                    criticalCount={0}
                    warmupCount={0}
                    lastSyncTime={null}
                  />
                </TelemetryProvider>
              </TooltipProvider>
            </LazyMotion>
          </MotionConfig>
        </DashboardUiProvider>
      </AuthContext.Provider>,
    );

    expect(screen.getByLabelText("Pilih cabang aktif").tagName).toBe("SELECT");
    expect(screen.getAllByRole("link", { name: /Dokumen Teknis/i })).toHaveLength(1);

    const logoutBtn = screen.getByRole("button", { name: "Keluar" });
    expect(logoutBtn).toBeInTheDocument();
    fireEvent.click(logoutBtn);
    await waitFor(() => {
      expect(logoutSpy).toHaveBeenCalledTimes(1);
    });
  });

  it("renders static branch badge without select for BRANCH_ADMIN and keeps Keluar visible in GCUI", async () => {
    const logoutSpy = vi.fn(async () => {});
    const authValue = buildMockAuthValue({
      user: {
        id: 2,
        name: "Admin DIPO SM Raja",
        email: "admin.smraja@orion.local",
        role: "BRANCH_ADMIN",
        branch_id: 1,
        is_active: true,
        branch: { id: 1, code: "DIPO-SMR", name: "Mitsubishi DIPO SM Raja", city: "Medan" },
      },
      activeBranchId: 1,
      logout: logoutSpy,
    });

    render(
      <AuthContext.Provider value={authValue}>
        <DashboardUiProvider>
          <MotionConfig reducedMotion="always">
            <LazyMotion features={domAnimation}>
              <TooltipProvider>
                <TelemetryProvider>
                  <GcuiTopBar
                    gcuiTheme="light"
                    onToggleTheme={() => {}}
                    onToggleSidebar={() => {}}
                    activeView="overview"
                    onNavigateView={() => {}}
                    onSelectUnitForDrawer={() => {}}
                    searchOpen={false}
                    onSearchOpenChange={() => {}}
                  />
                  <GcuiSidebar
                    gcuiTheme="light"
                    activeView="overview"
                    onSelectView={() => {}}
                    collapsed={false}
                    onToggleCollapse={() => {}}
                    mobileOpen={false}
                    onMobileOpenChange={() => {}}
                    criticalCount={0}
                    warmupCount={0}
                    lastSyncTime={null}
                  />
                </TelemetryProvider>
              </TooltipProvider>
            </LazyMotion>
          </MotionConfig>
        </DashboardUiProvider>
      </AuthContext.Provider>,
    );

    expect(screen.queryByLabelText("Pilih cabang aktif")).toBeNull();
    expect(screen.getByTestId("branch-static-badge")).toHaveTextContent("DIPO SM Raja");
    expect(screen.getAllByRole("link", { name: /Dokumen Teknis/i })).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Keluar" }));
    await waitFor(() => {
      expect(logoutSpy).toHaveBeenCalledTimes(1);
    });
  });

  it("renders exactly 1 Dokumen Teknis link and visible Keluar in Classic TopNav, and Masuk when unauthenticated", async () => {
    const logoutSpy = vi.fn(async () => {});
    const authValue = buildMockAuthValue({ logout: logoutSpy });

    const { unmount } = render(
      <AuthContext.Provider value={authValue}>
        <DashboardUiProvider>
          <MotionConfig reducedMotion="always">
            <LazyMotion features={domAnimation}>
              <TelemetryProvider>
                <TopNav />
              </TelemetryProvider>
            </LazyMotion>
          </MotionConfig>
        </DashboardUiProvider>
      </AuthContext.Provider>,
    );

    expect(screen.getAllByRole("link", { name: /Dokumen Teknis/i })).toHaveLength(1);
    expect(screen.getByLabelText("Pilih cabang aktif").tagName).toBe("SELECT");
    fireEvent.click(screen.getByRole("button", { name: "Keluar" }));
    await waitFor(() => {
      expect(logoutSpy).toHaveBeenCalledTimes(1);
    });
    unmount();

    const guestAuth = buildMockAuthValue({
      token: null,
      user: null,
      isAuthenticated: false,
      activeBranchId: null,
    });
    render(
      <AuthContext.Provider value={guestAuth}>
        <DashboardUiProvider>
          <MotionConfig reducedMotion="always">
            <LazyMotion features={domAnimation}>
              <TelemetryProvider>
                <TopNav />
              </TelemetryProvider>
            </LazyMotion>
          </MotionConfig>
        </DashboardUiProvider>
      </AuthContext.Provider>,
    );

    expect(screen.queryByRole("button", { name: "Keluar" })).toBeNull();
    expect(screen.getByRole("link", { name: "Masuk" })).toHaveAttribute("href", "/login");
  });
});
