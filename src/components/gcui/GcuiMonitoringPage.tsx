import { useMemo, useState } from "react";
import * as m from "motion/react-m";
import { Activity, Cpu, Download, SlidersHorizontal, Thermometer } from "lucide-react";
import { toast } from "sonner";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useTelemetry } from "@/context/TelemetryContext";
import { ALT_VERIFY_V, getUnitConnectionState, voltageHistory } from "@/data/mockTelemetry";
import { computeBatteryPrediction } from "@/lib/battery-analytics";
import { buildVoltageSeriesCsv, downloadCsvFile, toLocalIsoDate } from "@/lib/log-filters";
import { computeDirection, EASE_SMOOTH, SPRING_TAB } from "@/lib/motion-tokens";
import { isUnitWarmingUp } from "@/lib/telemetry-formatters";
import { resolveUnitVinMetadata } from "@/lib/vin-decoder";
import {
  formatSleepInterval,
  getVehicleElectricalProfile,
  type TopologyNodeId,
} from "@/lib/vehicle-topology";
import { LiveNumber } from "@/components/shared/LiveNumber";
import { TelemetryChartTooltip } from "@/components/shared/TelemetryChartTooltip";
import { TimeRangeSelector } from "@/components/shared/TimeRangeSelector";
import {
  computeVoltageChartDomain,
  formatGcuiPredictionStatus,
  formatGcuiRssi,
  prepareChartTimeSeries,
  resolveUnitVoltageSeries,
  type GcuiTimeRange,
} from "./gcui-formatters";
import type { GcuiViewId } from "./gcui-types";
import {
  GcuiCard,
  GcuiInfoTip,
  GcuiPageHeader,
  GcuiStatusPill,
  type GcuiTone,
} from "./GcuiPrimitives";
import { GcuiTopologyDiagram } from "./GcuiTopologyDiagram";
import { cn } from "@/lib/utils";

interface GcuiMonitoringPageProps {
  onNavigateView: (view: GcuiViewId, unitId?: string) => void;
}

type MonitoringTab = "metrics" | "topology" | "specs";
const MONITORING_TAB_ORDER: ReadonlyArray<MonitoringTab> = ["metrics", "topology", "specs"];

const NODE_LABELS: Record<TopologyNodeId, string> = {
  all: "Seluruh Jalur Kelistrikan",
  battery: "Aki 12V & Shunt / MOSFET Q2",
  alternator: "Alternator & Pengisian",
  powertrain: "ECU Mesin & Starter",
  can_obd: "Transceiver CAN SN65HVD230",
  esp32_core: "Mikrokontroler ESP32 + RTC DS3231",
  rf_network: "Wi-Fi Dual-SSID & Cloud Sync",
};

