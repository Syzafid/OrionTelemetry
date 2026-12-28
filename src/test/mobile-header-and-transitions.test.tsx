import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { AuthContext, useAuth as useAuthProbe, type AuthContextValue } from "@/context/auth-store";
import { AuthProvider } from "@/context/AuthContext";
import { DashboardUiProvider } from "@/context/DashboardUiContext";
import { TelemetryProvider, useTelemetry } from "@/context/TelemetryContext";
import { ThemeProvider } from "@/context/ThemeContext";
import { TooltipProvider } from "@/components/ui/tooltip";
import { GcuiTopBar } from "@/components/gcui/GcuiTopBar";
import { TopNav } from "@/components/hmi/TopNav";
import { readStoredAuthToken } from "@/lib/orion-auth";

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    Link: ({
      to,
      children,
      className,
      "aria-label": ariaLabel,
    }: {
      to: string;
      children: React.ReactNode;
      className?: string;
      "aria-label"?: string;
    }) => (
      <a href={to} className={className} aria-label={ariaLabel}>
        {children}
      </a>
    ),
  };
});

function makeAuth(overrides?: Partial<AuthContextValue>): AuthContextValue {
  return {
    token: "tok-mobile-test",
    user: {
      id: 1,
      name: "Admin SMR",
      email: "admin.smraja@orion.local",
      role: "BRANCH_ADMIN",
      branch_id: 1,
      is_active: true,
      branch: { id: 1, code: "DIPO-SMR", name: "Mitsubishi DIPO SM Raja", city: "Medan" },
    },
    permissions: { "fleet.view": true, "node.config.manage": true },
    branches: [{ id: 1, code: "DIPO-SMR", name: "Mitsubishi DIPO SM Raja", city: "Medan" }],
    activeBranchId: 1,
    apiBase: "https://api.oriontelemetry.tech/api/v1",
    authRequired: true,
    isAuthenticated: true,
    isLoading: false,
    isLoggingOut: false,
    branchVersion: 0,
    login: async () => ({ ok: true }),
    logout: async () => {},
    refreshSession: async () => {},
    setActiveBranchId: () => {},
    setApiBaseOverride: () => {},
    hasPermission: () => true,
    getAuthHeaders: (extra) => ({
      Authorization: "Bearer tok-mobile-test",
      Accept: "application/json",
      ...(extra ?? {}),
    }),
    clearSessionOnUnauthorized: () => {},
    ...overrides,
  };
}

function LiveBoot({ children }: { children: React.ReactNode }) {
  const { setApiUrl, setDataSource } = useTelemetry();
  useEffect(() => {
    setApiUrl("https://api.oriontelemetry.tech/api/v1/fleet/live");
    setDataSource("LIVE_API");
  }, [setApiUrl, setDataSource]);
  return <>{children}</>;
}

