import { useEffect, useMemo, useState } from "react";
import { Download, FileSpreadsheet } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-store";
import { useTelemetry } from "@/context/TelemetryContext";
import { downloadAuthenticatedExport, isLaravelApiUrl } from "@/lib/orion-auth";
import {
  buildExportFilename,
  buildTelemetryCsv,
  formatWibTimestamp,
  resolveExportEndpointUrl,
  resolveExportTimeWindow,
  type ExportFilterConfig,
  type ExportPeriodMode,
  type ExportResolutionMode,
} from "@/lib/battery-analytics";
import { buildFormattedExcelPrettier } from "@/lib/excel-export";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { GcuiTheme } from "./gcui-theme";
import { cn } from "@/lib/utils";

export interface GcuiExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  gcuiTheme: GcuiTheme;
  initialFormat?: "EXCEL" | "CSV";
  initialUnitIds?: string[];
}

const PERIOD_OPTIONS: ReadonlyArray<{ id: ExportPeriodMode; label: string }> = [
  { id: "DAILY", label: "Per Hari" },
  { id: "7_DAYS", label: "7 Hari Terakhir" },
  { id: "MONTHLY", label: "Per Bulan" },
  { id: "YEARLY", label: "Per Tahun" },
  { id: "CUSTOM", label: "Rentang Tanggal" },
  { id: "ALL_TIME", label: "Semua Riwayat" },
];

const RESOLUTION_OPTIONS: ReadonlyArray<{
  id: ExportResolutionMode;
  label: string;
  hint: string;
}> = [
  { id: "RAW", label: "Data Mentah / Siklus", hint: "Audit harian detail" },
  { id: "HOURLY", label: "Ringkasan Per Jam", hint: "Laporan bulanan" },
  { id: "DAILY_SUMMARY", label: "Ringkasan Per Hari", hint: "Rekap tahunan" },
];

