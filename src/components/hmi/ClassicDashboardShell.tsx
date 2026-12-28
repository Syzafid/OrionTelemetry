import { lazy, Suspense, useEffect } from "react";
import { AnimatePresence, LazyMotion, MotionConfig } from "motion/react";
import * as m from "motion/react-m";
import { motionFeatures } from "@/lib/motion-features";
import { DURATION, EASE_EXIT, EASE_SMOOTH } from "@/lib/motion-tokens";
import { Toaster } from "@/components/ui/sonner";
import {
  loadConfigModule,
  loadDiagnosticsModule,
  loadDtcModule,
  loadFleetModule,
  loadPresenceModule,
  loadWarmupQueueModule,
} from "@/lib/hmi-module-loaders";
import { TelemetryProvider, useTelemetry } from "@/context/TelemetryContext";
import { TopNav } from "@/components/hmi/TopNav";
import { OrionLogo } from "@/components/hmi/OrionLogo";
import { ShowroomModule } from "@/components/hmi/ShowroomModule";

const FleetModule = lazy(loadFleetModule);
const WarmupQueueModule = lazy(loadWarmupQueueModule);
const DiagnosticsModule = lazy(loadDiagnosticsModule);
const PresenceModule = lazy(loadPresenceModule);
const ConfigModule = lazy(loadConfigModule);
const DtcModule = lazy(loadDtcModule);

function ModuleLoadingFallback() {
  return (
    <div role="status" aria-live="polite" className="flex flex-1 min-h-[320px] flex-col gap-3 p-1">
      <span className="sr-only">Memuat modul dashboard</span>
      <div className="panel flex h-12 items-center justify-between gap-3 px-4">
        <div className="flex items-center gap-2.5">
          <OrionLogo variant="emblem" animated="loading" className="h-6 w-6 shrink-0" />
          <div className="hmi-shimmer h-3.5 w-40 rounded-[4px]" />
        </div>
        <div className="flex items-center gap-2">
          <div className="hmi-shimmer h-6 w-20 rounded-[4px]" />
          <div className="hmi-shimmer h-6 w-20 rounded-[4px]" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="panel space-y-2.5 p-4">
            <div className="hmi-shimmer h-3 w-24 rounded-[4px]" />
            <div className="hmi-shimmer h-6 w-32 rounded-[4px]" />
            <div className="hmi-shimmer h-3 w-full rounded-[4px]" />
          </div>
        ))}
      </div>
      <div className="panel flex-1 min-h-[180px] space-y-3 p-4">
        <div className="hmi-shimmer h-4 w-56 rounded-[4px]" />
        <div className="hmi-shimmer h-3 w-full rounded-[4px]" />
        <div className="hmi-shimmer h-3 w-5/6 rounded-[4px]" />
        <div className="hmi-shimmer h-28 w-full rounded-[4px]" />
      </div>
    </div>
  );
}

const MODULE_PANEL_VARIANTS = {
  enter: (dir: number) => ({ x: dir * 18, scale: 0.996 }),
  center: {
    x: 0,
    scale: 1,
    transition: { duration: DURATION.view, ease: EASE_SMOOTH },
  },
  exit: (dir: number) => ({
    opacity: 0,
    x: dir * -10,
    transition: { duration: DURATION.instant, ease: EASE_EXIT },
  }),
};

function Workspace() {
  const { activeModule, moduleTransitionDir, dataSource, apiStatus, selectUnit, setActiveModule } =
    useTelemetry();

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const unitParam = params.get("unit")?.trim();
    if (unitParam) {
      selectUnit(unitParam);
    }
    const modParam = params.get("module")?.trim().toLowerCase();
    const metricParam = params.get("metric")?.trim();
    if (modParam === "diagnostics" || modParam === "obd" || modParam === "04" || metricParam) {
      setActiveModule("04");
    }
  }, [selectUnit, setActiveModule]);
  return (
    <main className="workspace flex flex-1 min-h-0 flex-col overflow-x-clip lg:overflow-hidden p-3 sm:p-4 md:p-5">
      {dataSource === "LIVE_API" && apiStatus === "CONNECTING" && (
        <div
          role="status"
          aria-live="polite"
          className="mb-3 flex shrink-0 items-center justify-between gap-2 rounded-[4px] border border-amber/50 bg-amber/10 px-3 py-2 num text-xs text-amber"
        >
          <span>Menghubungkan ke server Live API (MySQL)... Mengambil data terbaru.</span>
        </div>
      )}
      {/* Topologi Kelistrikan & Transduser stays mounted; horizontal settle + opacity fade. */}
      <m.div
        data-guide-target="module-01"
        className={activeModule === "01" ? "showroom-host flex-1 min-h-0 flex flex-col" : "hidden"}
        initial={false}
        animate={{
          opacity: activeModule === "01" ? 1 : 0,
          x: activeModule === "01" ? 0 : -12,
        }}
        transition={{ duration: DURATION.view, ease: EASE_SMOOTH }}
      >
        <ShowroomModule active={activeModule === "01"} />
      </m.div>
      <AnimatePresence mode="wait" initial={false} custom={moduleTransitionDir}>
        {activeModule !== "01" && (
          <m.div
            key={activeModule}
            custom={moduleTransitionDir}
            variants={MODULE_PANEL_VARIANTS}
            initial="enter"
            animate="center"
            exit="exit"
            data-guide-target={`module-${activeModule}`}
            className="module-host flex flex-1 min-h-0 flex-col lg:overflow-hidden"
          >
            {activeModule === "02" ||
            activeModule === "03" ||
            activeModule === "04" ||
            activeModule === "05" ||
            activeModule === "06" ||
            activeModule === "07" ? (
              <Suspense fallback={<ModuleLoadingFallback />}>
                {activeModule === "02" && <FleetModule />}
                {activeModule === "03" && <WarmupQueueModule />}
                {activeModule === "04" && <DiagnosticsModule />}
                {activeModule === "05" && <PresenceModule />}
                {activeModule === "06" && <ConfigModule />}
                {activeModule === "07" && (
                  <div className="min-h-0 flex-1 overflow-y-auto pr-1">
                    <DtcModule />
                  </div>
                )}
              </Suspense>
            ) : null}
          </m.div>
        )}
      </AnimatePresence>
    </main>
  );
}

/**
 * Complete Classic HMI workbench shell rendered at `/classic` and `/dashboard` when primary UI is `classic`.
 */
export function ClassicDashboardShell() {
  return (
    <TelemetryProvider>
      <MotionConfig reducedMotion="user">
        <LazyMotion features={motionFeatures} strict>
          <div className="dashboard-shell flex min-h-screen flex-col bg-background lg:h-dvh lg:overflow-hidden">
            <TopNav />
            <Workspace />
          </div>
          <Toaster position="bottom-right" />
        </LazyMotion>
      </MotionConfig>
    </TelemetryProvider>
  );
}

export default ClassicDashboardShell;
