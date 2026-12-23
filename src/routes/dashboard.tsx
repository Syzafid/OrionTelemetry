import { lazy, Suspense, useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { LazyMotion, MotionConfig } from "motion/react";
import { motionFeatures } from "@/lib/motion-features";
import { OrionAuthGuard } from "@/components/auth/OrionAuthGuard";
import { OrionLogo } from "@/components/hmi/OrionLogo";
import { Toaster } from "@/components/ui/sonner";
import { useDashboardUi } from "@/context/dashboard-ui-store";
import { TelemetryProvider } from "@/context/TelemetryContext";
import { parseDashboardUiQueryOverride, type DashboardUiId } from "@/lib/dashboard-ui-preference";
import "@/styles/gcui.css";

const LazyClassicDashboardShell = lazy(() => import("@/components/hmi/ClassicDashboardShell"));
const LazyGcuiShell = lazy(() =>
  import("@/components/gcui/GcuiShell").then((mod) => ({ default: mod.GcuiShell })),
);

function GatewayLoadingFallback({ activeUi }: { activeUi: DashboardUiId }) {
  const isGcui = activeUi === "gcui";
  return (
    <div
      role="status"
      aria-live="polite"
      data-gcui-theme={isGcui ? "light" : undefined}
      className={
        isGcui
          ? "gcui-root flex min-h-screen flex-col items-center justify-center gap-3.5 bg-[var(--gc-bg)] px-4 text-[var(--gc-ink)]"
          : "flex min-h-screen flex-col items-center justify-center gap-3.5 bg-background px-4 text-foreground"
      }
    >
      <OrionLogo
        variant="emblem"
        theme={isGcui ? "light" : "dark"}
        mode="svg"
        className="h-11 w-11"
      />
      <p className="text-sm font-medium">
        {isGcui ? "Menyiapkan ORION Cloud Console..." : "Menyiapkan ORION HMI Klasik..."}
      </p>
      <div
        className={
          isGcui ? "gcui-shimmer h-1.5 w-48 rounded-full" : "hmi-shimmer h-1.5 w-48 rounded-full"
        }
      />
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
      <OrionAuthGuard>
        <Suspense fallback={<GatewayLoadingFallback activeUi="classic" />}>
          <LazyClassicDashboardShell />
        </Suspense>
      </OrionAuthGuard>
    );
  }

  return (
    <OrionAuthGuard>
      <TelemetryProvider>
        <MotionConfig reducedMotion="user">
          <LazyMotion features={motionFeatures} strict>
            <Suspense fallback={<GatewayLoadingFallback activeUi="gcui" />}>
              <LazyGcuiShell />
            </Suspense>
            <Toaster position="bottom-right" />
          </LazyMotion>
        </MotionConfig>
      </TelemetryProvider>
    </OrionAuthGuard>
  );
}