export function GcuiExportDialog({
  open,
  onOpenChange,
  gcuiTheme,
  initialFormat = "EXCEL",
  initialUnitIds,
}: GcuiExportDialogProps) {
  const { units, configs, history, tickets, auditLogs, dataSource, apiStatus, apiUrl } =
    useTelemetry();
  const { token, getAuthHeaders } = useAuth();

  const initialWibDate = useMemo(() => formatWibTimestamp(Math.floor(Date.now() / 1000)), []);

  const [format, setFormat] = useState<"EXCEL" | "CSV">(initialFormat);
  const [unitScope, setUnitScope] = useState<"ALL" | "FILTERED" | "CUSTOM">("ALL");
  const [selectedUnitIds, setSelectedUnitIds] = useState<string[]>([]);
  const [period, setPeriod] = useState<ExportPeriodMode>("DAILY");
  const [date, setDate] = useState(initialWibDate.slice(0, 10));
  const [month, setMonth] = useState(initialWibDate.slice(0, 7));
  const [year, setYear] = useState(initialWibDate.slice(0, 4));
  const [startDate, setStartDate] = useState(initialWibDate.slice(0, 10));
  const [endDate, setEndDate] = useState(initialWibDate.slice(0, 10));
  const [resolution, setResolution] = useState<ExportResolutionMode>("RAW");

  useEffect(() => {
    if (!open) return;
    setFormat(initialFormat);
    if (initialUnitIds && initialUnitIds.length > 0 && initialUnitIds.length < units.length) {
      setUnitScope("FILTERED");
      setSelectedUnitIds(initialUnitIds);
    } else {
      setUnitScope("ALL");
      setSelectedUnitIds(units.map((u) => u.unit_id));
    }
  }, [open, initialFormat, initialUnitIds, units]);

  const handlePeriodChange = (nextPeriod: ExportPeriodMode) => {
    setPeriod(nextPeriod);
    if (nextPeriod === "MONTHLY") {
      setResolution("HOURLY");
    } else if (nextPeriod === "YEARLY") {
      setResolution("DAILY_SUMMARY");
    } else if (nextPeriod === "DAILY" || nextPeriod === "7_DAYS") {
      setResolution("RAW");
    }
  };

  const toggleManualUnit = (unitId: string) => {
    setSelectedUnitIds((prev) =>
      prev.includes(unitId) ? prev.filter((id) => id !== unitId) : [...prev, unitId],
    );
  };

  const targetUnits = useMemo(() => {
    if (unitScope === "ALL") return units;
    const set = new Set(selectedUnitIds);
    return units.filter((u) => set.has(u.unit_id));
  }, [unitScope, selectedUnitIds, units]);

  const targetUnitParam = useMemo(() => {
    if (unitScope === "ALL" || targetUnits.length === units.length) return "ALL";
    return targetUnits.map((u) => u.unit_id).join(",");
  }, [unitScope, targetUnits, units.length]);

  const handleExecuteExport = () => {
    if (unitScope === "CUSTOM" && targetUnits.length === 0) {
      toast.error("Pilih minimal 1 unit kendaraan untuk diekspor");
      return;
    }

    const filterConfig: ExportFilterConfig = {
      period,
      date,
      month,
      year,
      startDate,
      endDate,
      resolution,
      limit: period === "ALL_TIME" ? 2500 : 0,
    };

    if (dataSource === "LIVE_API" && apiStatus === "CONNECTED") {
      const endpoint = format === "EXCEL" ? "export_excel.php" : "export_csv.php";
      const url = resolveExportEndpointUrl(apiUrl, endpoint, targetUnitParam, filterConfig);
      if (isLaravelApiUrl(apiUrl) || token) {
        const ext = format === "EXCEL" ? "xls" : "csv";
        const fallbackName = buildExportFilename(
          format === "EXCEL" ? "ORION_TELEMETRY_REPORT" : "ORION_TELEMETRY",
          targetUnitParam,
          resolveExportTimeWindow(filterConfig),
          ext,
        );
        void downloadAuthenticatedExport(url, getAuthHeaders(), fallbackName).then((res) => {
          if (res.ok) {
            toast.success(`Mengunduh laporan ${format} dari Live Server`);
          } else {
            toast.error(res.message ?? `Gagal mengunduh laporan ${format}`);
          }
        });
        onOpenChange(false);
        return;
      }
      const a = document.createElement("a");
      a.href = url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      toast.success(`Mengunduh laporan ${format} dari Live Server`);
      onOpenChange(false);
      return;
    }

    const windowInfo = resolveExportTimeWindow(filterConfig);
    if (format === "EXCEL") {
      const xls = buildFormattedExcelPrettier(targetUnits, configs, history, "ALL", {
        isLiveApi: dataSource === "LIVE_API",
        tickets,
        auditLogs,
        ...filterConfig,
      });
      const blob = new Blob([xls], { type: "application/vnd.ms-excel;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = buildExportFilename(
        "ORION_TELEMETRY_REPORT",
        targetUnitParam,
        windowInfo,
        "xls",
      );
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success(`Laporan Excel (${targetUnits.length} unit) diunduh`);
    } else {
      const csv = buildTelemetryCsv(targetUnits, history, "ALL", {
        isLiveApi: dataSource === "LIVE_API",
        ...filterConfig,
      });
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = buildExportFilename("ORION_TELEMETRY", targetUnitParam, windowInfo, "csv");
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success(`Laporan CSV (${targetUnits.length} unit) diunduh`);
    }

    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-gcui-theme={gcuiTheme}
        className="gcui-portal border-[var(--gc-border)] bg-[var(--gc-surface)] text-[var(--gc-ink)] sm:max-w-[580px]"
      >
        <DialogHeader>
          <DialogTitle className="text-base font-medium text-[var(--gc-ink)]">
            Konfigurasi Ekspor Laporan Telemetri
          </DialogTitle>
          <DialogDescription className="text-xs text-[var(--gc-ink-muted)]">
            Pilih format, rentang waktu, resolusi agregasi, serta cakupan unit kendaraan.
            {dataSource === "LIVE_API" && apiStatus === "CONNECTED"
              ? " Terhubung langsung ke generator server Live API."
              : " Menggunakan snapshot lokal yang sedang tampil."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-xs">
          {/* Format */}
          <div className="space-y-1.5">
            <span className="font-medium text-[var(--gc-ink-secondary)]">Format Dokumen</span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setFormat("EXCEL")}
                className={cn(
                  "gcui-focus inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium",
                  format === "EXCEL"
                    ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
                    : "border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]",
                )}
              >
                <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Excel Workbook (.xls)</span>
              </button>
              <button
                type="button"
                onClick={() => setFormat("CSV")}
                className={cn(
                  "gcui-focus inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium",
                  format === "CSV"
                    ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
                    : "border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]",
                )}
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>CSV (.csv)</span>
              </button>
            </div>
          </div>

          {/* Period + Conditional Inputs */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="font-medium text-[var(--gc-ink-secondary)]">Periode Data</span>
              <select
                aria-label="Periode ekspor laporan"
                value={period}
                onChange={(e) => handlePeriodChange(e.target.value as ExportPeriodMode)}
                className="gcui-focus gcui-control h-10 w-full rounded-[6px] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)]"
              >
                {PERIOD_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="font-medium text-[var(--gc-ink-secondary)]">Resolusi Baris</span>
              <select
                aria-label="Resolusi agregasi laporan"
                value={resolution}
                onChange={(e) => setResolution(e.target.value as ExportResolutionMode)}
                className="gcui-focus gcui-control h-10 w-full rounded-[6px] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)]"
              >
                {RESOLUTION_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label} ({opt.hint})
                  </option>
                ))}
              </select>
            </label>
          </div>

          {period === "DAILY" && (
            <label className="block space-y-1">
              <span className="font-medium text-[var(--gc-ink-secondary)]">Tanggal (WIB)</span>
              <input
                type="date"
                aria-label="Tanggal ekspor harian"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="gcui-focus gcui-control h-10 w-full rounded-[6px] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)]"
              />
            </label>
          )}

          {period === "MONTHLY" && (
            <label className="block space-y-1">
              <span className="font-medium text-[var(--gc-ink-secondary)]">Bulan Laporan</span>
              <input
                type="month"
                aria-label="Bulan ekspor laporan"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="gcui-focus gcui-control h-10 w-full rounded-[6px] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)]"
              />
            </label>
          )}

          {period === "YEARLY" && (
            <label className="block space-y-1">
              <span className="font-medium text-[var(--gc-ink-secondary)]">Tahun</span>
              <input
                type="number"
                min={2024}
                max={2035}
                aria-label="Tahun ekspor laporan"
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className="gcui-focus gcui-control h-10 w-full rounded-[6px] bg-[var(--gc-surface)] px-2.5 gcui-mono text-xs text-[var(--gc-ink)]"
              />
            </label>
          )}

          {period === "CUSTOM" && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="font-medium text-[var(--gc-ink-secondary)]">Dari Tanggal</span>
                <input
                  type="date"
                  aria-label="Tanggal mulai ekspor"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="gcui-focus gcui-control h-10 w-full rounded-[6px] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)]"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-medium text-[var(--gc-ink-secondary)]">Sampai Tanggal</span>
                <input
                  type="date"
                  aria-label="Tanggal akhir ekspor"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="gcui-focus gcui-control h-10 w-full rounded-[6px] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)]"
                />
              </label>
            </div>
          )}

          {/* Unit Scope */}
          <div className="space-y-2 border-t border-[var(--gc-border)] pt-3">
            <span className="font-medium text-[var(--gc-ink-secondary)]">Cakupan Unit</span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setUnitScope("ALL");
                  setSelectedUnitIds(units.map((u) => u.unit_id));
                }}
                className={cn(
                  "gcui-focus min-h-[36px] rounded-[6px] border px-3 text-xs font-medium",
                  unitScope === "ALL"
                    ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
                    : "border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)]",
                )}
              >
                Semua Unit ({units.length})
              </button>
              {initialUnitIds &&
                initialUnitIds.length > 0 &&
                initialUnitIds.length < units.length && (
                  <button
                    type="button"
                    onClick={() => {
                      setUnitScope("FILTERED");
                      setSelectedUnitIds(initialUnitIds);
                    }}
                    className={cn(
                      "gcui-focus min-h-[36px] rounded-[6px] border px-3 text-xs font-medium",
                      unitScope === "FILTERED"
                        ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
                        : "border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)]",
                    )}
                  >
                    Sesuai Filter/Pilihan ({initialUnitIds.length})
                  </button>
                )}
              <button
                type="button"
                onClick={() => setUnitScope("CUSTOM")}
                className={cn(
                  "gcui-focus min-h-[36px] rounded-[6px] border px-3 text-xs font-medium",
                  unitScope === "CUSTOM"
                    ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
                    : "border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)]",
                )}
              >
                Pilih Manual ({selectedUnitIds.length})
              </button>
            </div>

            {unitScope === "CUSTOM" && (
              <div className="max-h-36 overflow-y-auto rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] p-2">
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {units.map((u) => {
                    const checked = selectedUnitIds.includes(u.unit_id);
                    return (
                      <label
                        key={u.unit_id}
                        className="flex cursor-pointer items-center gap-2 rounded-[4px] px-2 py-1 hover:bg-[var(--gc-hover)]"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleManualUnit(u.unit_id)}
                          className="h-4 w-4 rounded-[2px] border border-[var(--gc-control-border)] accent-[var(--gc-primary)]"
                        />
                        <span className="truncate gcui-mono text-xs text-[var(--gc-ink)]">
                          {u.bay} · {u.model}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="gap-2 pt-2">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="gcui-focus gcui-btn-secondary min-h-[40px] rounded-[6px] px-4 text-xs font-medium"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={handleExecuteExport}
            className="gcui-focus gcui-btn-primary inline-flex min-h-[40px] items-center gap-1.5 rounded-[6px] px-4 text-xs font-medium"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              Unduh {format} ({targetUnits.length} Unit)
            </span>
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
