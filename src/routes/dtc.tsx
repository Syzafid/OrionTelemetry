import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { OrionAuthGuard } from "@/components/auth/OrionAuthGuard";
import { OrionLogo } from "@/components/hmi/OrionLogo";
import { DtcDiagnosticsWorkspace } from "@/components/shared/DtcDiagnosticsWorkspace";
import { Toaster } from "@/components/ui/sonner";
import { TelemetryProvider } from "@/context/TelemetryContext";

export const Route = createFileRoute("/dtc")({
  head: () => ({
    meta: [
      { title: "ORION: DTC Diagnostics & Log Riwayat" },
      {
        name: "description",
        content:
          "Pemantauan kode gangguan OBD-II SAE J2012 (P/C/B/U), freeze-frame, dan log riwayat penanganan teknisi.",
      },
    ],
  }),
  component: StandaloneDtcRoute,
});

function StandaloneDtcRoute() {
  return (
    <OrionAuthGuard>
      <TelemetryProvider>
        <div className="min-h-screen bg-background text-foreground">
          <header className="border-b border-hairline bg-card">
            <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
              <div className="flex items-center gap-3">
                <OrionLogo variant="emblem" className="h-7 w-7" />
                <div className="text-sm font-semibold">ORION DTC Diagnostics</div>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <Link
                  to="/gcui/dashboard"
                  search={{ view: "dtc" } as never}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-[2px] border border-input bg-background px-3 font-medium hover:bg-secondary"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Cloud Console</span>
                </Link>
                <Link
                  to="/classic"
                  className="inline-flex min-h-[34px] items-center rounded-[2px] border border-input bg-background px-3 font-medium hover:bg-secondary"
                >
                  HMI Klasik
                </Link>
              </div>
            </div>
          </header>
          <main className="mx-auto max-w-[1440px] p-4 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] sm:p-6">
            <DtcDiagnosticsWorkspace variant="classic" />
          </main>
          <Toaster position="bottom-right" />
        </div>
      </TelemetryProvider>
    </OrionAuthGuard>
  );
}
