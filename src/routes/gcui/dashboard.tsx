import { createFileRoute } from "@tanstack/react-router";
import { LazyMotion, MotionConfig, domAnimation } from "motion/react";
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
    links: [
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&display=swap",
      },
    ],
  }),
  component: GcuiDashboardRoute,
});

function GcuiDashboardRoute() {
  return (
    <TelemetryProvider>
      <MotionConfig reducedMotion="user">
        <LazyMotion features={domAnimation} strict>
          <GcuiShell />
          <Toaster position="bottom-right" />
        </LazyMotion>
      </MotionConfig>
    </TelemetryProvider>
  );
}