describe("Mobile header anti-collision and transition contracts", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
  });

  it("keeps GCUI mobile header brand ORION and Search button separate with no overlay classes", () => {
    render(
      <ThemeProvider>
        <AuthContext.Provider value={makeAuth()}>
          <DashboardUiProvider>
            <TelemetryProvider>
              <TooltipProvider>
                <GcuiTopBar
                  gcuiTheme="light"
                  onToggleTheme={vi.fn()}
                  onToggleSidebar={vi.fn()}
                  activeView="overview"
                  onNavigateView={vi.fn()}
                  onSelectUnitForDrawer={vi.fn()}
                  searchOpen={false}
                  onSearchOpenChange={vi.fn()}
                />
              </TooltipProvider>
            </TelemetryProvider>
          </DashboardUiProvider>
        </AuthContext.Provider>
      </ThemeProvider>,
    );

    const header = screen.getByRole("banner");
    expect(header.className).toContain("pt-[env(safe-area-inset-top,0px)]");

    const orionText = screen.getByText("ORION");
    expect(orionText.className).toContain("whitespace-nowrap");
    const brandBtn = orionText.closest("button");
    expect(brandBtn?.className).toContain("shrink-0");
    expect(brandBtn?.className).not.toContain("absolute");

    const searchBtn = screen.getByRole("button", {
      name: /Cari sumber daya, unit kendaraan/i,
    });
    expect(searchBtn.className).not.toContain("absolute");
    expect(searchBtn.className).toContain("min-w-[40px]");
    expect(searchBtn.className).toContain("h-10");

    // Secondary desktop actions hidden on narrow mobile, available in overflow menu
    expect(screen.getByRole("button", { name: "Asisten AI" }).className).toContain("hidden");
    expect(screen.getByRole("button", { name: "Asisten AI" }).className).toContain(
      "sm:inline-flex",
    );
    expect(screen.getByRole("button", { name: "Aktifkan mode gelap" }).className).toContain(
      "hidden",
    );
    expect(screen.getByRole("button", { name: "Menu utilitas mobile" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Keluar" })).toBeTruthy();
  });

  it("keeps Classic TopNav mobile header clean with safe-area padding and mobile-hidden AI button", () => {
    render(
      <ThemeProvider>
        <AuthContext.Provider value={makeAuth()}>
          <DashboardUiProvider>
            <TelemetryProvider>
              <TopNav />
            </TelemetryProvider>
          </DashboardUiProvider>
        </AuthContext.Provider>
      </ThemeProvider>,
    );

    const header = screen.getByRole("banner");
    expect(header.className).toContain("pt-[env(safe-area-inset-top,0px)]");

    const orionText = screen.getByText("ORION");
    expect(orionText.className).toContain("whitespace-nowrap");

    const searchBtn = screen.getByRole("button", { name: "Buka Pencarian Cepat" });
    expect(searchBtn.className).toContain("min-w-[40px]");
    expect(searchBtn.className).toContain("min-h-[40px]");
    expect(screen.getByRole("button", { name: "Asisten AI" }).className).toContain("hidden");
  });

  it("pauses /fleet/live polling when isLoggingOut is true", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ status: "OK", units: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    render(
      <AuthContext.Provider value={makeAuth({ isLoggingOut: true })}>
        <TelemetryProvider>
          <LiveBoot>
            <div>Dashboard</div>
          </LiveBoot>
        </TelemetryProvider>
      </AuthContext.Provider>,
    );

    await new Promise((r) => setTimeout(r, 80));
    const liveCalls = fetchSpy.mock.calls.filter(([u]) => String(u).includes("/fleet/live"));
    expect(liveCalls.length).toBe(0);
  });

  it("clears stored token cleanly during AuthProvider logout without hanging timers", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/auth/login")) {
        return new Response(
          JSON.stringify({
            token: "tok-logout-check",
            user: makeAuth().user,
            permissions: { "fleet.view": true },
            active_branch_id: 1,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/branches")) {
        return new Response(JSON.stringify({ branches: makeAuth().branches }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ status: "ok" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    function LogoutProbe() {
      const { login, logout, isAuthenticated } = useAuthProbe();
      return (
        <div>
          <span>{isAuthenticated ? "AUTH_ON" : "AUTH_OFF"}</span>
          <button
            type="button"
            onClick={() =>
              void login(
                "admin.smraja@orion.local",
                "demo-pass",
                "https://api.oriontelemetry.tech/api/v1",
              )
            }
          >
            DoLogin
          </button>
          <button type="button" onClick={() => void logout()}>
            DoLogout
          </button>
        </div>
      );
    }

    render(
      <AuthProvider>
        <LogoutProbe />
      </AuthProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "DoLogin" }));
    expect(await screen.findByText("AUTH_ON")).toBeTruthy();
    expect(readStoredAuthToken()).toBe("tok-logout-check");

    fireEvent.click(screen.getByRole("button", { name: "DoLogout" }));
    await waitFor(() => {
      expect(screen.getByText("AUTH_OFF")).toBeTruthy();
    });
    expect(readStoredAuthToken()).toBeNull();
    expect(fetchSpy.mock.calls.some(([u]) => String(u).includes("/auth/logout"))).toBe(true);
  });

  it("closes TopNav mobile overflow popover automatically when Bantuan Web is clicked", async () => {
    render(
      <ThemeProvider>
        <AuthContext.Provider value={makeAuth()}>
          <DashboardUiProvider>
            <TelemetryProvider>
              <TopNav />
            </TelemetryProvider>
          </DashboardUiProvider>
        </AuthContext.Provider>
      </ThemeProvider>,
    );

    const overflowTrigger = screen.getByRole("button", { name: "Menu utilitas lainnya" });
    fireEvent.click(overflowTrigger);
    const helpBtn = await screen.findByRole("button", { name: "Bantuan Web" });
    fireEvent.click(helpBtn);

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Bantuan Web" })).toBeNull();
    });
  });

  it("wraps new CSS transition classes inside prefers-reduced-motion: no-preference and fixes 7-col desktop nav", () => {
    const css = readFileSync(path.resolve(process.cwd(), "src/styles.css"), "utf8");
    expect(css).toContain("grid-template-columns: repeat(7, minmax(0, 1fr))");
    expect(css).toContain("--orion-ease: cubic-bezier(0.22, 1, 0.36, 1)");
    expect(css).toContain("--orion-dur-fast: 150ms");
    expect(css).toContain("--orion-dur-base: 200ms");
    expect(css).toContain("--orion-dur-enter: 240ms");

    const markerIdx = css.indexOf("/* ORION GPU-only transition utilities");
    expect(markerIdx).toBeGreaterThan(-1);
    const utilBlock = css.slice(markerIdx);
    const motionIdx = utilBlock.indexOf("@media (prefers-reduced-motion: no-preference)");
    expect(motionIdx).toBeGreaterThan(-1);
    const motionBlock = utilBlock.slice(motionIdx);

    for (const cls of [
      ".orion-fade-up",
      ".orion-tab-enter",
      ".orion-drawer-in",
      ".orion-modal-in",
      ".orion-msg-in",
      ".orion-banner-in",
      ".orion-stagger",
      ".orion-scrim-in",
      ".orion-collapse-in",
      ".orion-live-dot",
      ".orion-card-lift",
      ".orion-press",
      ".orion-chevron",
    ]) {
      expect(motionBlock).toContain(cls);
    }
    expect(css).not.toContain("backdrop-blur");

    const gcuiCss = readFileSync(path.resolve(process.cwd(), "src/styles/gcui.css"), "utf8");
    const gcuiCardMatches = gcuiCss.match(/^\.gcui-interactive-card\s*\{/gm) ?? [];
    expect(gcuiCardMatches).toHaveLength(1);
    expect(gcuiCss).toContain("@media (hover: hover) and (pointer: fine)");
  });

  it("enforces anti-overflow wrapping and requestGenRef finally guard contracts", () => {
    const aiSrc = readFileSync(
      path.resolve(process.cwd(), "src/components/shared/OrionAssistantDrawer.tsx"),
      "utf8",
    );
    expect(aiSrc).toContain("[overflow-wrap:anywhere]");
    expect(aiSrc).toContain("finally {");
    expect(aiSrc).toContain("if (reqGen === requestGenRef.current)");

    const dtcDrawerSrc = readFileSync(
      path.resolve(process.cwd(), "src/components/shared/DtcDetailDrawer.tsx"),
      "utf8",
    );
    expect(dtcDrawerSrc).toContain("[overflow-wrap:anywhere]");
    expect(dtcDrawerSrc).toContain("orion-scrim-in");
  });
});
