import { useMemo, useState } from "react";
import { Activity, Check, Copy, SlidersHorizontal } from "lucide-react";
import {
  Area,
  AreaChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { useTelemetry } from "@/context/TelemetryContext";
import {
  ALT_VERIFY_V,
  getUnitConnectionState,
  voltageHistory,
  type VehicleUnit,
} from "@/data/mockTelemetry";
import { UnitQrCode } from "@/components/hmi/UnitQrCode";
import { LiveNumber } from "@/components/shared/LiveNumber";
import { TelemetryChartTooltip } from "@/components/shared/TelemetryChartTooltip";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { computeBatteryPrediction } from "@/lib/battery-analytics";
import { classifyUnitHealthCategory } from "@/lib/fleet-filter";
import { isUnitWarmingUp } from "@/lib/telemetry-formatters";
import {
  computeVoltageChartDomain,
  formatGcuiPredictionStatus,
  formatGcuiRssi,
  resolveUnitVoltageSeries,
} from "./gcui-formatters";
import { buildGcuiDeepLinkUrl, type GcuiViewId } from "./gcui-types";
import type { GcuiTheme } from "./gcui-theme";
import { GcuiProgressBar, GcuiStatusPill, type GcuiTone } from "./GcuiPrimitives";
import { useGcuiIsCompact } from "./use-gcui-media";
import { cn } from "@/lib/utils";

interface GcuiUnitDrawerProps {
  unit: VehicleUnit | null;
  gcuiTheme: GcuiTheme;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onNavigateView: (view: GcuiViewId, unitId?: string) => void;
}

export function GcuiUnitDrawer({
  unit,
  gcuiTheme,
  open,
  onOpenChange,
  onNavigateView,
}: GcuiUnitDrawerProps) {
  const { configs, history, auditLogs, dataSource } = useTelemetry();
  const [copied, setCopied] = useState(false);
  const isCompact = useGcuiIsCompact();

  const cfg = unit ? configs[unit.unit_id] : undefined;
  const critV = cfg?.crit_v ?? 11.8;

  const resolvedSeries = useMemo(() => {
    if (!unit) return { points: [], isSynthetic: false, isSinglePointLive: false };
    return resolveUnitVoltageSeries(unit, history[unit.unit_id], dataSource, voltageHistory);
  }, [history, unit, dataSource]);

  const series = resolvedSeries.points;

  const yDomain = useMemo(() => computeVoltageChartDomain(series, critV), [series, critV]);

  const unitLogs = useMemo(
    () => (unit ? auditLogs.filter((l) => l.unit_id === unit.unit_id).slice(0, 4) : []),
    [auditLogs, unit],
  );

  if (!unit) return null;

  const t = unit.telemetry;
  const health = classifyUnitHealthCategory(unit, critV);
  const healthTone: GcuiTone =
    health === "CRITICAL" ? "danger" : health === "WARNING" ? "warning" : "success";
  const healthLabel =
    health === "CRITICAL" ? "Kritis Aki" : health === "WARNING" ? "Perhatian" : "Sehat";

  const conn = getUnitConnectionState(unit, dataSource === "LIVE_API");
  const isWarming = isUnitWarmingUp(unit, ALT_VERIFY_V);
  const pred = computeBatteryPrediction(series, t.v_bat, critV, t.engine_on, t.rtc_temp_c);
  const rssiInfo = formatGcuiRssi(t.rssi, conn.isOnline);
  const shareUrl = buildGcuiDeepLinkUrl(unit.unit_id, "monitoring");

  const handleCopyLink = async () => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(shareUrl);
      }
      setCopied(true);
      toast.success(`Tautan unit ${unit.unit_id} disalin`);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Gagal menyalin tautan ke clipboard");
    }
  };

  const statusPills = (
    <div className="flex flex-wrap items-center gap-2 pr-8">
      <GcuiStatusPill
        label={healthLabel}
        tone={health === "HEALTHY" ? "neutral" : healthTone}
        icon={health === "CRITICAL" ? "danger" : health === "WARNING" ? "warn" : "none"}
      />
      <GcuiStatusPill
        label={conn.badgeText}
        tone={conn.isOnline ? "success" : "neutral"}
        icon={conn.isOnline ? "dot" : "none"}
      />
      {isWarming && <GcuiStatusPill label="Sedang Pemanasan (Otomatis)" tone="info" icon="radio" />}
    </div>
  );

  const drawerBody = (
    <>
      <div className="flex-1 space-y-5 overflow-y-auto gcui-scroll px-5 py-4">
        {/* Primary Metric Tiles */}
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] p-3">
            <p className="text-xs font-medium text-[var(--gc-ink-muted)]">Tegangan Aki</p>
            <p className="mt-1 gcui-mono text-xl font-medium text-[var(--gc-ink)]">
              <LiveNumber value={t.v_bat} decimals={2} suffix=" V" />
            </p>
            <p className="mt-0.5 gcui-mono text-xs text-[var(--gc-ink-muted)]">
              <LiveNumber value={t.adc_raw_mv} prefix="ADC: " suffix=" mV" />
            </p>
          </div>

          <div className="rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] p-3 space-y-1.5">
            <p className="text-xs font-medium text-[var(--gc-ink-muted)]">Prediksi & SOC 25°C</p>
            <p className="gcui-mono text-xl font-medium text-[var(--gc-ink)]">
              <LiveNumber value={pred.tempCompensatedSocPct} suffix="%" />
            </p>
            <GcuiProgressBar
              value={pred.tempCompensatedSocPct}
              tone={healthTone}
              label={`SOC ${unit.unit_id}`}
            />
            <p className="truncate text-xs text-[var(--gc-ink-muted)]">
              {formatGcuiPredictionStatus(pred.statusText)}
            </p>
          </div>

          <div className="rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] p-3">
            <p className="text-xs font-medium text-[var(--gc-ink-muted)]">Suhu RTC & CAN</p>
            <p className="mt-1 gcui-mono text-base font-medium text-[var(--gc-ink)]">
              <LiveNumber value={t.rtc_temp_c} decimals={1} suffix=" °C" />
            </p>
            <p className="mt-0.5 text-xs text-[var(--gc-ink-muted)]">
              CAN: {t.can_ok ? "Aktif" : "Gangguan"} · DTC: {t.dtc_cnt}
            </p>
          </div>

          <div className="rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] p-3">
            <p className="text-xs font-medium text-[var(--gc-ink-muted)]">Sinyal & Buffer</p>
            <p className="mt-1 gcui-mono text-base font-medium text-[var(--gc-ink)]">
              {rssiInfo.value}
            </p>
            <p className="mt-0.5 gcui-mono text-xs text-[var(--gc-ink-muted)]">
              Buffer: {unit.buffer_used} · Boot #{t.boot}
            </p>
          </div>
        </div>

        {/* Sparkline Voltage Trend */}
        <div className="rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface)] p-3">
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="font-medium text-[var(--gc-ink)]">Tren Tegangan Terkini</span>
            <span className="gcui-mono text-xs text-[var(--gc-ink-muted)]">
              Batas {critV.toFixed(2)} V
            </span>
          </div>
          <div className="h-[140px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={series} margin={{ top: 6, right: 18, left: 0, bottom: 0 }}>
                <XAxis
                  dataKey="t"
                  padding={{ left: 4, right: 10 }}
                  tick={{ fontSize: 12, fill: "var(--gc-ink-muted)" }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  width={48}
                  domain={yDomain}
                  tickFormatter={(val: number) => `${Number(val).toFixed(1)} V`}
                  tick={{ fontSize: 12, fill: "var(--gc-ink-muted)" }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  content={
                    <TelemetryChartTooltip variant="gcui" critV={critV} altVerifyV={ALT_VERIFY_V} />
                  }
                />
                <ReferenceLine y={critV} stroke="var(--gc-danger)" strokeDasharray="4 4" />
                <Area
                  type="monotone"
                  dataKey="v"
                  name="Tegangan Aki (V)"
                  stroke="var(--gc-primary)"
                  strokeWidth={2}
                  fill="var(--gc-primary)"
                  fillOpacity={0.12}
                  dot={series.length <= 2 ? { r: 4, fill: "var(--gc-primary)" } : false}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          {resolvedSeries.isSinglePointLive && (
            <p className="mt-2 text-xs text-[var(--gc-ink-muted)]">
              Baru {series.length} sampel asli tersimpan di MySQL untuk unit ini.
            </p>
          )}
        </div>

        {/* Identification & Deep-Link QR */}
        <div className="flex items-center gap-3.5 rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] p-3">
          <UnitQrCode value={shareUrl} size={76} animateBuild={false} />
          <div className="min-w-0 flex-1 space-y-1.5">
            <p className="text-xs font-medium text-[var(--gc-ink)]">Tautan Langsung Unit</p>
            <p className="truncate gcui-mono text-xs text-[var(--gc-ink-muted)]">VIN: {unit.vin}</p>
            <button
              type="button"
              onClick={handleCopyLink}
              className="gcui-focus gcui-btn-secondary inline-flex min-h-[36px] items-center gap-1.5 rounded-[4px] px-2.5 py-1 text-xs font-medium"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-[var(--gc-success)]" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>{copied ? "Tersalin" : "Salin Tautan"}</span>
            </button>
          </div>
        </div>

        {/* Recent Unit Audit Activity */}
        <div className="rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface)] p-3 space-y-2">
          <p className="text-xs font-medium text-[var(--gc-ink)]">Aktivitas Unit Terbaru</p>
          {unitLogs.length === 0 ? (
            <p className="text-xs text-[var(--gc-ink-muted)]">
              Belum ada catatan aktivitas khusus untuk unit ini
            </p>
          ) : (
            <ul className="divide-y divide-[var(--gc-border)]">
              {unitLogs.map((log) => (
                <li key={log.id} className="py-2 first:pt-0 last:pb-0 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-[var(--gc-ink)]">{log.event_type}</span>
                    <span className="gcui-mono text-[var(--gc-ink-muted)]">{log.created_at}</span>
                  </div>
                  <p className="mt-0.5 text-[var(--gc-ink-secondary)] line-clamp-2">
                    {log.message}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Sticky Footer Actions */}
      <footer className="border-t border-[var(--gc-border)] bg-[var(--gc-surface)] px-5 py-3.5">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              onOpenChange(false);
              onNavigateView("monitoring", unit.unit_id);
            }}
            className="gcui-focus gcui-btn-primary inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[4px] px-3 text-xs font-medium lg:min-h-[40px]"
          >
            <Activity className="h-4 w-4" aria-hidden="true" />
            <span>Buka Monitoring</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onOpenChange(false);
              onNavigateView("config", unit.unit_id);
            }}
            className="gcui-focus gcui-btn-secondary inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[4px] px-3 text-xs font-medium lg:min-h-[40px]"
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
            <span>Kalibrasi Node</span>
          </button>
        </div>
      </footer>
    </>
  );

  if (isCompact) {
    return (
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerContent
          data-gcui-theme={gcuiTheme}
          className="gcui-portal max-h-[88dvh] border-[var(--gc-border)] bg-[var(--gc-surface)] p-0 text-[var(--gc-ink)]"
        >
          <DrawerHeader className="border-b border-[var(--gc-border)] px-5 py-3.5 text-left">
            {statusPills}
            <DrawerTitle className="mt-1.5 text-base font-medium text-[var(--gc-ink)]">
              {unit.model} {unit.trim}
            </DrawerTitle>
            <DrawerDescription className="gcui-mono text-xs text-[var(--gc-ink-muted)]">
              {unit.unit_id} · Bay {unit.bay} · {unit.color}
            </DrawerDescription>
          </DrawerHeader>
          {drawerBody}
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        data-gcui-theme={gcuiTheme}
        className="gcui-portal flex w-full flex-col border-l border-[var(--gc-border)] bg-[var(--gc-surface)] p-0 text-[var(--gc-ink)] sm:max-w-[440px]"
      >
        <SheetHeader className="border-b border-[var(--gc-border)] px-5 py-4 text-left">
          {statusPills}
          <SheetTitle className="mt-1.5 text-base font-medium text-[var(--gc-ink)]">
            {unit.model} {unit.trim}
          </SheetTitle>
          <SheetDescription className="gcui-mono text-xs text-[var(--gc-ink-muted)]">
            {unit.unit_id} · Bay {unit.bay} · {unit.color}
          </SheetDescription>
        </SheetHeader>
        {drawerBody}
      </SheetContent>
    </Sheet>
  );
}
