import { useEffect, useMemo, useRef, useState } from "react";
import {
  BatteryCharging,
  CheckCircle2,
  Clock,
  Download,
  History,
  Power,
  RefreshCw,
  RotateCcw,
  Thermometer,
} from "lucide-react";
import { toast } from "sonner";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useTelemetry } from "@/context/TelemetryContext";
import {
  ALT_VERIFY_V,
  WARMUP_SESSION,
  getUnitConnectionState,
  voltageHistory,
  type VehicleUnit,
} from "@/data/mockTelemetry";
import { computeBatteryPrediction } from "@/lib/battery-analytics";
import {
  buildWarmupHistoryCsv,
  DAY_OF_WEEK_OPTIONS,
  DEFAULT_TEMPORAL_FILTER,
  downloadCsvFile,
  filterWarmupSessions,
  formatShortDayLabel,
  hasActiveTemporalFilter,
  toLocalIsoDate,
  type TemporalFilterState,
  type WarmupSopFilter,
} from "@/lib/log-filters";
import {
  formatPredictionStatusId,
  formatUnitStatusLabel,
  formatWarmupMmSs,
  isUnitWarmingUp,
  parseWarmupAuditEvent,
  type ParsedWarmupSessionRow,
} from "@/lib/telemetry-formatters";
import { ResolveCheck } from "./motion-bits";
import { Led, Panel, fmtV, unitTone } from "./primitives";
import { TelemetryChartTooltip } from "@/components/shared/TelemetryChartTooltip";
import { TimeRangeSelector } from "@/components/shared/TimeRangeSelector";
import { UnitQuickSelector } from "./UnitQuickSelector";
import { cn } from "@/lib/utils";
import { computeVoltageChartDomain } from "@/components/gcui/gcui-formatters";
import {
  formatCompactCategoryTick,
  prepareChartTimeSeries,
  type GcuiTimeRange,
} from "@/lib/chart-time-series";

const WARMUP_TARGET_SEC = 600; // 10 minutes SOP Mitsubishi alternator charge

type CompletedWarmupLog = ParsedWarmupSessionRow;

interface LiveWarmupSample {
  t: string;
  rpm: number;
  temp: number;
  v: number;
}

const SIMULATOR_COMPLETED_LOGS: CompletedWarmupLog[] = [
  {
    id: "SIM-LOG-01",
    unit_id: "MITSUBISHI-STOCK-02",
    bay: "A-04",
    model: "XFORCE",
    timestamp: "08:15 WIB",
    rawTimestamp: `${toLocalIsoDate(new Date())} 08:15:00`,
    durationSec: 620,
    peakV: 14.18,
    sopStatus: "PASS",
  },
  {
    id: "SIM-LOG-02",
    unit_id: "MITSUBISHI-STOCK-01",
    bay: "A-01",
    model: "PAJERO SPORT",
    timestamp: "09:05 WIB",
    rawTimestamp: `${toLocalIsoDate(new Date())} 09:05:00`,
    durationSec: 280,
    peakV: 13.85,
    sopStatus: "INCOMPLETE",
  },
];

function resolveInitialElapsedSec(u: VehicleUnit): number {
  const runSec =
    typeof u.telemetry.run_time_s === "number" && u.telemetry.run_time_s > 0
      ? u.telemetry.run_time_s
      : 0;
  return Math.min(runSec, WARMUP_TARGET_SEC);
}

