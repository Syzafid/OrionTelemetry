import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import { toast } from "sonner";
import "@/styles/gcui.css";
import { useTelemetry } from "@/context/TelemetryContext";
import { computeDirection, DURATION, EASE_EXIT, EASE_SMOOTH } from "@/lib/motion-tokens";
import { runViewTransition } from "@/lib/view-transition";
import { classifyUnitHealthCategory, computeFleetStatusCounts } from "@/lib/fleet-filter";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  loadGcuiConfigPage,
  loadGcuiDiagnosticsPage,
  loadGcuiDtcPage,
  loadGcuiFleetTablePage,
  loadGcuiMonitoringPage,
  loadGcuiOverviewPage,
  loadGcuiPresencePage,
  loadGcuiWarmupPage,
} from "./gcui-loaders";
import { persistGcuiTheme, readInitialGcuiTheme, type GcuiTheme } from "./gcui-theme";
import { parseGcuiSearchParams, type GcuiViewId } from "./gcui-types";
import { TooltipProvider } from "@/components/ui/tooltip";
import { GcuiExportDialog } from "./GcuiExportDialog";
import { GcuiMobileBottomNav } from "./GcuiMobileBottomNav";
import { GcuiPdiCertificateDialog } from "./GcuiPdiCertificateDialog";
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
const GcuiDtcPage = lazy(loadGcuiDtcPage);
const GcuiPresencePage = lazy(loadGcuiPresencePage);
const GcuiConfigPage = lazy(loadGcuiConfigPage);

const GCUI_VIEW_ORDER: ReadonlyArray<GcuiViewId> = [
  "overview",
  "fleet",
  "monitoring",
  "warmup",
  "diagnostics",
  "dtc",
  "presence",
  "config",
];

const GCUI_VIEW_SHORTCUTS: ReadonlyArray<{ key: string; view: GcuiViewId; label: string }> = [
  { key: "Alt+1", view: "overview", label: "Ringkasan Armada" },
  { key: "Alt+2", view: "fleet", label: "Inventaris Armada" },
  { key: "Alt+3", view: "monitoring", label: "Monitoring & Topologi" },
  { key: "Alt+4", view: "warmup", label: "Antrean Pemanasan" },
  { key: "Alt+5", view: "diagnostics", label: "Diagnostik OBD-II" },
  { key: "Alt+6", view: "dtc", label: "DTC Diagnostics" },
  { key: "Alt+7", view: "presence", label: "Kehadiran & Log" },
  { key: "Alt+8", view: "config", label: "Konfigurasi & Kalibrasi" },
];

function playGcuiCriticalChime(): void {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(660, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.32);
    osc.onended = () => {
      void ctx.close().catch(() => undefined);
    };
  } catch {
    // Abaikan jika browser memblokir AudioContext sebelum interaksi
  }
}

const GCUI_VIEW_VARIANTS = {
  enter: (dir: number) => ({ y: dir * 14, scale: 0.996 }),
  center: {
    y: 0,
    scale: 1,
    transition: { duration: DURATION.view, ease: EASE_SMOOTH },
  },
  exit: (dir: number) => ({
    opacity: 0,
    y: dir * -8,
    transition: { duration: DURATION.instant, ease: EASE_EXIT },
  }),
};

