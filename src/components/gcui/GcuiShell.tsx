import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import * as m from "motion/react-m";
import "@/styles/gcui.css";
import { useTelemetry } from "@/context/TelemetryContext";
import { runViewTransition } from "@/lib/view-transition";
import { classifyUnitHealthCategory, computeFleetStatusCounts } from "@/lib/fleet-filter";
import {
  loadGcuiConfigPage,
  loadGcuiDiagnosticsPage,
  loadGcuiFleetTablePage,
  loadGcuiMonitoringPage,
  loadGcuiOverviewPage,
  loadGcuiPresencePage,
  loadGcuiWarmupPage,
} from "./gcui-loaders";
import { persistGcuiTheme, readInitialGcuiTheme, type GcuiTheme } from "./gcui-theme";
import { parseGcuiSearchParams, type GcuiViewId } from "./gcui-types";
import { TooltipProvider } from "@/components/ui/tooltip";
import { GcuiMobileBottomNav } from "./GcuiMobileBottomNav";
import { GcuiNoticeBanner, GcuiPrintHeader, GcuiSkeletonPage } from "./GcuiPrimitives";
import { GcuiRegisterUnitDialog } from "./GcuiRegisterUnitDialog";
import { GcuiSidebar } from "./GcuiSidebar";
import { GcuiTopBar } from "./GcuiTopBar";
import { GcuiUnitDrawer } from "./GcuiUnitDrawer";

const GcuiOverviewPage = lazy(loadGcuiOverviewPage);
const GcuiFleetTablePage = lazy(loadGcuiFleetTablePage);
const GcuiMonitoringPage = lazy(loadGcuiMonitoringPage);
const GcuiWarmupPage = lazy(loadGcuiWarmupPage);
const GcuiDiagnosticsPage = lazy(loadGcuiDiagnosticsPage);
const GcuiPresencePage = lazy(loadGcuiPresencePage);
const GcuiConfigPage = lazy(loadGcuiConfigPage);

