import { useState } from "react";
import { Check, CheckCircle2, Copy, Download, Printer, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import {
  DEFAULT_CONFIG,
  getUnitConnectionState,
  voltageHistory,
  type PiggybackConfig,
  type VehicleUnit,
  type VoltagePoint,
} from "@/data/mockTelemetry";
import { computeBatteryPrediction } from "@/lib/battery-analytics";
import {
  buildVoltageSeriesCsv,
  copyTextToClipboard,
  downloadCsvFile,
  toLocalIsoDate,
} from "@/lib/log-filters";
import { resolveUnitVinMetadata } from "@/lib/vin-decoder";
import { OrionLogo } from "@/components/hmi/OrionLogo";
import { UnitQrCode } from "@/components/hmi/UnitQrCode";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { buildGcuiDeepLinkUrl } from "./gcui-types";
import type { GcuiTheme } from "./gcui-theme";
import { GcuiStatusPill } from "./GcuiPrimitives";
import { cn } from "@/lib/utils";

interface GcuiPdiCertificateDialogProps {
  unit: VehicleUnit | null;
  config?: PiggybackConfig | undefined;
  historyPoints?: ReadonlyArray<VoltagePoint> | undefined;
  isLiveApi: boolean;
  gcuiTheme: GcuiTheme;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Print-ready 6-row Indonesian PDI inspection certificate dialog for ORION Cloud Console.
 */
export function GcuiPdiCertificateDialog({
  unit,
  config,
  historyPoints,
  isLiveApi,
  gcuiTheme,
  open,
  onOpenChange,
}: GcuiPdiCertificateDialogProps) {
  const [linkCopied, setLinkCopied] = useState(false);

  if (!unit) return null;

  const cfg = config ?? DEFAULT_CONFIG(unit.unit_id);
  const t = unit.telemetry;
  const conn = getUnitConnectionState(unit, isLiveApi);
  const series: VoltagePoint[] =
    historyPoints && historyPoints.length > 0
      ? historyPoints.map((pt) => ({ ...pt }))
      : isLiveApi
        ? [{ t: "LIVE", v: t.v_bat }]
        : voltageHistory(t.v_bat, t.engine_on);
  const prediction = computeBatteryPrediction(
    series,
    t.v_bat,
    cfg.crit_v,
    t.engine_on,
    t.rtc_temp_c,
  );
  const vinMeta = resolveUnitVinMetadata(unit);
  const deepLinkUrl = buildGcuiDeepLinkUrl(unit.unit_id, "monitoring");

  const checklist = [
    {
      parameter: "Tegangan Baterai Terbuka (OCV & Komp. 25°C)",
      reading: `${t.v_bat.toFixed(2)} V (Komp. 25°C: ${prediction.compensatedV25.toFixed(2)} V · SOC ${prediction.tempCompensatedSocPct}%)`,
      target: ">= 12.20 V",
      passed: t.v_bat >= 12.2,
    },
    {
      parameter: "Kalibrasi Node ADC (ESP32 Pin 34)",
      reading: `${t.adc_raw_mv} mV`,
      target: "1800 - 2800 mV",
      passed: t.adc_raw_mv >= 1800 && t.adc_raw_mv <= 2800,
    },
    {
      parameter: "Arus Kuras Parasitik Deep-Sleep (Shunt R5 10 Ohm)",
      reading: `${t.shunt_sleep_ua} uA`,
      target: "<= 500 uA",
      passed: t.shunt_sleep_ua <= 500,
    },
    {
      parameter: "Memori Kode Kerusakan ECU OBD-II (Mode 03)",
      reading: t.dtc || "NONE",
      target: "NONE / 0 DTC",
      passed: t.dtc_cnt === 0 && (t.dtc === "NONE" || !t.dtc),
    },
    {
      parameter: "Jalur Komunikasi TWAI / CAN-Bus (500 kbps)",
      reading: t.can_ok === false ? "OFFLINE / Periksa Jalur CAN" : "ONLINE (TWAI 500 kbps)",
      target: "ONLINE / OK",
      passed: t.can_ok !== false,
    },
    {
      parameter: "Suhu Kabin DS3231SN & Beban Termal Arrhenius",
      reading: `${t.rtc_temp_c.toFixed(1)} °C (Faktor ${prediction.thermalFactor.toFixed(2)}x)`,
      target: "< 60.0 °C",
      passed: t.rtc_temp_c < 60.0,
    },
  ];

  const isOverallPassed = checklist.every((item) => item.passed);

  const handleCopyDeepLink = async () => {
    const ok = await copyTextToClipboard(deepLinkUrl);
    if (ok) {
      setLinkCopied(true);
      toast.success(`Tautan unit ${unit.unit_id} disalin`);
      setTimeout(() => setLinkCopied(false), 1800);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-gcui-theme={gcuiTheme}
        className="gcui-portal max-h-[90dvh] overflow-y-auto gcui-scroll border-[var(--gc-border)] bg-[var(--gc-surface)] text-[var(--gc-ink)] shadow-[var(--gc-shadow-md)] sm:max-w-[680px]"
      >
        <DialogHeader className="border-b border-[var(--gc-border)] pb-4">
          <div className="flex flex-wrap items-start justify-between gap-4 pr-6">
            <div className="flex items-start gap-3">
              <OrionLogo
                variant="emblem"
                theme={gcuiTheme}
                mode="svg"
                className="h-10 w-10 shrink-0"
              />
              <div>
                <p className="gcui-mono text-xs text-[var(--gc-ink-muted)]">
                  ORION TELEMETRY · DIPO STOCK YARD
                </p>
                <DialogTitle className="mt-0.5 text-base font-semibold text-[var(--gc-ink)]">
                  Sertifikat Inspeksi PDI Kendaraan
                </DialogTitle>
                <DialogDescription className="text-xs text-[var(--gc-ink-muted)]">
                  Laporan kesiapan kelistrikan aki 12V, shunt deep-sleep, &amp; CAN OBD-II Read-Only
                </DialogDescription>
              </div>
            </div>

            <div className="flex flex-col items-center rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] p-2">
              <UnitQrCode value={deepLinkUrl} size={76} animateBuild={false} />
              <button
                type="button"
                onClick={() => void handleCopyDeepLink()}
                className="gcui-focus mt-1.5 inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-xs font-medium text-[var(--gc-primary)] hover:underline"
              >
                {linkCopied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                <span>{linkCopied ? "Tersalin" : "Salin URL"}</span>
              </button>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4 py-1 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              {isOverallPassed ? (
                <CheckCircle2 className="h-4 w-4 text-[var(--gc-success)]" aria-hidden="true" />
              ) : (
                <ShieldAlert className="h-4 w-4 text-[var(--gc-danger)]" aria-hidden="true" />
              )}
              <span className="font-semibold text-[var(--gc-ink)]">
                {isOverallPassed
                  ? "LOLOS PDI · SIAP SERAH TERIMA"
                  : "TAHAN PDI · PERLU TINDAKAN PERBAIKAN"}
              </span>
            </div>
            <GcuiStatusPill
              label={conn.badgeText}
              tone={conn.isOnline ? "success" : "neutral"}
              icon={conn.isOnline ? "dot" : "none"}
            />
          </div>

          <div className="grid grid-cols-2 gap-3 rounded-[6px] border border-[var(--gc-border)] p-3.5 sm:grid-cols-3">
            <div>
              <span className="text-[var(--gc-ink-muted)]">Model &amp; Varian</span>
              <p className="font-medium text-[var(--gc-ink)]">
                {unit.model} {unit.trim}
              </p>
            </div>
            <div>
              <span className="text-[var(--gc-ink-muted)]">Nomor Rangka (VIN)</span>
              <p className="gcui-mono font-medium text-[var(--gc-ink)]">{unit.vin}</p>
              {vinMeta && <p className="text-[var(--gc-ink-muted)]">{vinMeta.summary}</p>}
            </div>
            <div>
              <span className="text-[var(--gc-ink-muted)]">Lokasi Bay &amp; Warna</span>
              <p className="font-medium text-[var(--gc-ink)]">
                Bay {unit.bay} · {unit.color}
              </p>
            </div>
            <div>
              <span className="text-[var(--gc-ink-muted)]">ID Node ESP32</span>
              <p className="gcui-mono font-medium text-[var(--gc-ink)]">{unit.unit_id}</p>
            </div>
            <div>
              <span className="text-[var(--gc-ink-muted)]">Sinkronisasi Terakhir</span>
              <p className="gcui-mono font-medium text-[var(--gc-ink)]">
                {unit.last_seen ?? "Simulasi Lokal"}
              </p>
            </div>
            <div>
              <span className="text-[var(--gc-ink-muted)]">Siklus Boot &amp; Buffer</span>
              <p className="gcui-mono font-medium text-[var(--gc-ink)]">
                Boot #{t.boot} · {unit.buffer_used} rekaman
              </p>
            </div>
          </div>

          <div className="overflow-x-auto rounded-[6px] border border-[var(--gc-border)]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--gc-border)] bg-[var(--gc-surface-alt)] text-[var(--gc-ink-muted)]">
                <tr>
                  <th className="px-3 py-2 font-medium">Parameter Pemeriksaan</th>
                  <th className="px-3 py-2 font-medium">Terukur</th>
                  <th className="px-3 py-2 font-medium">Target SOP</th>
                  <th className="px-3 py-2 font-medium">Hasil</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--gc-border)]">
                {checklist.map((row) => (
                  <tr key={row.parameter}>
                    <td className="px-3 py-2 font-medium text-[var(--gc-ink)]">{row.parameter}</td>
                    <td className="px-3 py-2 gcui-mono text-[var(--gc-ink-secondary)]">
                      {row.reading}
                    </td>
                    <td className="px-3 py-2 gcui-mono text-[var(--gc-ink-muted)]">{row.target}</td>
                    <td className="px-3 py-2">
                      <GcuiStatusPill
                        label={row.passed ? "Lulus" : "Tahan"}
                        tone={row.passed ? "success" : "danger"}
                        icon={row.passed ? "check" : "danger"}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="gcui-no-print flex flex-wrap items-center justify-end gap-2 border-t border-[var(--gc-border)] pt-3">
            <button
              type="button"
              onClick={() => {
                const csv = buildVoltageSeriesCsv(unit, series);
                downloadCsvFile(csv, `orion-pdi-${unit.unit_id}-${toLocalIsoDate(new Date())}.csv`);
                toast.success(`CSV inspeksi PDI ${unit.unit_id} diunduh`);
              }}
              className="gcui-focus gcui-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-3 text-xs font-medium lg:min-h-[36px]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Unduh Log CSV</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (typeof window !== "undefined") window.print();
              }}
              className={cn(
                "gcui-focus gcui-btn-primary inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-3.5 text-xs font-medium lg:min-h-[36px]",
              )}
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Cetak / Simpan PDF</span>
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