export function GcuiShell() {
  const {
    units,
    configs,
    history,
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
  const [viewDir, setViewDir] = useState<1 | -1>(1);
  const prevViewRef = useRef<GcuiViewId>("overview");
  const mainRef = useRef<HTMLElement | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [registerOpen, setRegisterOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [alarmArmed, setAlarmArmed] = useState(false);
  const [pdiUnitId, setPdiUnitId] = useState<string | null>(null);
  const prevCriticalIdsRef = useRef<Set<string> | null>(null);
  const [exportDialog, setExportDialog] = useState<{
    open: boolean;
    format: "EXCEL" | "CSV";
    unitIds?: string[];
  }>({ open: false, format: "EXCEL" });
  const [drawerUnitId, setDrawerUnitId] = useState<string | null>(null);

  const handleOpenExport = useCallback((format: "EXCEL" | "CSV", unitIds?: string[]) => {
    setExportDialog({
      open: true,
      format,
      ...(unitIds && unitIds.length > 0 ? { unitIds } : {}),
    });
  }, []);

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
      prevViewRef.current = resolved.view;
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
      if (!isEditable && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === "/") {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }
      if (!isEditable && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === "?") {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
        return;
      }
      if (!isEditable && e.altKey && !e.ctrlKey && !e.metaKey) {
        const idx = Number(e.key) - 1;
        if (idx >= 0 && idx < GCUI_VIEW_ORDER.length) {
          e.preventDefault();
          const targetView = GCUI_VIEW_ORDER[idx]!;
          setViewDir(computeDirection(GCUI_VIEW_ORDER.indexOf(prevViewRef.current), idx));
          prevViewRef.current = targetView;
          setActiveView(targetView);
          mainRef.current?.scrollTo?.({ top: 0 });
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(() => {
    const currentCrit = new Set(
      units
        .filter((u) => {
          const critV = configs[u.unit_id]?.crit_v ?? 11.8;
          return u.telemetry.crit_alert || u.telemetry.v_bat < critV;
        })
        .map((u) => u.unit_id),
    );
    const prev = prevCriticalIdsRef.current;
    prevCriticalIdsRef.current = currentCrit;
    if (!alarmArmed || !prev) return;
    const newlyCritical = units.find((u) => currentCrit.has(u.unit_id) && !prev.has(u.unit_id));
    if (newlyCritical) {
      playGcuiCriticalChime();
      toast.warning(
        `Aki Kritis Bay ${newlyCritical.bay}: ${newlyCritical.telemetry.v_bat.toFixed(2)} V`,
      );
    }
  }, [units, configs, alarmArmed]);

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
      const prevView = prevViewRef.current;
      if (prevView !== view) {
        setViewDir(
          computeDirection(GCUI_VIEW_ORDER.indexOf(prevView), GCUI_VIEW_ORDER.indexOf(view)),
        );
        prevViewRef.current = view;
      }
      setActiveView(view);
      mainRef.current?.scrollTo?.({ top: 0 });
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
  const dtcCount = useMemo(
    () =>
      units.filter(
        (u) =>
          (u.telemetry.dtc_cnt ?? 0) > 0 || Boolean(u.telemetry.dtc && u.telemetry.dtc !== "NONE"),
      ).length,
    [units],
  );

  const drawerUnit = useMemo(
    () => (drawerUnitId ? (units.find((u) => u.unit_id === drawerUnitId) ?? null) : null),
    [drawerUnitId, units],
  );
  const pdiUnit = useMemo(
    () => (pdiUnitId ? (units.find((u) => u.unit_id === pdiUnitId) ?? null) : null),
    [pdiUnitId, units],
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
          onOpenRegister={() => setRegisterOpen(true)}
          onOpenExport={(fmt) => handleOpenExport(fmt)}
          onOpenPdiCertificate={(uid) => setPdiUnitId(uid)}
          alarmArmed={alarmArmed}
          onToggleAlarm={() => {
            setAlarmArmed((prev) => {
              const next = !prev;
              toast.info(next ? "Alarm audio kritis diaktifkan" : "Alarm audio kritis dimatikan");
              return next;
            });
          }}
          onOpenShortcuts={() => setShortcutsOpen(true)}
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
            dtcCount={dtcCount}
            lastSyncTime={lastSyncTime}
          />

          <main
            ref={mainRef}
            className="min-w-0 flex-1 overflow-y-auto overflow-x-clip gcui-scroll pb-[calc(5rem+env(safe-area-inset-bottom,0px))] lg:pb-0"
          >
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
                        className="gcui-focus gcui-btn-secondary min-h-[44px] rounded-[6px] px-3 text-xs font-medium lg:min-h-[36px]"
                      >
                        Coba Lagi
                      </button>
                      <button
                        type="button"
                        onClick={() => setDataSource("SIMULATOR")}
                        className="gcui-focus gcui-btn-secondary min-h-[44px] rounded-[6px] px-3 text-xs font-medium lg:min-h-[36px]"
                      >
                        Pakai Simulator
                      </button>
                    </div>
                  }
                />
              </div>
            )}

            <AnimatePresence mode="wait" initial={false} custom={viewDir}>
              <m.div
                key={activeView}
                custom={viewDir}
                variants={GCUI_VIEW_VARIANTS}
                initial="enter"
                animate="center"
                exit="exit"
              >
                <Suspense fallback={<GcuiSkeletonPage variant={skeletonVariant} />}>
                  {activeView === "overview" && (
                    <GcuiOverviewPage
                      onNavigateView={handleNavigateView}
                      onInspectUnit={handleInspectUnit}
                      onOpenRegister={() => setRegisterOpen(true)}
                      onOpenExport={handleOpenExport}
                    />
                  )}
                  {activeView === "fleet" && (
                    <GcuiFleetTablePage
                      gcuiTheme={gcuiTheme}
                      onInspectUnit={handleInspectUnit}
                      onOpenRegister={() => setRegisterOpen(true)}
                      onOpenExport={handleOpenExport}
                      onOpenPdiCertificate={(uid) => setPdiUnitId(uid)}
                    />
                  )}
                  {activeView === "monitoring" && (
                    <GcuiMonitoringPage onNavigateView={handleNavigateView} />
                  )}
                  {activeView === "warmup" && <GcuiWarmupPage onInspectUnit={handleInspectUnit} />}
                  {activeView === "diagnostics" && <GcuiDiagnosticsPage />}
                  {activeView === "dtc" && <GcuiDtcPage />}
                  {activeView === "presence" && (
                    <GcuiPresencePage onInspectUnit={handleInspectUnit} />
                  )}
                  {activeView === "config" && <GcuiConfigPage />}
                </Suspense>
              </m.div>
            </AnimatePresence>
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
          onOpenPdiCertificate={(uid) => setPdiUnitId(uid)}
        />

        <GcuiPdiCertificateDialog
          unit={pdiUnit}
          config={pdiUnit ? configs[pdiUnit.unit_id] : undefined}
          historyPoints={pdiUnit ? history[pdiUnit.unit_id] : undefined}
          isLiveApi={dataSource === "LIVE_API"}
          gcuiTheme={gcuiTheme}
          open={Boolean(pdiUnit)}
          onOpenChange={(open) => {
            if (!open) setPdiUnitId(null);
          }}
        />

        <Dialog open={shortcutsOpen} onOpenChange={setShortcutsOpen}>
          <DialogContent
            data-gcui-theme={gcuiTheme}
            className="gcui-portal border-[var(--gc-border)] bg-[var(--gc-surface)] text-[var(--gc-ink)] shadow-[var(--gc-shadow-md)] sm:max-w-[460px]"
          >
            <DialogHeader>
              <DialogTitle className="text-base font-semibold text-[var(--gc-ink)]">
                Pintasan Keyboard ORION Console
              </DialogTitle>
              <DialogDescription className="text-xs text-[var(--gc-ink-muted)]">
                Navigasi cepat antarhalaman operasional tanpa meninggalkan papan ketik.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] px-3 py-2">
                <span className="text-[var(--gc-ink-secondary)]">
                  Pencarian Cepat Unit &amp; Menu
                </span>
                <kbd className="gcui-mono rounded-[4px] border border-[var(--gc-border)] bg-[var(--gc-surface)] px-2 py-0.5 font-medium">
                  / atau Ctrl+K
                </kbd>
              </div>
              {GCUI_VIEW_SHORTCUTS.map((sc) => (
                <button
                  key={sc.view}
                  type="button"
                  onClick={() => {
                    setShortcutsOpen(false);
                    handleNavigateView(sc.view);
                  }}
                  className="gcui-focus flex w-full items-center justify-between rounded-[6px] border border-[var(--gc-border)] px-3 py-2 text-left transition-colors hover:bg-[var(--gc-hover)]"
                >
                  <span className="font-medium text-[var(--gc-ink)]">{sc.label}</span>
                  <kbd className="gcui-mono rounded-[4px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] px-2 py-0.5 text-[var(--gc-ink-secondary)]">
                    {sc.key}
                  </kbd>
                </button>
              ))}
            </div>
          </DialogContent>
        </Dialog>

        <GcuiRegisterUnitDialog
          open={registerOpen}
          onOpenChange={setRegisterOpen}
          gcuiTheme={gcuiTheme}
        />

        <GcuiExportDialog
          open={exportDialog.open}
          onOpenChange={(open) => setExportDialog((prev) => ({ ...prev, open }))}
          gcuiTheme={gcuiTheme}
          initialFormat={exportDialog.format}
          {...(exportDialog.unitIds ? { initialUnitIds: exportDialog.unitIds } : {})}
        />
      </div>
    </TooltipProvider>
  );
}