export function WarmupQueueModule() {
  const {
    units,
    selected,
    selectUnit,
    simulate,
    configs,
    dataSource,
    apiStatus,
    isOfflineSnapshot,
    pollNow,
    history,
    auditLogs,
    setActiveModule,
  } = useTelemetry();

  const warmupStartRef = useRef<Record<string, number>>({});
  const peakVoltagesRef = useRef<Record<string, number>>({});
  const [warmupStartTimes, setWarmupStartTimes] = useState<Record<string, number>>({});
  const [liveCurveMap, setLiveCurveMap] = useState<Record<string, LiveWarmupSample[]>>({});
  const [recordedSessions, setRecordedSessions] = useState<CompletedWarmupLog[]>([]);
  const [historyUnitId, setHistoryUnitId] = useState<string>("ALL");
  const [historySop, setHistorySop] = useState<WarmupSopFilter>("ALL");
  const [historyTemporal, setHistoryTemporal] =
    useState<TemporalFilterState>(DEFAULT_TEMPORAL_FILTER);
  const [standbyRange, setStandbyRange] = useState<GcuiTimeRange>("all");
  const [, setTick] = useState(0);

  const hasRunningUnit = units.some((u) => u.in_yard && isUnitWarmingUp(u, ALT_VERIFY_V));

  // Run 1-second stopwatch tick only while at least one engine is actively warming up
  useEffect(() => {
    if (!hasRunningUnit) return;
    const interval = setInterval(() => {
      setTick((t) => t + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [hasRunningUnit]);

  // Automatic detection of engine start / alternator surge and shutdown session logging
  useEffect(() => {
    const now = Date.now();
    const nextStarts = { ...warmupStartRef.current };
    const nextPeaks = { ...peakVoltagesRef.current };
    const newLogs: CompletedWarmupLog[] = [];
    let startsChanged = false;
    const curveUpdates: Record<string, LiveWarmupSample> = {};

    for (const u of units) {
      const isRunning = isUnitWarmingUp(u, ALT_VERIFY_V);
      const startedAt = nextStarts[u.unit_id];

      if (isRunning) {
        if (!startedAt) {
          const initialOffsetMs = resolveInitialElapsedSec(u) * 1000;
          nextStarts[u.unit_id] = now - initialOffsetMs;
          nextPeaks[u.unit_id] = u.telemetry.v_bat;
          startsChanged = true;
        } else if (u.telemetry.v_bat > (nextPeaks[u.unit_id] ?? 0)) {
          nextPeaks[u.unit_id] = u.telemetry.v_bat;
        }

        const timeLabel = new Date(now).toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
        });
        curveUpdates[u.unit_id] = {
          t: timeLabel,
          rpm: Math.max(0, u.telemetry.rpm),
          temp: u.telemetry.temp_c > -40 ? Math.max(0, u.telemetry.temp_c) : 0,
          v: Number(u.telemetry.v_bat.toFixed(2)),
        };
      } else if (startedAt) {
        const durationSec = Math.floor((now - startedAt) / 1000);
        const peakV = nextPeaks[u.unit_id] ?? u.telemetry.v_bat;
        if (durationSec >= 5) {
          const dt = new Date(now);
          const hh = String(dt.getHours()).padStart(2, "0");
          const mm = String(dt.getMinutes()).padStart(2, "0");
          const ss = String(dt.getSeconds()).padStart(2, "0");
          const timeStr = `${hh}:${mm}`;
          newLogs.push({
            id: `LOG-${now.toString().slice(-4)}-${u.bay}`,
            unit_id: u.unit_id,
            bay: u.bay,
            model: u.model,
            timestamp: `${timeStr} WIB`,
            rawTimestamp: `${toLocalIsoDate(dt)} ${hh}:${mm}:${ss}`,
            durationSec,
            peakV,
            sopStatus:
              durationSec >= WARMUP_TARGET_SEC && peakV >= ALT_VERIFY_V ? "PASS" : "INCOMPLETE",
          });
        }
        delete nextStarts[u.unit_id];
        delete nextPeaks[u.unit_id];
        startsChanged = true;
      }
    }

    warmupStartRef.current = nextStarts;
    peakVoltagesRef.current = nextPeaks;

    if (startsChanged) {
      setWarmupStartTimes(nextStarts);
    }
    if (newLogs.length > 0) {
      setRecordedSessions((prev) => [...newLogs, ...prev].slice(0, 12));
    }
    if (Object.keys(curveUpdates).length > 0) {
      setLiveCurveMap((prev) => {
        let updated: Record<string, LiveWarmupSample[]> | null = null;
        for (const [uid, sample] of Object.entries(curveUpdates)) {
          const existing = prev[uid] ?? [];
          const last = existing[existing.length - 1];
          if (
            !last ||
            last.rpm !== sample.rpm ||
            last.temp !== sample.temp ||
            last.v !== sample.v
          ) {
            if (!updated) updated = { ...prev };
            updated[uid] = [...existing.slice(-39), sample];
          }
        }
        return updated ?? prev;
      });
    }
  }, [units]);

  const t = selected.telemetry;
  const critV = configs[selected.unit_id]?.crit_v ?? 11.8;
  const isEngineOn = isUnitWarmingUp(selected, ALT_VERIFY_V);
  const isAlternatorVerified = t.v_bat >= ALT_VERIFY_V;
  const conn = getUnitConnectionState(selected, dataSource === "LIVE_API");

  // Active stopwatch calculation for selected unit (uses real run_time_s fallback on first paint)
  const recordedStart = warmupStartTimes[selected.unit_id];
  const elapsedSec = isEngineOn
    ? typeof recordedStart === "number"
      ? Math.max(0, Math.floor((Date.now() - recordedStart) / 1000))
      : resolveInitialElapsedSec(selected)
    : 0;
  const remainingSec = Math.max(0, WARMUP_TARGET_SEC - elapsedSec);
  const progressPct = Math.min(100, Math.round((elapsedSec / WARMUP_TARGET_SEC) * 100));
  const isSopTargetMet = isEngineOn && elapsedSec >= WARMUP_TARGET_SEC;

  // Fleet Warmup Statistics
  const warmingCount = units.filter((u) => isUnitWarmingUp(u, ALT_VERIFY_V)).length;
  const verifiedCount = units.filter((u) => u.telemetry.v_bat >= ALT_VERIFY_V).length;
  const pendingQueue = units
    .filter((u) => !isUnitWarmingUp(u, ALT_VERIFY_V) && u.telemetry.v_bat < 12.3)
    .sort((a, b) => a.telemetry.v_bat - b.telemetry.v_bat);

  const selectedHistory = useMemo(() => {
    const pts = history[selected.unit_id];
    if (dataSource === "LIVE_API") {
      if (pts && pts.length > 0) return pts;
      const label = selected.last_seen ? selected.last_seen.slice(11, 16) : "LIVE";
      return [
        {
          t: label,
          v: t.v_bat,
          ...(typeof t.ts_epoch === "number" ? { ts: t.ts_epoch } : {}),
        },
      ];
    }
    return pts && pts.length >= 1 ? pts : voltageHistory(t.v_bat, t.engine_on);
  }, [history, selected.unit_id, selected.last_seen, dataSource, t.v_bat, t.ts_epoch, t.engine_on]);

  const prediction = useMemo(
    () => computeBatteryPrediction(selectedHistory, t.v_bat, critV, t.engine_on, t.rtc_temp_c),
    [selectedHistory, t.v_bat, critV, t.engine_on, t.rtc_temp_c],
  );

  // Honest visible session & automatic server audit history
  const visibleCompletedLogs = useMemo(() => {
    const activeUnitMap = new Map(units.map((u) => [u.unit_id, u]));
    const parsedServerLogs: CompletedWarmupLog[] = [];
    for (const ev of auditLogs) {
      const unit = activeUnitMap.get(ev.unit_id);
      if (!unit) continue;
      const parsed = parseWarmupAuditEvent(ev, unit);
      if (parsed) parsedServerLogs.push(parsed);
    }
    if (dataSource === "SIMULATOR") {
      return [...recordedSessions, ...SIMULATOR_COMPLETED_LOGS, ...parsedServerLogs];
    }
    const filteredRecorded = recordedSessions.filter((r) => activeUnitMap.has(r.unit_id));
    return [...filteredRecorded, ...parsedServerLogs];
  }, [dataSource, recordedSessions, auditLogs, units]);

  const selectedLastSession = visibleCompletedLogs.find((l) => l.unit_id === selected.unit_id);

  const filteredCompletedLogs = useMemo(
    () =>
      filterWarmupSessions(visibleCompletedLogs, {
        unitId: historyUnitId,
        sopStatus: historySop,
        temporal: historyTemporal,
      }),
    [visibleCompletedLogs, historyUnitId, historySop, historyTemporal],
  );

  const hasHistoryFilters =
    historyUnitId !== "ALL" || historySop !== "ALL" || hasActiveTemporalFilter(historyTemporal);

  const resetHistoryFilters = () => {
    setHistoryUnitId("ALL");
    setHistorySop("ALL");
    setHistoryTemporal(DEFAULT_TEMPORAL_FILTER);
  };

  const handleExportWarmupCsv = () => {
    const csv = buildWarmupHistoryCsv(filteredCompletedLogs);
    downloadCsvFile(csv, `orion-hmi-pemanasan-${toLocalIsoDate(new Date())}.csv`);
    toast.success(`Ekspor CSV sesi pemanasan (${filteredCompletedLogs.length} baris) dimulai.`);
  };

  const standbyChartModel = useMemo(
    () => prepareChartTimeSeries(selectedHistory, standbyRange, { maxTicks: 5 }),
    [selectedHistory, standbyRange],
  );

  const standbyYDomain = useMemo(
    () => computeVoltageChartDomain(standbyChartModel.points, critV),
    [standbyChartModel.points, critV],
  );

  // Honest dynamic telemetry curve aligned to unit state & data source
  const chartData = useMemo(() => {
    if (isEngineOn) {
      if (dataSource === "LIVE_API") {
        const samples = liveCurveMap[selected.unit_id];
        if (samples && samples.length > 0) return samples;
        return [
          {
            t: selected.last_seen ? selected.last_seen.slice(11, 16) : "LIVE",
            rpm: Math.max(0, t.rpm),
            temp: t.temp_c > -40 ? Math.max(0, t.temp_c) : 0,
            v: Number(t.v_bat.toFixed(2)),
          },
        ];
      }
      return [
        ...WARMUP_SESSION.slice(0, -1),
        {
          t: WARMUP_SESSION[WARMUP_SESSION.length - 1]!.t,
          rpm: Math.max(0, t.rpm),
          temp: t.temp_c > -40 ? Math.max(0, t.temp_c) : 0,
          v: Number(t.v_bat.toFixed(2)),
        },
      ];
    }

    return standbyChartModel.points.map((pt) => ({
      t: pt.t,
      ts: pt.ts,
      tooltipTime: pt.tooltipTime,
      rpm: 0,
      temp:
        typeof pt.rtc_temp_c === "number" && Number.isFinite(pt.rtc_temp_c)
          ? Number(pt.rtc_temp_c.toFixed(1))
          : Number(t.rtc_temp_c.toFixed(1)),
      v: Number(pt.v.toFixed(2)),
    }));
  }, [
    isEngineOn,
    dataSource,
    liveCurveMap,
    selected.unit_id,
    selected.last_seen,
    t.rpm,
    t.temp_c,
    t.v_bat,
    t.rtc_temp_c,
    standbyChartModel.points,
  ]);

  const handleToggleSandboxContact = () => {
    if (isEngineOn) {
      simulate("STANDBY");
    } else {
      simulate("WARMUP");
    }
  };

  return (
    <div className="module-warmup flex h-full min-h-0 flex-1 flex-col gap-3 lg:overflow-hidden">
      <h1 className="sr-only">Antrean Pemanasan Mesin &amp; Verifikasi Alternator</h1>
      {dataSource === "LIVE_API" && (apiStatus === "FALLBACK_ERROR" || isOfflineSnapshot) && (
        <div
          role="alert"
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-[4px] border border-amber/60 bg-amber/10 px-3 py-2 num text-xs text-amber"
        >
          <span>Koneksi Live API terputus. Menampilkan cache snapshot terakhir.</span>
          <button
            type="button"
            onClick={pollNow}
            className="inline-flex min-h-[44px] sm:min-h-[34px] cursor-pointer items-center gap-1.5 rounded-[4px] border border-amber/60 bg-background px-3 py-1 text-xs font-semibold text-amber hover:bg-amber/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <RefreshCw size={12} aria-hidden="true" />
            <span>Coba Muat Ulang</span>
          </button>
        </div>
      )}
      <div
        data-guide-target="m03-kpi"
        className="panel panel-toolbar flex shrink-0 flex-wrap items-center justify-between gap-3 px-4 py-2.5"
      >
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Thermometer className="text-muted-foreground shrink-0" size={16} aria-hidden="true" />
            <span className="font-display text-xs font-semibold text-foreground">
              Pemantauan Pemanasan Mesin (SOP 10 Menit Mitsubishi)
            </span>
          </div>
          <div className="hidden sm:flex items-center gap-2 border-l border-hairline/80 pl-3 num text-xs text-muted-foreground">
            <span>Deteksi Otomatis Tegangan Alternator &ge; {ALT_VERIFY_V.toFixed(2)}V</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 num text-xs">
          <div className="flex items-center gap-1.5 rounded-[4px] border border-hairline bg-secondary/50 px-2.5 py-1">
            {warmingCount > 0 && <Led tone="emerald" />}
            <span className="text-muted-foreground">Sedang Nyala:</span>
            <span className="font-semibold text-foreground">{warmingCount} Unit</span>
          </div>
          <div className="flex items-center gap-1.5 rounded-[4px] border border-hairline bg-secondary/50 px-2.5 py-1">
            <span className="text-muted-foreground">&ge; {ALT_VERIFY_V.toFixed(2)}V OK:</span>
            <span className="font-semibold text-foreground">{verifiedCount} Unit</span>
          </div>
          <div className="flex items-center gap-1.5 rounded-[4px] border border-hairline bg-secondary/50 px-2.5 py-1">
            <span className="text-muted-foreground">Menunggu:</span>
            <span
              className={cn(
                "font-semibold",
                pendingQueue.length > 0 ? "text-amber" : "text-foreground",
              )}
            >
              {pendingQueue.length} Unit
            </span>
          </div>
        </div>
      </div>

      {/* Target Node Quick-Selection Bar (Adapts cleanly for > 12 units) */}
      <div className="shrink-0 rounded-[4px] border border-hairline bg-card/75 px-3 py-1.5 min-w-0">
        <UnitQuickSelector
          units={units}
          selectedId={selected.unit_id}
          onSelect={selectUnit}
          guideTarget="m03-unit-strip"
          label={`Pilih Unit (${units.length}):`}
          ariaLabel="Pilih unit antrean pemanasan"
          getOptionLabel={(u) => {
            const uWarm = isUnitWarmingUp(u, ALT_VERIFY_V);
            return `Bay ${u.bay} (${fmtV(u.telemetry.v_bat)}V)${uWarm ? " [RUN]" : ""}`;
          }}
          getPillClassName={(u, isSelected) => {
            const uWarm = isUnitWarmingUp(u, ALT_VERIFY_V);
            return isSelected
              ? "border-foreground/70 bg-foreground/10 font-semibold text-foreground"
              : uWarm
                ? "border-emerald/50 bg-emerald/10 text-emerald font-medium"
                : "border-input bg-background/50 text-muted-foreground hover:border-muted-foreground hover:text-foreground";
          }}
          renderPillContent={(u) => {
            const uWarm = isUnitWarmingUp(u, ALT_VERIFY_V);
            return (
              <>
                {uWarm && <Led tone="emerald" />}
                <span>{u.bay}</span>
                <span className="text-xs text-muted-foreground">({fmtV(u.telemetry.v_bat)}V)</span>
                {uWarm && <span className="text-xs font-semibold text-emerald">RUN</span>}
              </>
            );
          }}
        />
      </div>

      <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[1.1fr_1fr] lg:overflow-hidden">
        <div className="flex min-h-0 flex-col gap-3 lg:overflow-hidden">
          {/* Active Warm-Up Console for Selected Unit */}
          <Panel
            title={`Konsol Pemantauan: Bay ${selected.bay} (${selected.model})`}
            code="SOP"
            guideTarget="m03-console"
            className="shrink-0 lg:max-h-[65%]"
            right={
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={cn(
                    "num inline-flex items-center gap-1 rounded-[4px] border px-2 py-0.5 text-xs font-semibold",
                    conn.isOnline
                      ? "border-emerald/50 bg-emerald/15 text-emerald"
                      : "border-hairline bg-secondary/70 text-muted-foreground",
                  )}
                >
                  {conn.isOnline && <Led tone="emerald" />}
                  {conn.badgeText}
                </span>
                <span
                  className={cn(
                    "num inline-flex items-center gap-1.5 rounded-[4px] border px-2.5 py-0.5 text-xs font-semibold",
                    isEngineOn
                      ? "border-emerald/50 bg-emerald/10 text-emerald"
                      : "border-hairline bg-secondary/60 text-muted-foreground",
                  )}
                >
                  {isEngineOn && <Led tone="emerald" />}
                  {isEngineOn ? "MESIN MENYALA (RUN - ALTERNATOR AKTIF)" : "STANDBY (KONTAK MATI)"}
                </span>
              </div>
            }
          >
            <div className="space-y-2.5">
              <div className="rounded-[4px] border border-hairline bg-background/50 p-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="label-hmi text-xs text-muted-foreground">
                      {isEngineOn
                        ? "Stopwatch Durasi Nyala Mesin (Target SOP: 10:00)"
                        : "Durasi Pemanasan (Siap Deteksi Otomatis)"}
                    </div>
                    <div className="mt-0.5 font-mono text-2xl sm:text-3xl font-semibold tracking-tight text-foreground">
                      {isEngineOn ? formatWarmupMmSs(elapsedSec) : "00:00"}
                      <span className="ml-2 text-xs font-normal text-muted-foreground">
                        {isEngineOn
                          ? isSopTargetMet
                            ? "(SOP 10 Menit Tercapai)"
                            : `(Sisa target: ${formatWarmupMmSs(remainingSec)})`
                          : "(Menunggu Mesin Dinyalakan di Lapangan)"}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span
                      className={cn(
                        "num inline-flex items-center gap-1.5 rounded-[4px] border px-2.5 py-1 text-xs font-semibold whitespace-nowrap",
                        isAlternatorVerified
                          ? "border-emerald/50 bg-emerald/15 text-emerald"
                          : isEngineOn
                            ? "border-amber/50 bg-amber/10 text-amber"
                            : "border-hairline bg-secondary/50 text-muted-foreground",
                      )}
                    >
                      <BatteryCharging size={13} className="shrink-0" aria-hidden="true" />
                      {isAlternatorVerified
                        ? `Alternator OK (${fmtV(t.v_bat)}V)`
                        : isEngineOn
                          ? `Mengisi (${fmtV(t.v_bat)}V)`
                          : `Standby (${fmtV(t.v_bat)}V)`}
                    </span>
                  </div>
                </div>

                <div className="mt-2 space-y-1">
                  <div className="flex justify-between num text-xs text-muted-foreground">
                    <span>Progres Pengisian SOP 10 Menit:</span>
                    <span className="font-semibold text-foreground">{progressPct}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-[4px] bg-muted">
                    <div
                      className={cn(
                        "h-full transition-[width] duration-500",
                        isSopTargetMet
                          ? "bg-emerald"
                          : isEngineOn
                            ? "bg-foreground"
                            : "bg-muted-foreground/30",
                      )}
                      style={{ width: `${isEngineOn ? progressPct : 0}%` }}
                    />
                  </div>
                </div>

                {/* SOP Status Notice Box */}
                <div
                  className={cn(
                    "mt-2 rounded-[4px] border px-2.5 py-2 num text-xs leading-snug",
                    isSopTargetMet
                      ? "border-emerald/50 bg-emerald/10 text-emerald"
                      : isEngineOn
                        ? "border-amber/50 bg-amber/10 text-foreground"
                        : "border-hairline bg-secondary/30 text-muted-foreground",
                  )}
                >
                  {isSopTargetMet ? (
                    <div className="flex items-start gap-2">
                      <CheckCircle2
                        size={15}
                        aria-hidden="true"
                        className="mt-0.5 shrink-0 text-emerald"
                      />
                      <span>
                        <strong>SOP 10 Menit Terpenuhi.</strong> Alternator telah mengisi baterai
                        optimal selama {formatWarmupMmSs(elapsedSec)} pada tegangan {fmtV(t.v_bat)}
                        V. Target tercapai, mesin sudah dapat dimatikan.
                      </span>
                    </div>
                  ) : isEngineOn ? (
                    <div className="flex items-start gap-2">
                      <BatteryCharging
                        size={15}
                        aria-hidden="true"
                        className="mt-0.5 shrink-0 text-amber"
                      />
                      <span>
                        <strong>Proses Pemanasan Berlangsung:</strong> Alternator aktif mengisi aki.
                        Butuh {formatWarmupMmSs(remainingSec)} lagi untuk mencapai target 10 menit.
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-start gap-2">
                      <Clock
                        size={15}
                        aria-hidden="true"
                        className="mt-0.5 shrink-0 text-muted-foreground"
                      />
                      <div>
                        <span>
                          <strong>Deteksi Otomatis Aktif:</strong> Stopwatch pemanasan mulai
                          berjalan otomatis saat mesin dinyalakan (tegangan naik &ge;{" "}
                          {ALT_VERIFY_V.toFixed(2)}V atau kontak ON). ·{" "}
                          <span className="text-foreground">
                            {formatPredictionStatusId(prediction.statusText)}
                          </span>
                        </span>
                        {selectedLastSession && (
                          <div className="mt-1 text-xs text-foreground/80">
                            Catatan Terakhir: {selectedLastSession.timestamp}
                            {selectedLastSession.durationSec !== null &&
                            selectedLastSession.peakV !== null
                              ? ` (${formatWarmupMmSs(selectedLastSession.durationSec)}, Puncak ${fmtV(selectedLastSession.peakV)}V)`
                              : ""}
                            {" · "}Status:{" "}
                            {selectedLastSession.sopStatus === "PASS"
                              ? "Lolos 10 Menit"
                              : selectedLastSession.sopStatus === "STARTED"
                                ? "Dimulai (Otomatis)"
                                : "Belum Tuntas"}
                            .
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Real-time Telemetry Stats Row (Hardware Pin 34 + OBD-II Mode 01/03) */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-[4px] border border-hairline bg-background/40 p-2">
                  <div className="label-hmi text-xs">Voltase Aki &amp; ADC</div>
                  <div
                    className={cn(
                      "num mt-0.5 text-sm font-semibold",
                      isAlternatorVerified
                        ? "text-emerald"
                        : t.crit_alert
                          ? "text-crimson"
                          : "text-foreground",
                    )}
                  >
                    {fmtV(t.v_bat)}{" "}
                    <span className="text-xs font-normal text-muted-foreground">V</span>
                  </div>
                  <div className="num mt-0.5 text-xs text-muted-foreground">
                    {t.adc_raw_mv} mV · 25°C: {prediction.compensatedV25.toFixed(2)}V
                  </div>
                </div>

                <div className="rounded-[4px] border border-hairline bg-background/40 p-2">
                  <div className="label-hmi text-xs">Putaran &amp; Beban</div>
                  <div
                    className={cn(
                      "num mt-0.5 text-sm font-semibold",
                      isEngineOn ? "text-emerald" : "text-muted-foreground",
                    )}
                  >
                    {isEngineOn && t.rpm > 0 ? t.rpm : "----"}
                    {isEngineOn && t.rpm > 0 && (
                      <span className="ml-1 text-xs font-normal text-muted-foreground">RPM</span>
                    )}
                  </div>
                  <div className="num mt-0.5 text-xs text-muted-foreground">
                    Beban: {(t.load_pct ?? 0).toFixed(1)}% · ECU: {(t.ecu_v ?? 0).toFixed(2)}V
                  </div>
                </div>

                <div className="rounded-[4px] border border-hairline bg-background/40 p-2">
                  <div className="label-hmi text-xs">Coolant &amp; RTC</div>
                  <div
                    className={cn(
                      "num mt-0.5 text-sm font-semibold",
                      isEngineOn && t.temp_c >= 60
                        ? "text-emerald"
                        : isEngineOn
                          ? "text-amber"
                          : "text-muted-foreground",
                    )}
                  >
                    {isEngineOn && t.temp_c > 0 ? `${t.temp_c}°C` : "Standby"}
                  </div>
                  <div className="num mt-0.5 text-xs text-muted-foreground">
                    RTC: {t.rtc_temp_c.toFixed(1)}°C · IAT: {t.iat_c ?? 0}°C
                  </div>
                </div>

                <div className="rounded-[4px] border border-hairline bg-background/40 p-2">
                  <div className="label-hmi text-xs">Diagnostik &amp; BBM</div>
                  <div
                    className={cn(
                      "num mt-0.5 text-sm font-semibold",
                      t.dtc_cnt > 0 ? "text-crimson" : "text-emerald",
                    )}
                  >
                    {t.dtc_cnt > 0 ? `${t.dtc} (${t.dtc_cnt} DTC)` : "0 DTC (OK)"}
                  </div>
                  <div className="num mt-0.5 text-xs text-muted-foreground">
                    BBM: {(t.fuel_pct ?? 0).toFixed(1)}% · {(t.fuel_rate_lh ?? 0).toFixed(2)} L/j
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex min-h-[44px] md:min-h-[36px] items-center gap-1.5 rounded-[4px] border border-hairline bg-secondary/40 px-3 py-1.5 num text-xs text-muted-foreground">
                    {isEngineOn && <Led tone="emerald" />}
                    <span>
                      {isEngineOn
                        ? isAlternatorVerified
                          ? "Deteksi Otomatis: Alternator Mengisi"
                          : "Deteksi Otomatis: Mesin Menyala"
                        : "Deteksi Otomatis: Menunggu Kontak ON"}
                    </span>
                  </span>

                  <button
                    type="button"
                    onClick={() => setActiveModule("04")}
                    className="flex min-h-[44px] md:min-h-[36px] cursor-pointer items-center gap-1.5 rounded-[4px] border border-input bg-secondary/40 px-3 py-1.5 num text-xs font-medium text-foreground transition-colors hover:border-foreground/60 hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    title="Buka instrumen lengkap OBD-II di Modul 04"
                  >
                    <span>Instrumen OBD-II</span>
                  </button>
                </div>

                {/* Sandbox Demo Trigger (Only visible during local/simulator mode) */}
                {dataSource === "SIMULATOR" && (
                  <button
                    type="button"
                    onClick={handleToggleSandboxContact}
                    className="flex min-h-[44px] md:min-h-[36px] cursor-pointer items-center gap-1.5 rounded-[4px] border border-input/80 bg-background px-3 py-1.5 num text-xs font-medium text-muted-foreground transition-colors hover:border-foreground/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    title="Simulasikan putaran kontak mesin di lapangan untuk menguji auto-detection"
                  >
                    <Power
                      size={12}
                      className={isEngineOn ? "text-amber" : "text-muted-foreground"}
                      aria-hidden="true"
                    />
                    <span>
                      {isEngineOn
                        ? "Simulasikan Matikan Kunci (OFF)"
                        : "Simulasikan Kontak Nyala (ON)"}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </Panel>

          {/* Pending Warm-Up Priority Queue List */}
          <Panel
            title="Daftar Prioritas Pemanasan Armada (Voltase Rendah)"
            code="QUEUE"
            guideTarget="m03-queue"
            right={
              <span className="num text-xs text-muted-foreground">
                {pendingQueue.length} Unit Perlu Dipanaskan
              </span>
            }
            className="min-h-[200px] flex-1 lg:min-h-0"
          >
            {pendingQueue.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center py-6 text-center num text-xs text-muted-foreground">
                <CheckCircle2 size={24} className="text-emerald mb-2" aria-hidden="true" />
                <span className="font-medium text-foreground">
                  Seluruh Unit dalam Kondisi Baterai Prima
                </span>
                <span className="text-xs text-muted-foreground mt-0.5">
                  Tidak ada unit dengan voltase di bawah 12.30V.
                </span>
              </div>
            ) : (
              <div className="space-y-2">
                {pendingQueue.map((u, i) => {
                  const crit = configs[u.unit_id]?.crit_v ?? 11.8;
                  const pred = computeBatteryPrediction(
                    history[u.unit_id] ?? [],
                    u.telemetry.v_bat,
                    crit,
                    u.telemetry.engine_on,
                    u.telemetry.rtc_temp_c,
                  );
                  const socPct = Math.max(0, Math.min(100, Math.round(pred.tempCompensatedSocPct)));
                  const socBarClass =
                    pred.tone === "crimson"
                      ? "bg-crimson"
                      : pred.tone === "amber"
                        ? "bg-amber"
                        : "bg-emerald";
                  const statusId = formatUnitStatusLabel(
                    u.status_label,
                    u.telemetry.v_bat,
                    crit,
                    u.telemetry.engine_on,
                  );
                  return (
                    <div
                      key={u.unit_id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-hairline bg-background/40 p-2.5 transition-colors hover:border-foreground/40"
                    >
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <span className="num text-xs font-medium text-muted-foreground w-6 shrink-0 pt-0.5">
                          #{i + 1}
                        </span>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-foreground text-xs">{u.bay}</span>
                            <span className="text-xs text-foreground/90 truncate">
                              {u.model} {u.trim}
                            </span>
                            <span className="num rounded-[4px] border border-hairline bg-secondary/60 px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                              {statusId}
                            </span>
                          </div>
                          <div className="num text-xs text-muted-foreground">
                            VIN: {u.vin} · Tegangan: {u.telemetry.v_bat.toFixed(2)}V ·{" "}
                            {formatPredictionStatusId(pred.statusText)}
                          </div>
                          <div className="flex items-center gap-2 max-w-[260px]">
                            <span className="num text-xs text-muted-foreground shrink-0">
                              SOC 25°C
                            </span>
                            <div
                              className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary"
                              role="progressbar"
                              aria-label={`SOC terkoreksi 25 derajat Celsius ${u.unit_id}`}
                              aria-valuenow={socPct}
                              aria-valuemin={0}
                              aria-valuemax={100}
                            >
                              <div
                                className={cn(
                                  "h-full transition-[width] duration-300",
                                  socBarClass,
                                )}
                                style={{ width: `${socPct}%` }}
                              />
                            </div>
                            <span className="num text-xs font-medium text-foreground shrink-0">
                              {socPct}%
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => selectUnit(u.unit_id)}
                          className="num inline-flex min-h-[44px] md:min-h-[36px] cursor-pointer items-center gap-1 rounded-[4px] border border-input bg-secondary/60 px-3 py-1 text-xs font-semibold text-foreground transition-colors hover:border-foreground/60 hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span>Pilih</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Panel>
        </div>

        <div className="flex min-h-0 flex-col gap-3 lg:overflow-hidden">
          {/* Dynamic Unit Telemetry Curve */}
          <Panel
            title={
              isEngineOn
                ? `Kurva Live Pemanasan: Bay ${selected.bay}`
                : `Tren Tegangan & Suhu Standby: Bay ${selected.bay}`
            }
            code="CURVE"
            className="shrink-0"
            right={
              isEngineOn ? (
                <div className="flex items-center gap-2 num text-xs">
                  <span className="text-emerald">RPM (Hijau)</span>
                  <span className="text-amber">Coolant (Amber)</span>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2 num text-xs">
                  <TimeRangeSelector
                    value={standbyRange}
                    onChange={setStandbyRange}
                    layoutId="hmi-warmup-range"
                    ariaLabel="Rentang waktu kurva standby"
                    variant="classic"
                    compact
                  />
                  <span className="text-emerald">Voltase V</span>
                  <span className="text-amber">RTC °C</span>
                </div>
              )
            }
          >
            <div className="h-[180px] sm:h-[190px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                  {!isEngineOn && standbyChartModel.useNumericAxis ? (
                    <XAxis
                      dataKey="ts"
                      type="number"
                      domain={standbyChartModel.domain}
                      ticks={standbyChartModel.ticks}
                      tickFormatter={standbyChartModel.formatTick}
                      minTickGap={42}
                      interval="preserveStartEnd"
                      padding={{ left: 6, right: 10 }}
                      tick={{
                        fill: "var(--muted-foreground)",
                        fontSize: 11,
                        fontFamily: "JetBrains Mono",
                      }}
                      axisLine={{ stroke: "var(--chart-grid)" }}
                      tickLine={false}
                    />
                  ) : (
                    <XAxis
                      dataKey="t"
                      interval="preserveStartEnd"
                      minTickGap={40}
                      padding={{ left: 6, right: 10 }}
                      tickFormatter={(val: string) =>
                        formatCompactCategoryTick(String(val), chartData.length)
                      }
                      tick={{
                        fill: "var(--muted-foreground)",
                        fontSize: 11,
                        fontFamily: "JetBrains Mono",
                      }}
                      axisLine={{ stroke: "var(--chart-grid)" }}
                      tickLine={false}
                    />
                  )}
                  {isEngineOn ? (
                    <YAxis
                      yAxisId="left"
                      domain={[0, 1800]}
                      tick={{
                        fill: "var(--emerald)",
                        fontSize: 10,
                        fontFamily: "JetBrains Mono",
                      }}
                      width={38}
                      axisLine={false}
                      tickLine={false}
                    />
                  ) : (
                    <YAxis
                      yAxisId="left"
                      domain={standbyYDomain}
                      tickFormatter={(val: number) => `${Number(val).toFixed(1)}`}
                      tick={{
                        fill: "var(--emerald)",
                        fontSize: 10,
                        fontFamily: "JetBrains Mono",
                      }}
                      width={44}
                      axisLine={false}
                      tickLine={false}
                    />
                  )}
                  <YAxis
                    yAxisId="t"
                    orientation="right"
                    domain={[0, 120]}
                    tick={{
                      fill: "var(--amber)",
                      fontSize: 10,
                      fontFamily: "JetBrains Mono",
                    }}
                    width={34}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    content={
                      <TelemetryChartTooltip
                        variant="classic"
                        {...(!isEngineOn ? { critV, altVerifyV: ALT_VERIFY_V } : {})}
                      />
                    }
                  />
                  {!isEngineOn && (
                    <>
                      <ReferenceLine
                        yAxisId="left"
                        y={critV}
                        stroke="var(--crimson)"
                        strokeDasharray="3 3"
                      />
                      <ReferenceLine
                        yAxisId="left"
                        y={ALT_VERIFY_V}
                        stroke="var(--emerald)"
                        strokeDasharray="3 3"
                      />
                    </>
                  )}
                  <Line
                    yAxisId="left"
                    type="monotone"
                    dataKey={isEngineOn ? "rpm" : "v"}
                    name={isEngineOn ? "Putaran (RPM)" : "Tegangan (V)"}
                    stroke="var(--emerald)"
                    strokeWidth={1.75}
                    dot={chartData.length <= 3 ? { r: 3, fill: "var(--emerald)" } : false}
                    isAnimationActive={false}
                  />
                  <Line
                    yAxisId="t"
                    type="monotone"
                    dataKey="temp"
                    name={isEngineOn ? "Coolant (°C)" : "Suhu RTC (°C)"}
                    stroke="var(--amber)"
                    strokeWidth={1.5}
                    dot={chartData.length <= 3 ? { r: 2.5, fill: "var(--amber)" } : false}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-2 num text-xs leading-relaxed text-muted-foreground">
              {isEngineOn ? (
                dataSource === "LIVE_API" ? (
                  "Sampel telemetri live selama sesi pemanasan berjalan. Target pengisian SOP 10 menit terverifikasi pada voltase >=" +
                  ALT_VERIFY_V.toFixed(2) +
                  "V."
                ) : (
                  "Profil pemanasan mesin standar: idle awal 1.350 RPM turun menuju 850 RPM saat coolant mencapai suhu kerja optimal."
                )
              ) : (
                <div className="space-y-1">
                  <p>
                    {standbyChartModel.windowCaption}. Ambang kritis ({critV.toFixed(2)}V) vs target
                    alternator ({ALT_VERIFY_V.toFixed(2)}V).
                  </p>
                  {standbyChartModel.sparseNotice && (
                    <p className="text-foreground/90">{standbyChartModel.sparseNotice}</p>
                  )}
                </div>
              )}
            </div>
          </Panel>

          {/* Automatic Warmup Log History */}
          <Panel
            title="Riwayat Sesi Pemanasan Mesin Otomatis"
            code="LOG"
            guideTarget="m03-history"
            right={
              <div className="flex flex-wrap items-center gap-2 num text-xs text-muted-foreground">
                <div className="flex items-center gap-1.5">
                  <History size={12} aria-hidden="true" />
                  <span>{filteredCompletedLogs.length} Catatan</span>
                </div>
                {hasHistoryFilters && (
                  <button
                    type="button"
                    onClick={resetHistoryFilters}
                    className="inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-[4px] border border-input bg-secondary/40 px-2 py-0.5 text-xs font-semibold text-foreground hover:border-foreground/60"
                  >
                    <RotateCcw size={12} aria-hidden="true" />
                    Reset
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleExportWarmupCsv}
                  disabled={filteredCompletedLogs.length === 0}
                  className="inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-[4px] border border-input bg-secondary/40 px-2 py-0.5 text-xs font-semibold text-foreground hover:border-foreground/60 disabled:opacity-40"
                >
                  <Download size={12} aria-hidden="true" />
                  Ekspor CSV
                </button>
              </div>
            }
            className="min-h-[200px] flex-1 lg:min-h-0"
          >
            <div className="mb-2.5 flex flex-wrap items-center gap-2 rounded-[4px] border border-hairline bg-card/50 p-2 num text-xs">
              <select
                aria-label="Filter unit riwayat pemanasan"
                value={historyUnitId}
                onChange={(e) => setHistoryUnitId(e.target.value)}
                className="min-h-[36px] rounded-[4px] border border-input bg-background px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="ALL">Semua Unit</option>
                {units.map((u) => (
                  <option key={u.unit_id} value={u.unit_id}>
                    {u.bay} · {u.model}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter status SOP pemanasan"
                value={historySop}
                onChange={(e) => setHistorySop(e.target.value as WarmupSopFilter)}
                className="min-h-[36px] rounded-[4px] border border-input bg-background px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="ALL">Semua Status SOP</option>
                <option value="PASS">Status: Lolos SOP</option>
                <option value="STARTED">Status: Dimulai</option>
                <option value="INCOMPLETE">Status: Belum Tuntas</option>
              </select>

              <select
                aria-label="Filter hari sesi pemanasan"
                value={historyTemporal.dayOfWeek}
                onChange={(e) =>
                  setHistoryTemporal((prev) => ({
                    ...prev,
                    dayOfWeek: e.target.value as TemporalFilterState["dayOfWeek"],
                  }))
                }
                className="min-h-[36px] rounded-[4px] border border-input bg-background px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {DAY_OF_WEEK_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <input
                type="date"
                aria-label="Tanggal mulai riwayat pemanasan"
                value={historyTemporal.fromDate}
                onChange={(e) => {
                  const val = e.target.value;
                  setHistoryTemporal((prev) => ({
                    ...prev,
                    fromDate: val,
                    timePreset: val || prev.toDate ? "CUSTOM" : "ALL",
                  }));
                }}
                className="min-h-[36px] rounded-[4px] border border-input bg-background px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <input
                type="date"
                aria-label="Tanggal akhir riwayat pemanasan"
                value={historyTemporal.toDate}
                onChange={(e) => {
                  const val = e.target.value;
                  setHistoryTemporal((prev) => ({
                    ...prev,
                    toDate: val,
                    timePreset: val || prev.fromDate ? "CUSTOM" : "ALL",
                  }));
                }}
                className="min-h-[36px] rounded-[4px] border border-input bg-background px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            {filteredCompletedLogs.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-6 text-center num text-xs text-muted-foreground">
                <Clock size={22} className="mb-2 text-muted-foreground" aria-hidden="true" />
                <span className="font-medium text-foreground">
                  {visibleCompletedLogs.length === 0
                    ? "Belum ada sesi pemanasan mesin tercatat pada shift ini"
                    : "Tidak ada sesi pemanasan yang cocok dengan filter"}
                </span>
                <span className="text-xs text-muted-foreground mt-0.5">
                  {visibleCompletedLogs.length === 0
                    ? "Sesi otomatis tercatat saat server mendeteksi mesin menyala (RPM > 0 atau voltase >= 13.50V) hingga selesai."
                    : "Ubah pilihan unit, status SOP, atau tanggal filter."}
                </span>
              </div>
            ) : (
              <div className="md:overflow-x-auto">
                <table className="block w-full border-collapse text-left num text-xs md:table">
                  <thead className="hidden md:table-header-group">
                    <tr className="border-b border-hairline bg-secondary/40 text-xs text-muted-foreground">
                      <th className="py-2 px-2.5 font-medium">Unit &amp; Bay</th>
                      <th className="py-2 px-2.5 font-medium">Waktu</th>
                      <th className="py-2 px-2.5 font-medium">Durasi</th>
                      <th className="py-2 px-2.5 font-medium">Puncak Volt</th>
                      <th className="py-2 px-2.5 text-right font-medium">Status SOP</th>
                    </tr>
                  </thead>
                  <tbody className="block space-y-2 md:table-row-group md:space-y-0 md:divide-y md:divide-hairline">
                    {filteredCompletedLogs.map((log) => (
                      <tr
                        key={log.id}
                        className="grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-[4px] border border-hairline bg-background/40 p-2.5 transition-colors hover:bg-secondary/20 md:table-row md:rounded-none md:border-0 md:bg-transparent md:p-0"
                        title={log.note}
                      >
                        <td className="md:py-2 md:px-2.5">
                          <span className="font-semibold text-foreground">{log.bay}</span>{" "}
                          <span className="text-xs text-muted-foreground">({log.model})</span>
                        </td>
                        <td className="text-right text-muted-foreground md:py-2 md:px-2.5 md:text-left">
                          {(() => {
                            const day = formatShortDayLabel(log.rawTimestamp ?? log.timestamp);
                            return day ? (
                              <>
                                <span>{day} · </span>
                                <span>{log.timestamp}</span>
                              </>
                            ) : (
                              log.timestamp
                            );
                          })()}
                        </td>
                        <td className="md:py-2 md:px-2.5">
                          <span className="text-muted-foreground md:hidden">Durasi: </span>
                          <span className="font-semibold text-foreground">
                            {log.durationSec !== null ? formatWarmupMmSs(log.durationSec) : "-"}
                          </span>
                        </td>
                        <td className="text-right md:py-2 md:px-2.5 md:text-left">
                          <span className="text-muted-foreground md:hidden">Puncak: </span>
                          <span className="text-emerald font-semibold">
                            {log.peakV !== null ? `${fmtV(log.peakV)}V` : "-"}
                          </span>
                        </td>
                        <td className="col-span-2 flex items-center justify-between border-t border-hairline/60 pt-1.5 md:table-cell md:border-0 md:py-2 md:px-2.5 md:text-right">
                          <span className="text-muted-foreground md:hidden">Status SOP</span>
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 rounded-[4px] border px-2 py-0.5 text-xs font-semibold",
                              log.sopStatus === "PASS"
                                ? "border-emerald/40 bg-emerald/10 text-emerald"
                                : log.sopStatus === "STARTED"
                                  ? "border-hairline bg-secondary text-foreground"
                                  : "border-amber/50 bg-amber/10 text-amber",
                            )}
                          >
                            {log.sopStatus === "PASS" && (
                              <ResolveCheck animateIn={false} className="h-3 w-3" />
                            )}
                            <span>
                              {log.sopStatus === "PASS"
                                ? "SOP Lolos"
                                : log.sopStatus === "STARTED"
                                  ? "Dimulai"
                                  : "Belum Tuntas"}
                            </span>
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="mt-3 pt-2.5 border-t border-hairline flex flex-wrap items-center justify-between gap-2">
              <span className="num text-xs text-muted-foreground">Verifikasi PDI Handover:</span>
              <button
                type="button"
                onClick={() => setActiveModule("02")}
                className="num inline-flex min-h-[44px] sm:min-h-[36px] cursor-pointer items-center text-xs font-semibold text-foreground underline hover:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Buka Lembar PDI di Modul 02
              </button>
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
