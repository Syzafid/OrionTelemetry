import { lazy, Suspense } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AnimatePresence, LazyMotion, MotionConfig, domAnimation } from "motion/react";
import * as m from "motion/react-m";
import { DURATION, EASE_EXIT, EASE_STANDARD } from "@/lib/motion-tokens";
import {
  loadConfigModule,
  loadDiagnosticsModule,
  loadFleetModule,
  loadPresenceModule,
  loadWarmupQueueModule,
} from "@/lib/hmi-module-loaders";
import { TelemetryProvider, useTelemetry } from "@/context/TelemetryContext";
import { TopNav } from "@/components/hmi/TopNav";
import { ShowroomModule } from "@/components/hmi/ShowroomModule";

const FleetModule = lazy(loadFleetModule);
const WarmupQueueModule = lazy(loadWarmupQueueModule);
const DiagnosticsModule = lazy(loadDiagnosticsModule);
const PresenceModule = lazy(loadPresenceModule);
const ConfigModule = lazy(loadConfigModule);

function ModuleLoadingFallback() {
  return (
    <div role="status" aria-live="polite" className="flex flex-1 min-h-[320px] flex-col gap-3 p-1">
      <span className="sr-only">Memuat tampilan dashboard...</span>
      <div className="panel flex h-12 items-center justify-between gap-3 px-4">
        <div className="hmi-shimmer h-3.5 w-44 rounded-[4px]" />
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

export const Route = createFileRoute("/dashboard")({
  head: () => ({
    meta: [
      { title: "ORION: Dashboard Pemantauan Aki & Telemetri Stock Yard" },
      {
        name: "description",
        content:
          "Dashboard pemantauan ORION: kondisi tegangan aki 12V, jalur kelistrikan unit, antrean pemanasan mesin, dan diagnostik OBD-II di area gudang.",
      },
      { property: "og:title", content: "ORION: Dashboard Pemantauan Aki & Telemetri Stock Yard" },
      {
        property: "og:description",
        content:
          "Dashboard pemantauan ORION: jalur kelistrikan dan sensor tiap kendaraan, antrean pemanasan mesin, diagnostik OBD-II, dan pengaturan node.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Workspace() {
  const { activeModule, dataSource, apiStatus } = useTelemetry();
  return (
    <main className="workspace flex flex-1 min-h-0 flex-col lg:overflow-hidden p-3 sm:p-4 md:p-5">
      {dataSource === "LIVE_API" && apiStatus === "CONNECTING" && (
        <div
          role="status"
          aria-live="polite"
          className="mb-3 flex shrink-0 items-center justify-between gap-2 rounded-[4px] border border-amber/50 bg-amber/10 px-3 py-2 num text-xs text-amber"
        >
          <span>Menghubungkan ke server Live API (MySQL)... Mengambil data terbaru.</span>
        </div>
      )}
      {/* Topologi Kelistrikan & Transduser stays mounted; only its opacity fades in. */}
      <m.div
        data-guide-target="module-01"
        className={activeModule === "01" ? "showroom-host flex-1 min-h-0 flex flex-col" : "hidden"}
        initial={false}
        animate={{ opacity: activeModule === "01" ? 1 : 0 }}
        transition={{ duration: DURATION.quick, ease: EASE_STANDARD }}
      >
        <ShowroomModule active={activeModule === "01"} />
      </m.div>
      <AnimatePresence mode="wait" initial={false}>
        {activeModule !== "01" && (
          <m.div
            key={activeModule}
            data-guide-target={`module-${activeModule}`}
            className="module-host flex flex-1 min-h-0 flex-col lg:overflow-hidden"
            initial={{ opacity: 0, y: 6 }}
            animate={{
              opacity: 1,
              y: 0,
              transition: { duration: DURATION.quick, ease: EASE_STANDARD },
            }}
            exit={{ opacity: 0, transition: { duration: DURATION.instant, ease: EASE_EXIT } }}
          >
            {activeModule === "02" ||
            activeModule === "03" ||
            activeModule === "04" ||
            activeModule === "05" ||
            activeModule === "06" ? (
              <Suspense fallback={<ModuleLoadingFallback />}>
                {activeModule === "02" && <FleetModule />}
                {activeModule === "03" && <WarmupQueueModule />}
                {activeModule === "04" && <DiagnosticsModule />}
                {activeModule === "05" && <PresenceModule />}
                {activeModule === "06" && <ConfigModule />}
              </Suspense>
            ) : null}
          </m.div>
        )}
      </AnimatePresence>
    </main>
  );
}

function Index() {
  return (
    <TelemetryProvider>
      <MotionConfig reducedMotion="user">
        <LazyMotion features={domAnimation} strict>
          <div className="dashboard-shell flex min-h-screen flex-col bg-background lg:h-dvh lg:overflow-hidden">
            <TopNav />
            <Workspace />
          </div>
        </LazyMotion>
      </MotionConfig>
    </TelemetryProvider>
  );
}
