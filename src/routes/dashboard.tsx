import { lazy, Suspense, useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { LazyMotion, MotionConfig } from "motion/react";
import { loadMotionFeatures } from "@/lib/motion-features";
import { Toaster } from "@/components/ui/sonner";
import { useDashboardUi } from "@/context/dashboard-ui-store";
import { TelemetryProvider } from "@/context/TelemetryContext";
import { parseDashboardUiQueryOverride, type DashboardUiId } from "@/lib/dashboard-ui-preference";
import "@/styles/gcui.css";

const LazyClassicDashboardShell = lazy(() => import("@/components/hmi/ClassicDashboardShell"));
const LazyGcuiShell = lazy(() =>
  import("@/components/gcui/GcuiShell").then((mod) => ({ default: mod.GcuiShell })),
);

function GatewayLoadingFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background px-4 text-foreground"
    >
      <div className="hmi-shimmer h-2 w-48 rounded-full" />
      <span className="num text-xs text-muted-foreground">
        Menyiapkan ruang kerja telemetri ORION
      </span>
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
  component: DashboardGateway,
});

function DashboardGateway() {
  const { primaryUi } = useDashboardUi();
  const [queryOverride, setQueryOverride] = useState<DashboardUiId | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setQueryOverride(parseDashboardUiQueryOverride(window.location.search));
  }, []);

  const activeUi: DashboardUiId = queryOverride ?? primaryUi;

  if (activeUi === "classic") {
    return (
      <Suspense fallback={<GatewayLoadingFallback />}>
        <LazyClassicDashboardShell />
      </Suspense>
    );
  }

  return (
    <TelemetryProvider>
      <MotionConfig reducedMotion="user">
        <LazyMotion features={loadMotionFeatures} strict>
          <Suspense fallback={<GatewayLoadingFallback />}>
            <LazyGcuiShell />
          </Suspense>
          <Toaster position="bottom-right" />
        </LazyMotion>
      </MotionConfig>
    </TelemetryProvider>
  );
}
