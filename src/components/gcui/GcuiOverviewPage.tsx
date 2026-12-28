import { useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ChevronRight,
  FileSpreadsheet,
  Plus,
  Printer,
  RefreshCw,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { useTelemetry } from "@/context/TelemetryContext";
import { ALT_VERIFY_V, getUnitConnectionState, voltageHistory } from "@/data/mockTelemetry";
import { buildExportFilename, resolveExportTimeWindow } from "@/lib/battery-analytics";
import { buildFormattedExcelPrettier } from "@/lib/excel-export";
import { classifyUnitHealthCategory, computeFleetStatusCounts } from "@/lib/fleet-filter";
import { buildConfigAckSummary, buildFleetDtcSummary } from "@/lib/log-filters";
import { computeZoneCounts } from "@/lib/pagination";
import { TelemetryChartTooltip } from "@/components/shared/TelemetryChartTooltip";
import { TimeRangeSelector } from "@/components/shared/TimeRangeSelector";
import { LiveNumber } from "@/components/shared/LiveNumber";
import { useSmoothList } from "@/hooks/useSmoothList";
import {
  computeVoltageChartDomain,
  formatGcuiStatusLabel,
  prepareChartTimeSeries,
  resolveUnitVoltageSeries,
  type GcuiTimeRange,
  type ResolvedVoltageSeries,
} from "./gcui-formatters";
import type { GcuiViewId } from "./gcui-types";
import {
  GcuiCard,
  GcuiEmptyState,
  GcuiKpiCard,
  GcuiPageHeader,
  GcuiStatusPill,
} from "./GcuiPrimitives";
import { cn } from "@/lib/utils";

interface GcuiOverviewPageProps {
  onNavigateView: (view: GcuiViewId, unitId?: string) => void;
  onInspectUnit: (unitId: string) => void;
  onOpenRegister: () => void;
  onOpenExport?: (format: "EXCEL" | "CSV", unitIds?: string[]) => void;
}

export function GcuiOverviewPage({
  onNavigateView,
  onInspectUnit,
  onOpenRegister,
  onOpenExport,
}: GcuiOverviewPageProps) {
  const {
    units,
    configs,
    history,
    auditLogs,
    tickets,
    dataSource,
    selectedId,
    selectUnit,
    pollNow,
  } = useTelemetry();

  const [chartUnitId, setChartUnitId] = useState<string>(selectedId);
  const [timeRange, setTimeRange] = useState<GcuiTimeRange>("all");
  const urgentListRef = useSmoothList<HTMLUListElement>();
  const auditListRef = useSmoothList<HTMLUListElement>();

  const effectiveChartUnit = useMemo(
    () => units.find((u) => u.unit_id === chartUnitId) ?? units[0],
    [chartUnitId, units],
  );

  const statusCounts = useMemo(() => computeFleetStatusCounts(units, configs), [units, configs]);
  const onlineCount = useMemo(
    () => units.filter((u) => getUnitConnectionState(u, dataSource === "LIVE_API").isOnline).length,
    [units, dataSource],
  );
  const offlineCount = Math.max(0, units.length - onlineCount);

  const avgVoltage = useMemo(() => {
    if (units.length === 0) return 0;
    const sum = units.reduce((acc, u) => acc + u.telemetry.v_bat, 0);
    return sum / units.length;
  }, [units]);

  const fleetDtc = useMemo(() => buildFleetDtcSummary(units), [units]);
  const ackSummary = useMemo(() => buildConfigAckSummary(units, configs), [units, configs]);
  const vinChangedCount = useMemo(
    () => auditLogs.filter((ev) => ev.event_type === "VIN_CHANGED").length,
    [auditLogs],
  );

  const urgentUnits = useMemo(() => {
    return units
      .filter((u) => {
        const critV = configs[u.unit_id]?.crit_v ?? 11.8;
        return classifyUnitHealthCategory(u, critV) !== "HEALTHY";
      })
      .slice()
      .sort((a, b) => a.telemetry.v_bat - b.telemetry.v_bat);
  }, [units, configs]);

  const zoneSummaries = useMemo(() => {
    const zones = computeZoneCounts(units);
    return zones.map((z) => {
      const zoneUnits = units.filter((u) => u.bay.toUpperCase().startsWith(z.zone));
      const zoneOnline = zoneUnits.filter(
        (u) => getUnitConnectionState(u, dataSource === "LIVE_API").isOnline,
      ).length;
      const zoneCritical = zoneUnits.filter(
        (u) => classifyUnitHealthCategory(u, configs[u.unit_id]?.crit_v ?? 11.8) === "CRITICAL",
      ).length;
      const zoneWarning = zoneUnits.filter(
        (u) => classifyUnitHealthCategory(u, configs[u.unit_id]?.crit_v ?? 11.8) === "WARNING",
      ).length;
      const zoneHealthy = Math.max(0, zoneUnits.length - zoneCritical - zoneWarning);
      const lowestUnit = zoneUnits.slice().sort((a, b) => a.telemetry.v_bat - b.telemetry.v_bat)[0];
      const minV = lowestUnit ? lowestUnit.telemetry.v_bat : 0;
      return {
        zone: z.zone,
        total: z.count,
        online: zoneOnline,
        critical: zoneCritical,
        warning: zoneWarning,
        healthy: zoneHealthy,
        lowestUnitId: lowestUnit?.unit_id ?? null,
        minV,
      };
    });
  }, [units, configs, dataSource]);

  const resolvedChartSeries = useMemo<ResolvedVoltageSeries>(() => {
    if (!effectiveChartUnit) {
      return { points: [], isSynthetic: false, isSinglePointLive: false };
    }
    return resolveUnitVoltageSeries(
      effectiveChartUnit,
      history[effectiveChartUnit.unit_id],
      dataSource,
      voltageHistory,
    );
  }, [effectiveChartUnit, history, dataSource]);

  const chartModel = useMemo(
    () => prepareChartTimeSeries(resolvedChartSeries.points, timeRange, { maxTicks: 6 }),
    [resolvedChartSeries.points, timeRange],
  );
  const chartSeries = chartModel.points;

  const chartStats = useMemo(() => {
    if (chartSeries.length === 0) return { min: 0, max: 0, avg: 0 };
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    let sum = 0;
    for (const pt of chartSeries) {
      if (pt.v < min) min = pt.v;
      if (pt.v > max) max = pt.v;
      sum += pt.v;
    }
    return { min, max, avg: sum / chartSeries.length };
  }, [chartSeries]);

  const chartCritV = effectiveChartUnit
    ? (configs[effectiveChartUnit.unit_id]?.crit_v ?? 11.8)
    : 11.8;

  const yDomain = useMemo(
    () => computeVoltageChartDomain(chartSeries, chartCritV),
    [chartSeries, chartCritV],
  );

  const handleExportExcel = () => {
    const xls = buildFormattedExcelPrettier(units, configs, history, "ALL", {
      isLiveApi: dataSource === "LIVE_API",
      tickets,
      auditLogs,
    });
    const blob = new Blob([xls], { type: "application/vnd.ms-excel;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = buildExportFilename(
      "ORION_TELEMETRY_REPORT",
      "ALL",
      resolveExportTimeWindow(),
      "xls",
    );
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Laporan Excel (${units.length} unit) diunduh`);
  };

  return (
    <div className="flex flex-col">
      <GcuiPageHeader
        groupLabel="Pemantauan"
        title="Ringkasan Armada"
        subtitle="Ikhtisar kesehatan aki 12V, unit yang membutuhkan pemanasan, dan aktivitas log gudang stok"
        actions={
          <>
            {dataSource === "LIVE_API" && (
              <button
                type="button"
                onClick={pollNow}
                className="gcui-focus orion-press gcui-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-3 text-xs font-medium lg:min-h-[36px]"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Segarkan</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="gcui-focus orion-press gcui-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-3 text-xs font-medium lg:min-h-[36px]"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Cetak Laporan</span>
            </button>
            <button
              type="button"
              onClick={() => (onOpenExport ? onOpenExport("EXCEL") : handleExportExcel())}
              className="gcui-focus orion-press gcui-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-3 text-xs font-medium lg:min-h-[36px]"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ekspor Excel</span>
            </button>
            <button
              type="button"
              onClick={onOpenRegister}
              className="gcui-focus orion-press gcui-btn-primary inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-3.5 text-xs font-medium lg:min-h-[36px]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Daftarkan Unit</span>
            </button>
          </>
        }
      />

      <div className="space-y-4 p-3.5 sm:p-4">
        {/* 4 KPI Summary Cards */}
        <section
          aria-label="Ringkasan KPI armada"
          className="gcui-stagger-grid grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
        >
          <GcuiKpiCard
            label="Total Unit & Koneksi"
            value={<LiveNumber value={onlineCount} />}
            unit={`/ ${units.length} online`}
            deltaText={
              offlineCount > 0
                ? `${onlineCount} online · ${offlineCount} sleep (${statusCounts.HEALTHY} sehat)`
                : `Semua ${units.length} unit online (${statusCounts.HEALTHY} sehat)`
            }
            tone={onlineCount > 0 ? "success" : "neutral"}
            onClick={() => onNavigateView("fleet")}
          />
          <GcuiKpiCard
            label="Peringatan Kritis Aki"
            value={<LiveNumber value={statusCounts.CRITICAL} />}
            unit="unit"
            emphasis={statusCounts.CRITICAL > 0 ? "primary" : "default"}
            deltaText={
              statusCounts.CRITICAL > 0
                ? "Di bawah ambang kritis atau DTC aktif"
                : "Tidak ada unit berstatus kritis"
            }
            tone={statusCounts.CRITICAL > 0 ? "danger" : "success"}
            onClick={() => onNavigateView("fleet")}
          />
          <GcuiKpiCard
            label="Antrean Perhatian / Pemanasan"
            value={<LiveNumber value={statusCounts.CRITICAL + statusCounts.WARNING} />}
            unit="unit"
            deltaText={`${statusCounts.WARNING} unit peringatan dini (< 12.30 V)`}
            tone={statusCounts.WARNING > 0 || statusCounts.CRITICAL > 0 ? "warning" : "success"}
            onClick={() => onNavigateView("warmup")}
          />
          <GcuiKpiCard
            label="Rata-rata Tegangan Armada"
            value={<LiveNumber value={avgVoltage} decimals={2} />}
            unit="V"
            deltaText="Ambang standar siaga minimal 11.80 V"
            tone={avgVoltage < 11.8 ? "danger" : avgVoltage < 12.3 ? "warning" : "info"}
            onClick={() => onNavigateView("monitoring")}
          />
        </section>

        {/* Compact Operational Alert Radar */}
        <section
          aria-label="Radar status operasional"
          className="orion-stagger grid grid-cols-1 gap-2.5 sm:grid-cols-3"
        >
          <button
            type="button"
            onClick={() => onNavigateView("diagnostics", fleetDtc.unitsWithDtc[0]?.unit_id)}
            className="gcui-focus gcui-interactive-card orion-press group flex items-center justify-between gap-2.5 rounded-[2px] border border-[var(--gc-border)] bg-[var(--gc-surface)] px-3.5 py-2.5 text-left hover:bg-[var(--gc-hover)]"
          >
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--gc-ink-muted)]">
                Diagnostik DTC Armada
              </p>
              <p className="mt-0.5 gcui-mono text-sm font-medium text-[var(--gc-ink)]">
                {fleetDtc.unitsWithDtc.length > 0
                  ? `${fleetDtc.unitsWithDtc.length} unit · ${fleetDtc.totalDtcCodes} kode`
                  : "0 kode aktif (Nominal)"}
              </p>
            </div>
            <ChevronRight
              className="orion-chevron h-4 w-4 shrink-0 text-[var(--gc-ink-muted)] group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            onClick={() => onNavigateView("config", ackSummary.pendingUnits[0]?.unit_id)}
            className="gcui-focus gcui-interactive-card orion-press group flex items-center justify-between gap-2.5 rounded-[2px] border border-[var(--gc-border)] bg-[var(--gc-surface)] px-3.5 py-2.5 text-left hover:bg-[var(--gc-hover)]"
          >
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--gc-ink-muted)]">
                Antrean Piggyback ACK
              </p>
              <p className="mt-0.5 gcui-mono text-sm font-medium text-[var(--gc-ink)]">
                {ackSummary.pendingUnits.length > 0
                  ? `${ackSummary.pendingUnits.length} menunggu · ${ackSummary.syncedCount} sinkron`
                  : `Semua ${ackSummary.syncedCount} unit sinkron`}
              </p>
            </div>
            <ChevronRight
              className="orion-chevron h-4 w-4 shrink-0 text-[var(--gc-ink-muted)] group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            onClick={() => onNavigateView("presence")}
            className="gcui-focus gcui-interactive-card orion-press group flex items-center justify-between gap-2.5 rounded-[2px] border border-[var(--gc-border)] bg-[var(--gc-surface)] px-3.5 py-2.5 text-left hover:bg-[var(--gc-hover)]"
          >
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--gc-ink-muted)]">
                Deteksi Pindah Unit (VIN)
              </p>
              <p className="mt-0.5 gcui-mono text-sm font-medium text-[var(--gc-ink)]">
                {vinChangedCount > 0
                  ? `${vinChangedCount} peringatan pergantian VIN`
                  : "0 anomali perpindahan alat"}
              </p>
            </div>
            <ChevronRight
              className="orion-chevron h-4 w-4 shrink-0 text-[var(--gc-ink-muted)] group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </button>
        </section>

        {/* Primary 2-column Cloud Monitoring + Active Alerts */}
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <GcuiCard
            title="Tren Tegangan Aki"
            subtitle={
              effectiveChartUnit
                ? `${effectiveChartUnit.unit_id} · ${effectiveChartUnit.model} ${effectiveChartUnit.trim} · Ambang ${chartCritV.toFixed(2)} V`
                : "Pilih unit untuk inspeksi kurva tegangan"
            }
            className="xl:col-span-8"
            actions={
              effectiveChartUnit ? (
                <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
                  <TimeRangeSelector
                    value={timeRange}
                    onChange={setTimeRange}
                    layoutId="gcui-overview-range"
                    ariaLabel="Rentang waktu grafik"
                    variant="gcui"
                  />
                  <select
                    aria-label="Pilih unit untuk grafik monitoring"
                    value={effectiveChartUnit.unit_id}
                    onChange={(e) => {
                      setChartUnitId(e.target.value);
                      selectUnit(e.target.value);
                    }}
                    className="gcui-focus gcui-control h-11 min-w-0 max-w-full rounded-[6px] bg-[var(--gc-surface)] px-2 text-xs text-[var(--gc-ink)] sm:w-auto lg:h-9"
                  >
                    {units.map((u) => (
                      <option key={u.unit_id} value={u.unit_id}>
                        {u.bay} · {u.model} ({u.telemetry.v_bat.toFixed(2)} V)
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => onNavigateView("monitoring", effectiveChartUnit.unit_id)}
                    className="gcui-focus orion-press orion-chip-interactive gcui-btn-secondary group inline-flex min-h-[44px] items-center gap-1 rounded-[4px] px-2.5 text-xs font-medium lg:min-h-[36px]"
                  >
                    <Activity className="orion-icon-shift h-3.5 w-3.5" aria-hidden="true" />
                    <span>Detail</span>
                  </button>
                </div>
              ) : undefined
            }
          >
            {effectiveChartUnit ? (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] px-3.5 py-2.5 text-xs sm:grid-cols-3">
                  <div>
                    <span className="text-[var(--gc-ink-muted)]">Terbaru</span>
                    <p className="gcui-mono text-sm font-medium text-[var(--gc-ink)]">
                      {effectiveChartUnit.telemetry.v_bat.toFixed(2)} V
                    </p>
                  </div>
                  <div>
                    <span className="text-[var(--gc-ink-muted)]">Rata-rata Sampel</span>
                    <p className="gcui-mono text-sm font-medium text-[var(--gc-ink)]">
                      {chartStats.avg.toFixed(2)} V
                    </p>
                  </div>
                  <div>
                    <span className="text-[var(--gc-ink-muted)]">
                      Rentang ({chartSeries.length} titik)
                    </span>
                    <p className="gcui-mono text-sm font-medium text-[var(--gc-ink)]">
                      {chartStats.min.toFixed(2)} - {chartStats.max.toFixed(2)} V
                    </p>
                  </div>
                </div>

                <div className="h-[236px] w-full xl:h-[268px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={chartSeries}
                      margin={{ top: 10, right: 22, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid
                        stroke="var(--chart-grid)"
                        strokeDasharray="3 3"
                        vertical={false}
                      />
                      <XAxis
                        dataKey={chartModel.useNumericAxis ? "ts" : "t"}
                        type={chartModel.useNumericAxis ? "number" : "category"}
                        {...(chartModel.useNumericAxis
                          ? { domain: chartModel.domain, ticks: chartModel.ticks }
                          : {})}
                        tickFormatter={chartModel.formatTick}
                        minTickGap={42}
                        interval="preserveStartEnd"
                        padding={{ left: 6, right: 14 }}
                        tick={{ fontSize: 12, fill: "var(--gc-ink-muted)" }}
                        axisLine={{ stroke: "var(--gc-border)" }}
                        tickLine={false}
                      />
                      <YAxis
                        width={58}
                        domain={yDomain}
                        tickFormatter={(val: number) => `${Number(val).toFixed(1)} V`}
                        tick={{ fontSize: 12, fill: "var(--gc-ink-muted)" }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        content={
                          <TelemetryChartTooltip
                            variant="gcui"
                            critV={chartCritV}
                            altVerifyV={ALT_VERIFY_V}
                          />
                        }
                      />
                      <ReferenceLine
                        y={chartCritV}
                        stroke="var(--gc-danger)"
                        strokeDasharray="4 4"
                        label={{
                          value: `Kritis ${chartCritV.toFixed(2)} V`,
                          position: "insideTopRight",
                          fill: "var(--gc-danger)",
                          fontSize: 12,
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="v"
                        name="Tegangan Aki (V)"
                        stroke="var(--gc-primary)"
                        strokeWidth={2}
                        fill="var(--gc-primary)"
                        fillOpacity={0.1}
                        dot={
                          chartSeries.length <= 2
                            ? { r: 4, fill: "var(--gc-primary)" }
                            : chartSeries.length <= 20
                              ? { r: 2.5, fill: "var(--gc-primary)", strokeWidth: 0 }
                              : false
                        }
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--gc-ink-muted)]">
                  <span className="gcui-mono">{chartModel.windowCaption}</span>
                  {resolvedChartSeries.isSinglePointLive && (
                    <span>
                      Baru {chartSeries.length} sampel asli tersimpan di MySQL; menunggu paket kirim
                      ESP32 berikutnya untuk membentuk kurva.
                    </span>
                  )}
                </div>
                {chartModel.sparseNotice && (
                  <p className="rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] px-3 py-2 text-xs text-[var(--gc-ink-secondary)]">
                    {chartModel.sparseNotice}
                  </p>
                )}
              </div>
            ) : (
              <GcuiEmptyState
                title="Belum ada unit terdaftar"
                description="Daftarkan unit ESP32 pertama untuk mulai menampilkan tren tegangan aki"
              />
            )}
          </GcuiCard>

          <GcuiCard
            title="Peringatan & Tindakan Mendesak"
            subtitle="Urutan dari tegangan terendah"
            className="xl:col-span-4"
            noPadding
            actions={
              <button
                type="button"
                onClick={() => onNavigateView("warmup")}
                className="gcui-focus inline-flex min-h-[44px] items-center gap-1 text-xs font-medium text-[var(--gc-primary)] hover:underline lg:min-h-[32px]"
              >
                <span>Antrean</span>
              </button>
            }
          >
            {urgentUnits.length === 0 ? (
              <div className="p-4">
                <GcuiEmptyState
                  title="Semua unit dalam kondisi sehat"
                  description="Tidak ada aki di bawah ambang 12.30 V maupun kode gangguan DTC aktif"
                />
              </div>
            ) : (
              <ul ref={urgentListRef} className="divide-y divide-[var(--gc-border)]">
                {urgentUnits.slice(0, 6).map((u) => {
                  const critV = configs[u.unit_id]?.crit_v ?? 11.8;
                  const cat = classifyUnitHealthCategory(u, critV);
                  const isCrit = cat === "CRITICAL";
                  return (
                    <li key={u.unit_id}>
                      <button
                        type="button"
                        onClick={() => onInspectUnit(u.unit_id)}
                        aria-label={`Inspeksi ${u.bay} ${u.model} ${u.unit_id}`}
                        className="orion-interactive-item group gcui-focus flex min-h-[48px] w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[var(--gc-hover)]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <AlertTriangle
                              className="h-4 w-4 shrink-0 text-[var(--gc-ink-muted)]"
                              aria-hidden="true"
                            />
                            <span className="truncate text-xs font-medium text-[var(--gc-ink)] group-hover:text-[var(--gc-primary)]">
                              {u.bay} · {u.model} {u.trim}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate pl-6 gcui-mono text-xs text-[var(--gc-ink-muted)]">
                            {u.unit_id}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <div className="text-right">
                            <span
                              className={cn(
                                "block gcui-mono text-xs font-medium",
                                isCrit ? "text-[var(--gc-danger)]" : "text-[var(--gc-warning)]",
                              )}
                            >
                              {u.telemetry.v_bat.toFixed(2)} V
                            </span>
                            <span className="block text-xs text-[var(--gc-ink-muted)]">
                              {formatGcuiStatusLabel(
                                u.status_label,
                                u.telemetry.v_bat,
                                critV,
                                u.telemetry.engine_on,
                              )}
                            </span>
                          </div>
                          <ChevronRight
                            className="orion-icon-shift h-4 w-4 shrink-0 text-[var(--gc-ink-muted)] group-hover:text-[var(--gc-primary)]"
                            aria-hidden="true"
                          />
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </GcuiCard>
        </div>

        {/* Bottom Row: Zone Breakdown + Recent Audit Trail */}
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          <GcuiCard
            title="Distribusi Zona Parkir (Bay)"
            subtitle="Ringkasan jumlah unit, koneksi aktif, dan tegangan terendah per blok bay"
            className="xl:col-span-6"
            noPadding
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--gc-border)] bg-[var(--gc-surface-alt)] text-xs font-medium text-[var(--gc-ink-secondary)]">
                  <tr>
                    <th className="px-4 py-2.5">Zona Bay</th>
                    <th className="px-4 py-2.5 text-right">Total Unit</th>
                    <th className="px-4 py-2.5 text-right">Online</th>
                    <th className="px-4 py-2.5">Komposisi</th>
                    <th className="px-4 py-2.5 text-right">Kritis</th>
                    <th className="px-4 py-2.5 text-right">Voltase Min</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--gc-border)]">
                  {zoneSummaries.map((z) => (
                    <tr key={z.zone} className="orion-interactive-row hover:bg-[var(--gc-hover)]">
                      <td className="px-4 py-2.5 font-medium text-[var(--gc-ink)]">
                        {z.lowestUnitId ? (
                          <button
                            type="button"
                            onClick={() => z.lowestUnitId && onInspectUnit(z.lowestUnitId)}
                            className="gcui-focus gcui-interactive-card inline-flex min-h-[40px] min-w-[44px] items-center justify-center gap-1 rounded-[4px] px-1 -mx-1 font-medium text-[var(--gc-primary)] hover:underline sm:min-h-[32px] sm:min-w-0 sm:justify-start"
                          >
                            <span>Blok {z.zone}</span>
                          </button>
                        ) : (
                          <span>Blok {z.zone}</span>
                        )}
                      </td>
                      <td className="px-4 py-2 text-right gcui-mono tabular-nums whitespace-nowrap">
                        {z.total}
                      </td>
                      <td className="px-4 py-2 text-right gcui-mono tabular-nums whitespace-nowrap text-[var(--gc-ink)]">
                        {z.online}
                      </td>
                      <td className="px-4 py-2.5">
                        <div
                          role="img"
                          aria-label={`Komposisi Blok ${z.zone}: ${z.healthy} sehat, ${z.warning} perhatian, ${z.critical} kritis`}
                          className="flex h-2 w-20 overflow-hidden rounded-full bg-[var(--gc-border)]"
                        >
                          {z.healthy > 0 && (
                            <span
                              className="bg-[var(--gc-success)]"
                              style={{ width: `${(z.healthy / Math.max(1, z.total)) * 100}%` }}
                            />
                          )}
                          {z.warning > 0 && (
                            <span
                              className="bg-[var(--gc-warning)]"
                              style={{ width: `${(z.warning / Math.max(1, z.total)) * 100}%` }}
                            />
                          )}
                          {z.critical > 0 && (
                            <span
                              className="bg-[var(--gc-danger)]"
                              style={{ width: `${(z.critical / Math.max(1, z.total)) * 100}%` }}
                            />
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right gcui-mono">
                        {z.critical > 0 ? (
                          <span className="text-[var(--gc-danger)]">{z.critical}</span>
                        ) : (
                          <span className="text-[var(--gc-ink-muted)]">0</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right gcui-mono text-[var(--gc-ink)]">
                        {z.minV.toFixed(2)} V
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </GcuiCard>

          <GcuiCard
            title="Aktivitas Audit Terbaru"
            subtitle="Catatan kejadian sistem dan sinkronisasi node terbaru"
            className="xl:col-span-6"
            noPadding
            actions={
              <button
                type="button"
                onClick={() => onNavigateView("presence")}
                className="gcui-focus inline-flex min-h-[44px] items-center gap-1 text-xs font-medium text-[var(--gc-primary)] hover:underline lg:min-h-[32px]"
              >
                <span>Lihat semua log</span>
              </button>
            }
          >
            <ul ref={auditListRef} className="divide-y divide-[var(--gc-border)]">
              {auditLogs.slice(0, 5).map((log) => (
                <li
                  key={log.id}
                  className="flex items-start justify-between gap-3 px-4 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <GcuiStatusPill
                        label={log.severity}
                        tone={
                          log.severity === "CRITICAL"
                            ? "danger"
                            : log.severity === "WARN"
                              ? "warning"
                              : "neutral"
                        }
                        icon="none"
                      />
                      <span className="gcui-mono font-medium text-[var(--gc-ink)] truncate">
                        {log.unit_id}
                      </span>
                    </div>
                    <p className="mt-1 text-[var(--gc-ink-secondary)] line-clamp-1">
                      {log.message}
                    </p>
                  </div>
                  <span className="gcui-mono shrink-0 text-xs text-[var(--gc-ink-muted)]">
                    {log.created_at}
                  </span>
                </li>
              ))}
            </ul>
          </GcuiCard>
        </div>
      </div>
    </div>
  );
}
