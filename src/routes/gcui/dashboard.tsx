import { createFileRoute } from "@tanstack/react-router";
import { LazyMotion, MotionConfig } from "motion/react";
import { motionFeatures } from "@/lib/motion-features";
import { OrionAuthGuard } from "@/components/auth/OrionAuthGuard";
import { Toaster } from "@/components/ui/sonner";
import { TelemetryProvider } from "@/context/TelemetryContext";
import { GcuiShell } from "@/components/gcui/GcuiShell";
import "@/styles/gcui.css";

export const Route = createFileRoute("/gcui/dashboard")({
  head: () => ({
    meta: [
      { title: "ORION Cloud Console - Pemantauan Armada & Aki 12V" },
      {
        name: "description",
        content:
          "ORION Cloud Console bergaya enterprise untuk pemantauan kesehatan aki 12V, diagnostik OBD-II, antrean pemanasan mesin, dan kalibrasi node.",
      },
      { property: "og:title", content: "ORION Cloud Console - Pemantauan Armada & Aki 12V" },
      {
        property: "og:description",
        content: "Konsol operasional armada ORION untuk tim IT dan kepala bengkel gudang stok.",
      },
      { property: "og:type", content: "website" },
    ],
  }),
  component: GcuiDashboardRoute,
});

function GcuiDashboardRoute() {
  return (
    <OrionAuthGuard>
      <TelemetryProvider>
        <MotionConfig reducedMotion="user">
          <LazyMotion features={motionFeatures} strict>
            <GcuiShell />
            <Toaster position="bottom-right" />
          </LazyMotion>
        </MotionConfig>
      </TelemetryProvider>
    </OrionAuthGuard>
  );
}
