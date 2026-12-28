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
          <header className="border-b border-hairline bg-card pt-[env(safe-area-inset-top,0px)]">
            <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-3 py-2.5 sm:px-6 sm:py-3">
              <Link
                to="/gcui/dashboard"
                search={{ view: "dtc" } as never}
                className="group flex min-w-0 items-center gap-2.5 rounded-[2px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <OrionLogo variant="emblem" animated="idle" className="h-7 w-7 shrink-0" />
                <div className="truncate text-sm font-semibold">ORION DTC Diagnostics</div>
              </Link>
              <div className="flex shrink-0 items-center gap-2 text-xs">
                <Link
                  to="/gcui/dashboard"
                  search={{ view: "dtc" } as never}
                  className="orion-press inline-flex min-h-[44px] items-center gap-1.5 rounded-[2px] border border-input bg-background px-3 font-medium transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[34px]"
                >
                  <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Cloud Console</span>
                </Link>
                <Link
                  to="/classic"
                  className="orion-press inline-flex min-h-[44px] items-center rounded-[2px] border border-input bg-background px-3 font-medium transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[34px]"
                >
                  HMI Klasik
                </Link>
              </div>
            </div>
          </header>
          <main className="orion-tab-enter mx-auto max-w-[1440px] p-4 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] sm:p-6">
            <DtcDiagnosticsWorkspace variant="classic" />
          </main>
          <Toaster position="bottom-right" />
        </div>
      </TelemetryProvider>
    </OrionAuthGuard>
  );
}