export function GcuiShell() {
  const {
    units,
    configs,
    selectUnit,
    setFleetScale,
    dataSource,
    apiStatus,
    lastSyncTime,
    pollNow,
    setDataSource,
  } = useTelemetry();

  // Match SSR initial render ("light") first to avoid React #418 hydration mismatch, then sync saved preference.
  const [gcuiTheme, setGcuiTheme] = useState<GcuiTheme>("light");
  const [activeView, setActiveView] = useState<GcuiViewId>("overview");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [registerOpen, setRegisterOpen] = useState(false);
  const [drawerUnitId, setDrawerUnitId] = useState<string | null>(null);

  useEffect(() => {
    const saved = readInitialGcuiTheme();
    if (saved !== "light") {
      setGcuiTheme(saved);
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const resolved = parseGcuiSearchParams(window.location.search);
    if (resolved.requires12Scale) {
      setFleetScale(12);
    }
    if (resolved.unitId) {
      selectUnit(resolved.unitId);
    }
    if (resolved.view) {
      setActiveView(resolved.view);
    }
  }, [selectUnit, setFleetScale]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
        return;
      }
      if (!isEditable && e.key === "/") {
        e.preventDefault();
        setSearchOpen(true);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const handleToggleTheme = useCallback(() => {
    runViewTransition(() => {
      setGcuiTheme((prev) => {
        const next: GcuiTheme = prev === "light" ? "dark" : "light";
        persistGcuiTheme(next);
        return next;
      });
    });
  }, []);

  const handleToggleSidebar = useCallback(() => {
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setMobileNavOpen((prev) => !prev);
    } else {
      setSidebarCollapsed((prev) => !prev);
    }
  }, []);

  const handleNavigateView = useCallback(
    (view: GcuiViewId, unitId?: string) => {
      setActiveView(view);
      if (unitId) {
        selectUnit(unitId);
      }
      if (typeof window !== "undefined") {
        const params = new URLSearchParams(window.location.search);
        params.set("view", view);
        if (unitId) params.set("unit", unitId);
        const nextUrl = `${window.location.pathname}?${params.toString()}`;
        window.history.replaceState({}, "", nextUrl);
      }
    },
    [selectUnit],
  );

  const handleInspectUnit = useCallback(
    (unitId: string) => {
      selectUnit(unitId);
      setDrawerUnitId(unitId);
    },
    [selectUnit],
  );

  const statusCounts = useMemo(() => computeFleetStatusCounts(units, configs), [units, configs]);
  const warmupCount = useMemo(
    () =>
      units.filter((u) => {
        const critV = configs[u.unit_id]?.crit_v ?? 11.8;
        return classifyUnitHealthCategory(u, critV) !== "HEALTHY";
      }).length,
    [units, configs],
  );

  const drawerUnit = useMemo(
    () => (drawerUnitId ? (units.find((u) => u.unit_id === drawerUnitId) ?? null) : null),
    [drawerUnitId, units],
  );

  const skeletonVariant =
    activeView === "fleet" || activeView === "warmup" || activeView === "presence"
      ? "table"
      : activeView === "overview"
        ? "overview"
        : "detail";

  return (
    <TooltipProvider delayDuration={200}>
      <div
        data-gcui-theme={gcuiTheme}
        className="gcui-root flex min-h-screen flex-col lg:h-screen lg:overflow-hidden"
      >
        <GcuiTopBar
          gcuiTheme={gcuiTheme}
          onToggleTheme={handleToggleTheme}
          onToggleSidebar={handleToggleSidebar}
          activeView={activeView}
          onNavigateView={(view) => handleNavigateView(view)}
          onSelectUnitForDrawer={handleInspectUnit}
          searchOpen={searchOpen}
          onSearchOpenChange={setSearchOpen}
        />

        <div className="flex min-h-0 flex-1">
          <GcuiSidebar
            gcuiTheme={gcuiTheme}
            activeView={activeView}
            onSelectView={(view) => handleNavigateView(view)}
            onInspectUnit={handleInspectUnit}
            collapsed={sidebarCollapsed}
            onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
            mobileOpen={mobileNavOpen}
            onMobileOpenChange={setMobileNavOpen}
            criticalCount={statusCounts.CRITICAL}
            warmupCount={warmupCount}
            lastSyncTime={lastSyncTime}
          />

          <main className="min-w-0 flex-1 overflow-y-auto gcui-scroll pb-20 lg:pb-0">
            <GcuiPrintHeader lastSyncTime={lastSyncTime} />

            {dataSource === "LIVE_API" && apiStatus === "FALLBACK_ERROR" && (
              <div className="gcui-no-print px-4 pt-4 sm:px-6">
                <GcuiNoticeBanner
                  tone="warning"
                  title="Koneksi Live API Mengalami Gangguan"
                  message="Menampilkan snapshot terakhir yang tersimpan lokal. Coba segarkan koneksi atau beralih ke Simulator untuk uji offline."
                  action={
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={pollNow}
                        className="gcui-focus gcui-btn-secondary min-h-[44px] rounded-[4px] px-3 text-xs font-medium lg:min-h-[36px]"
                      >
                        Coba Lagi
                      </button>
                      <button
                        type="button"
                        onClick={() => setDataSource("SIMULATOR")}
                        className="gcui-focus gcui-btn-secondary min-h-[44px] rounded-[4px] px-3 text-xs font-medium lg:min-h-[36px]"
                      >
                        Pakai Simulator
                      </button>
                    </div>
                  }
                />
              </div>
            )}

            <Suspense fallback={<GcuiSkeletonPage variant={skeletonVariant} />}>
              <m.div
                key={activeView}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.15, ease: [0.2, 0, 0, 1] }}
              >
                {activeView === "overview" && (
                  <GcuiOverviewPage
                    onNavigateView={handleNavigateView}
                    onInspectUnit={handleInspectUnit}
                    onOpenRegister={() => setRegisterOpen(true)}
                  />
                )}
                {activeView === "fleet" && (
                  <GcuiFleetTablePage
                    gcuiTheme={gcuiTheme}
                    onInspectUnit={handleInspectUnit}
                    onOpenRegister={() => setRegisterOpen(true)}
                  />
                )}
                {activeView === "monitoring" && (
                  <GcuiMonitoringPage onNavigateView={handleNavigateView} />
                )}
                {activeView === "warmup" && <GcuiWarmupPage onInspectUnit={handleInspectUnit} />}
                {activeView === "diagnostics" && <GcuiDiagnosticsPage />}
                {activeView === "presence" && <GcuiPresencePage />}
                {activeView === "config" && <GcuiConfigPage />}
              </m.div>
            </Suspense>
          </main>
        </div>

        <GcuiMobileBottomNav
          activeView={activeView}
          onSelectView={(view) => handleNavigateView(view)}
          onOpenMenu={() => setMobileNavOpen(true)}
          criticalCount={statusCounts.CRITICAL}
          warmupCount={warmupCount}
        />

        <GcuiUnitDrawer
          unit={drawerUnit}
          gcuiTheme={gcuiTheme}
          open={Boolean(drawerUnit)}
          onOpenChange={(open) => {
            if (!open) setDrawerUnitId(null);
          }}
          onNavigateView={handleNavigateView}
        />

        <GcuiRegisterUnitDialog
          open={registerOpen}
          onOpenChange={setRegisterOpen}
          gcuiTheme={gcuiTheme}
        />
      </div>
    </TooltipProvider>
  );
}