export function GcuiMonitoringPage({ onNavigateView }: GcuiMonitoringPageProps) {
  const { units, selected, selectUnit, configs, history, dataSource } = useTelemetry();
  const isWarming = isUnitWarmingUp(selected, ALT_VERIFY_V);

  const [activeTab, setActiveTab] = useState<MonitoringTab>("metrics");
  const [tabDir, setTabDir] = useState<1 | -1>(1);
  const handleSelectTab = (nextTab: MonitoringTab) => {
    if (nextTab !== activeTab) {
      setTabDir(
        computeDirection(
          MONITORING_TAB_ORDER.indexOf(activeTab),
          MONITORING_TAB_ORDER.indexOf(nextTab),
        ),
      );
      setActiveTab(nextTab);
    }
  };
  const [activeNode, setActiveNode] = useState<TopologyNodeId>("all");
  const [timeRange, setTimeRange] = useState<GcuiTimeRange>("all");
  const [showTempOverlay, setShowTempOverlay] = useState(false);

  const cfg = configs[selected.unit_id];
  const critV = cfg?.crit_v ?? 11.8;
  const t = selected.telemetry;
  const conn = getUnitConnectionState(selected, dataSource === "LIVE_API");
  const profile = getVehicleElectricalProfile(selected.model);
  const rssiInfo = formatGcuiRssi(t.rssi, conn.isOnline);
  const vinMeta = resolveUnitVinMetadata(selected);

  const resolvedSeries = useMemo(
    () => resolveUnitVoltageSeries(selected, history[selected.unit_id], dataSource, voltageHistory),
    [selected, history, dataSource],
  );

  const rawSeries = resolvedSeries.points;

  const chartModel = useMemo(() => {
    const prepared = prepareChartTimeSeries(rawSeries, timeRange, { maxTicks: 6 });
    return {
      ...prepared,
      points: prepared.points.map((pt) => ({
        ...pt,
        rtcTemp:
          typeof pt.rtc_temp_c === "number" && Number.isFinite(pt.rtc_temp_c)
            ? pt.rtc_temp_c
            : t.rtc_temp_c,
      })),
    };
  }, [rawSeries, timeRange, t.rtc_temp_c]);

  const series = chartModel.points;

  const yDomain = useMemo(() => computeVoltageChartDomain(series, critV), [series, critV]);

  const pred = useMemo(
    () => computeBatteryPrediction(rawSeries, t.v_bat, critV, t.engine_on, t.rtc_temp_c),
    [rawSeries, t.v_bat, critV, t.engine_on, t.rtc_temp_c],
  );

  const subsystems = useMemo<
    Array<{
      id: Exclude<TopologyNodeId, "all">;
      name: string;
      reading: string;
      status: string;
      tone: GcuiTone;
    }>
  >(() => {
    const batTone: GcuiTone =
      t.crit_alert || t.v_bat < critV ? "danger" : t.v_bat < 12.3 ? "warning" : "success";
    const altTone: GcuiTone = t.engine_on && t.v_bat >= ALT_VERIFY_V ? "success" : "neutral";
    const canTone: GcuiTone = t.can_ok === false || t.dtc_cnt > 0 ? "danger" : "success";
    const rfTone: GcuiTone = conn.isOnline ? "success" : "warning";

    return [
      {
        id: "battery",
        name: "Aki 12V & Pembagi Q2",
        reading: `${t.v_bat.toFixed(2)} V (${t.adc_raw_mv} mV)`,
        status: batTone === "danger" ? "Kritis" : batTone === "warning" ? "Menurun" : "Normal",
        tone: batTone,
      },
      {
        id: "alternator",
        name: "Alternator & Pengisian",
        reading: t.engine_on ? `${t.v_bat.toFixed(2)} V aktif` : "Mesin mati",
        status: t.engine_on ? "Mengisi" : "Siaga",
        tone: altTone,
      },
      {
        id: "powertrain",
        name: "ECU Mesin & Starter",
        reading: t.engine_on ? `${t.rpm} rpm · ${t.temp_c} °C` : "Kunci kontak OFF",
        status: t.engine_on ? "Aktif" : "Siaga",
        tone: t.engine_on ? "info" : "neutral",
      },
      {
        id: "can_obd",
        name: "Bus CAN SN65HVD230",
        reading: t.dtc_cnt > 0 ? `${t.dtc_cnt} DTC (${t.dtc})` : "0 DTC · ISO 15765-4",
        status: t.can_ok === false ? "Gangguan" : t.dtc_cnt > 0 ? "Peringatan" : "Normal",
        tone: canTone,
      },
      {
        id: "esp32_core",
        name: "ESP32 & RTC DS3231",
        reading: `${t.rtc_temp_c.toFixed(1)} °C · Sleep ${t.shunt_sleep_ua} uA`,
        status: "Stabil",
        tone: "success",
      },
      {
        id: "rf_network",
        name: "Wi-Fi & Cloud Sync",
        reading: `${rssiInfo.value} · ${t.sync_ssid || conn.badgeText}`,
        status: conn.isOnline ? "Online" : "Offline",
        tone: rfTone,
      },
    ];
  }, [t, critV, conn, rssiInfo.value]);

  return (
    <div className="flex flex-col">
      <GcuiPageHeader
        groupLabel="Pemantauan"
        title="Monitoring & Topologi Unit"
        subtitle={`${selected.model} ${selected.trim} · Bay ${selected.bay} · ${selected.unit_id}`}
        actions={
          <>
            <select
              aria-label="Pilih unit untuk monitoring detail"
              value={selected.unit_id}
              onChange={(e) => selectUnit(e.target.value)}
              className="gcui-focus gcui-control h-11 rounded-[6px] bg-[var(--gc-surface)] px-3 text-xs font-medium text-[var(--gc-ink)] lg:h-9"
            >
              {units.map((u) => (
                <option key={u.unit_id} value={u.unit_id}>
                  {u.bay} · {u.model} ({u.telemetry.v_bat.toFixed(2)} V)
                </option>
              ))}
            </select>
            {isWarming && (
              <GcuiStatusPill
                label={
                  t.v_bat >= ALT_VERIFY_V
                    ? `Alternator Mengisi (${t.v_bat.toFixed(2)} V)`
                    : "Mesin Menyala"
                }
                tone="info"
                icon="radio"
              />
            )}
            <button
              type="button"
              onClick={() => onNavigateView("config", selected.unit_id)}
              className="gcui-focus gcui-btn-primary inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-3 text-xs font-medium lg:min-h-[36px]"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Kalibrasi Node</span>
            </button>
          </>
        }
      />

      {/* GCP Sub-Tabs Bar */}
      <div
        role="tablist"
        aria-label="Tampilan detail monitoring"
        className="gcui-no-print gcui-tablist flex overflow-x-auto border-b border-[var(--gc-border)] bg-[var(--gc-surface)] px-4 sm:px-6"
      >
        {(
          [
            { id: "metrics", label: "Metrik & Grafik" },
            { id: "topology", label: "Topologi Kelistrikan" },
            { id: "specs", label: "Spesifikasi Node & Kendaraan" },
          ] as const
        ).map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              role="tab"
              type="button"
              aria-selected={isActive}
              onClick={(e) => {
                handleSelectTab(tab.id);
                e.currentTarget.scrollIntoView?.({ block: "nearest", inline: "nearest" });
              }}
              className={cn(
                "gcui-focus gcui-tab-item after:hidden shrink-0 px-4 py-3 text-xs font-medium transition-colors whitespace-nowrap",
                isActive
                  ? "text-[var(--gc-primary)]"
                  : "text-[var(--gc-ink-muted)] hover:text-[var(--gc-ink)]",
              )}
            >
              <span>{tab.label}</span>
              {isActive && (
                <m.span
                  layoutId="gcui-monitoring-tab-indicator"
                  transition={SPRING_TAB}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-[var(--gc-primary)]"
                />
              )}
            </button>
          );
        })}
      </div>

      <div className="overflow-x-clip">
        <m.div
          key={activeTab}
          initial={{ x: tabDir * 14 }}
          animate={{ x: 0 }}
          transition={{ duration: 0.22, ease: EASE_SMOOTH }}
          className="space-y-6 p-4 sm:p-6"
        >
          {activeTab === "metrics" && (
            <>
              <div className="gcui-stagger-grid grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                <div className="gcui-card p-4">
                  <p className="text-xs font-medium text-[var(--gc-ink-muted)]">
                    Tegangan Terminal
                  </p>
                  <p className="mt-1 gcui-mono text-xl font-medium text-[var(--gc-ink)]">
                    <LiveNumber value={t.v_bat} decimals={2} suffix=" V" />
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--gc-ink-muted)]">
                    Komp. 25°C: {pred.compensatedV25.toFixed(2)} V
                  </p>
                </div>
                <div className="gcui-card p-4">
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-xs font-medium text-[var(--gc-ink-muted)]">ADC Raw GPIO34</p>
                    <GcuiInfoTip
                      label="Info ADC Raw GPIO34"
                      description="Pembacaan mentah milivolt dari pin ADC GPIO34 sebelum dikalikan faktor kalibrasi slope (m) dan offset (c)."
                    />
                  </div>
                  <p className="mt-1 gcui-mono text-xl font-medium text-[var(--gc-ink)]">
                    <LiveNumber value={t.adc_raw_mv} suffix=" mV" />
                  </p>
                  <p className="mt-0.5 gcui-mono text-xs text-[var(--gc-ink-muted)]">
                    m={cfg?.cal_slope?.toFixed(6) ?? "0.004704"}
                  </p>
                </div>
                <div className="gcui-card p-4">
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-xs font-medium text-[var(--gc-ink-muted)]">
                      Suhu RTC DS3231
                    </p>
                    <GcuiInfoTip
                      label="Info Suhu RTC DS3231"
                      description="Suhu ruang mesin/kabin dari sensor DS3231SN untuk mengompensasi ambang tegangan aki terhadap suhu standar 25°C."
                    />
                  </div>
                  <p className="mt-1 gcui-mono text-xl font-medium text-[var(--gc-ink)]">
                    <LiveNumber value={t.rtc_temp_c} decimals={1} suffix=" °C" />
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--gc-ink-muted)]">
                    Termal {pred.thermalFactor.toFixed(2)}x
                  </p>
                </div>
                <div className="gcui-card p-4">
                  <p className="text-xs font-medium text-[var(--gc-ink-muted)]">Energi Harian</p>
                  <p className="mt-1 gcui-mono text-xl font-medium text-[var(--gc-ink)]">
                    <LiveNumber value={t.daily_mah} decimals={2} suffix=" mAh" />
                  </p>
                  <p className="mt-0.5 gcui-mono text-xs text-[var(--gc-ink-muted)]">
                    <LiveNumber value={t.shunt_sleep_ua} prefix="Sleep " suffix=" µA" />
                  </p>
                </div>
                <div className="gcui-card p-4">
                  <p className="text-xs font-medium text-[var(--gc-ink-muted)]">Siklus Aktif</p>
                  <p className="mt-1 gcui-mono text-xl font-medium text-[var(--gc-ink)]">
                    {t.active_ms} ms
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--gc-ink-muted)]">
                    Sleep: {formatSleepInterval(t.sleep_cfg)}
                  </p>
                </div>
                <div className="gcui-card p-4">
                  <p className="text-xs font-medium text-[var(--gc-ink-muted)]">Koneksi Wi-Fi</p>
                  <p className="mt-1 gcui-mono text-xl font-medium text-[var(--gc-ink)]">
                    {rssiInfo.value}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-[var(--gc-ink-muted)]">
                    {t.sync_ssid && conn.isOnline ? t.sync_ssid : rssiInfo.note}
                  </p>
                </div>
              </div>

              <GcuiCard
                title="Deret Waktu Tegangan Aki (Cloud Monitoring)"
                subtitle={`Ambang kritis ${critV.toFixed(2)} V · Target pengisian alternator ${ALT_VERIFY_V.toFixed(1)} V`}
                actions={
                  <div className="flex flex-wrap items-center gap-2">
                    <TimeRangeSelector
                      value={timeRange}
                      onChange={setTimeRange}
                      layoutId="gcui-monitoring-range"
                      ariaLabel="Pilih rentang waktu grafik"
                      variant="gcui"
                    />
                    <button
                      type="button"
                      aria-pressed={showTempOverlay}
                      onClick={() => setShowTempOverlay((prev) => !prev)}
                      className={cn(
                        "gcui-focus inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium lg:min-h-[36px]",
                        showTempOverlay
                          ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
                          : "border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]",
                      )}
                    >
                      <Thermometer className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Overlay Suhu RTC</span>
                    </button>
                    <button
                      type="button"
                      disabled={series.length === 0}
                      onClick={() => {
                        const csv = buildVoltageSeriesCsv(selected, series);
                        downloadCsvFile(
                          csv,
                          `orion-tegangan-${selected.unit_id}-${toLocalIsoDate(new Date())}.csv`,
                        );
                        toast.success(
                          `Ekspor CSV tegangan ${selected.unit_id} (${series.length} titik) dimulai.`,
                        );
                      }}
                      className="gcui-focus gcui-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-3 text-xs font-medium disabled:opacity-50 lg:min-h-[36px]"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Ekspor CSV</span>
                    </button>
                    <GcuiStatusPill
                      label={formatGcuiPredictionStatus(pred.statusText)}
                      tone={
                        pred.tone === "crimson"
                          ? "danger"
                          : pred.tone === "amber"
                            ? "warning"
                            : "neutral"
                      }
                    />
                  </div>
                }
              >
                <div className="h-[320px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={series} margin={{ top: 12, right: 24, left: 0, bottom: 0 }}>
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
                        yAxisId="volt"
                        width={58}
                        domain={yDomain}
                        tickFormatter={(val: number) => `${Number(val).toFixed(1)} V`}
                        tick={{ fontSize: 12, fill: "var(--gc-ink-muted)" }}
                        axisLine={false}
                        tickLine={false}
                      />
                      {showTempOverlay && (
                        <YAxis
                          yAxisId="temp"
                          orientation="right"
                          width={48}
                          domain={[15, 50]}
                          tickFormatter={(val: number) => `${val}°C`}
                          tick={{ fontSize: 12, fill: "var(--gc-warning)" }}
                          axisLine={false}
                          tickLine={false}
                        />
                      )}
                      <Tooltip
                        content={
                          <TelemetryChartTooltip
                            variant="gcui"
                            critV={critV}
                            altVerifyV={ALT_VERIFY_V}
                          />
                        }
                      />
                      <ReferenceLine
                        yAxisId="volt"
                        y={critV}
                        stroke="var(--gc-danger)"
                        strokeDasharray="4 4"
                        label={{
                          value: `Kritis ${critV.toFixed(2)} V`,
                          position: "insideBottomRight",
                          fill: "var(--gc-danger)",
                          fontSize: 12,
                        }}
                      />
                      <ReferenceLine
                        yAxisId="volt"
                        y={ALT_VERIFY_V}
                        stroke="var(--gc-success)"
                        strokeDasharray="4 4"
                        label={{
                          value: `Pengisian ${ALT_VERIFY_V.toFixed(1)} V`,
                          position: "insideTopRight",
                          fill: "var(--gc-success)",
                          fontSize: 12,
                        }}
                      />
                      <Area
                        yAxisId="volt"
                        type="monotone"
                        dataKey="v"
                        name="Tegangan Aki (V)"
                        stroke="var(--gc-primary)"
                        strokeWidth={2}
                        fill="var(--gc-primary)"
                        fillOpacity={0.12}
                        dot={
                          series.length <= 2
                            ? { r: 4, fill: "var(--gc-primary)" }
                            : series.length <= 20
                              ? { r: 2.5, fill: "var(--gc-primary)", strokeWidth: 0 }
                              : false
                        }
                        isAnimationActive={false}
                      />
                      {showTempOverlay && (
                        <Line
                          yAxisId="temp"
                          type="monotone"
                          dataKey="rtcTemp"
                          name="Suhu RTC (°C)"
                          stroke="var(--gc-warning)"
                          strokeWidth={2}
                          dot={series.length <= 2 ? { r: 3, fill: "var(--gc-warning)" } : false}
                          isAnimationActive={false}
                        />
                      )}
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--gc-ink-muted)]">
                  <span className="gcui-mono">{chartModel.windowCaption}</span>
                  {resolvedSeries.isSinglePointLive && (
                    <span>
                      Baru {series.length} sampel asli tersimpan di MySQL; menunggu siklus kirim
                      ESP32 berikutnya.
                    </span>
                  )}
                </div>
                {chartModel.sparseNotice && (
                  <p className="mt-1.5 rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] px-3 py-2 text-xs text-[var(--gc-ink-secondary)]">
                    {chartModel.sparseNotice}
                  </p>
                )}
              </GcuiCard>
            </>
          )}

          {activeTab === "topology" && (
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
              <GcuiCard
                title="Skema Jalur Kelistrikan & Node ORION"
                subtitle="Klik subsistem pada diagram atau daftar samping untuk menginspeksi tegangan dan status jalur"
                className="xl:col-span-7"
                actions={
                  <span className="inline-flex items-center gap-1.5 text-xs text-[var(--gc-ink-muted)]">
                    <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{NODE_LABELS[activeNode]}</span>
                  </span>
                }
              >
                <GcuiTopologyDiagram
                  unit={selected}
                  activeNode={activeNode}
                  onSelectNode={setActiveNode}
                  config={cfg}
                  isLiveApi={dataSource === "LIVE_API"}
                />
              </GcuiCard>

              <div className="space-y-5 xl:col-span-5">
                <GcuiCard
                  title="Status 6 Subsistem Kelistrikan"
                  subtitle="Ringkasan kondisi setiap jalur tanpa harus membaca kode skematik"
                  noPadding
                >
                  <ul className="divide-y divide-[var(--gc-border)]">
                    {subsystems.map((sub) => {
                      const isFocused = activeNode === sub.id;
                      return (
                        <li key={sub.id}>
                          <button
                            type="button"
                            onClick={() => setActiveNode(isFocused ? "all" : sub.id)}
                            className={cn(
                              "gcui-focus flex min-h-[44px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-xs transition-colors hover:bg-[var(--gc-hover)]",
                              isFocused && "bg-[var(--gc-active-bg)]",
                            )}
                          >
                            <div className="min-w-0">
                              <p className="font-medium text-[var(--gc-ink)]">{sub.name}</p>
                              <p className="gcui-mono text-xs text-[var(--gc-ink-muted)] truncate">
                                {sub.reading}
                              </p>
                            </div>
                            <GcuiStatusPill
                              label={sub.status}
                              tone={sub.tone === "success" ? "neutral" : sub.tone}
                            />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </GcuiCard>

                <GcuiCard
                  title="Profil Elektrikal OEM"
                  subtitle={`${selected.model} ${selected.trim}`}
                >
                  <dl className="divide-y divide-[var(--gc-border)] text-xs">
                    {[
                      { k: "Mesin", v: profile.engineCode },
                      { k: "Spesifikasi Aki", v: profile.batterySpec },
                      { k: "Alternator", v: profile.alternatorSpec },
                      { k: "Kisaran Idle RPM", v: profile.idleRpmRange },
                      { k: "Cut-In Pengisian", v: profile.cutInRpm },
                      {
                        k: "Kapasitas Tangki",
                        v: `${profile.fuelTankLiters} L (${profile.fuelType})`,
                      },
                    ].map((row) => (
                      <div key={row.k} className="flex items-start justify-between gap-3 py-2">
                        <dt className="text-[var(--gc-ink-muted)]">{row.k}</dt>
                        <dd className="text-right font-medium text-[var(--gc-ink)]">{row.v}</dd>
                      </div>
                    ))}
                  </dl>
                </GcuiCard>
              </div>
            </div>
          )}

          {activeTab === "specs" && (
            <GcuiCard
              title="Metadata Identitas & Telemetri Terakhir"
              subtitle="Data identifikasi kendaraan ISO 3779 dan paket terakhir yang tersimpan di server"
              actions={<Cpu className="h-4 w-4 text-[var(--gc-ink-muted)]" aria-hidden="true" />}
            >
              <dl className="grid grid-cols-1 gap-x-8 gap-y-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
                {[
                  { k: "Unit ID Node", v: selected.unit_id, mono: true },
                  { k: "Nomor Rangka (VIN)", v: selected.vin, mono: true },
                  { k: "Model & Trim", v: `${selected.model} ${selected.trim}` },
                  ...(vinMeta
                    ? [
                        {
                          k: "Pabrikan & Negara (WMI)",
                          v: `${vinMeta.manufacturer ?? vinMeta.brand ?? vinMeta.wmi}${vinMeta.country ? ` (${vinMeta.country})` : ""}`,
                        },
                        {
                          k: "Sasis & Mesin ISO 3779",
                          v:
                            [vinMeta.chassis_code, vinMeta.engine_family]
                              .filter(Boolean)
                              .join(" · ") || vinMeta.vds,
                          mono: true,
                        },
                        {
                          k: "Tahun Model VIN",
                          v: vinMeta.year ? String(vinMeta.year) : "--",
                          mono: true,
                        },
                      ]
                    : []),
                  { k: "Warna", v: selected.color },
                  { k: "Lokasi Bay", v: selected.bay, mono: true },
                  { k: "Status Koneksi", v: conn.badgeText },
                  { k: "Nomor Urut Paket (Seq)", v: String(t.seq ?? 0), mono: true },
                  { k: "Jumlah Boot", v: String(t.boot), mono: true },
                  { k: "Buffer Antrean Flash", v: `${selected.buffer_used} rekaman`, mono: true },
                  {
                    k: "SSID Sinkronisasi",
                    v: t.sync_ssid || selected.sync_ssid || "--",
                    mono: true,
                  },
                  { k: "Slope Kalibrasi (m)", v: String(cfg?.cal_slope ?? 0.0047037), mono: true },
                  { k: "Offset Kalibrasi (c)", v: String(cfg?.cal_offset ?? 0.16), mono: true },
                ].map((item) => (
                  <div key={item.k} className="border-b border-[var(--gc-border)] pb-2">
                    <dt className="text-xs font-medium text-[var(--gc-ink-muted)]">{item.k}</dt>
                    <dd
                      className={cn(
                        "mt-0.5 text-sm font-medium text-[var(--gc-ink)]",
                        item.mono && "gcui-mono",
                      )}
                    >
                      {item.v}
                    </dd>
                  </div>
                ))}
              </dl>
            </GcuiCard>
          )}
        </m.div>
      </div>
    </div>
  );
}
