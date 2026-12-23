import { createFileRoute } from "@tanstack/react-router";
import { OrionAuthGuard } from "@/components/auth/OrionAuthGuard";
import { ClassicDashboardShell } from "@/components/hmi/ClassicDashboardShell";

export const Route = createFileRoute("/classic")({
  head: () => ({
    meta: [
      { title: "ORION HMI Klasik - Pemantauan Aki & Telemetri Stock Yard" },
      {
        name: "description",
        content:
          "Antarmuka HMI Klasik ORION: peta topologi kelistrikan unit, antrean pemanasan mesin, diagnostik OBD-II, dan kalibrasi node.",
      },
      {
        property: "og:title",
        content: "ORION HMI Klasik - Pemantauan Aki & Telemetri Stock Yard",
      },
      {
        property: "og:description",
        content:
          "Tampilan klasik instrumen ruang kontrol untuk pemantauan telemetri aki 12V dan stok kendaraan Mitsubishi.",
      },
      { property: "og:type", content: "website" },
    ],
  }),
  component: ClassicRoute,
});

function ClassicRoute() {
  return (
    <OrionAuthGuard>
      <ClassicDashboardShell />
    </OrionAuthGuard>
  );
}
