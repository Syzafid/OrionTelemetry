import { DtcDiagnosticsWorkspace } from "@/components/shared/DtcDiagnosticsWorkspace";

export function GcuiDtcPage() {
  return (
    <div className="mx-auto max-w-[1440px] p-4 sm:p-6">
      <DtcDiagnosticsWorkspace variant="gcui" />
    </div>
  );
}
