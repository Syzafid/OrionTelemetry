import { useEffect, useMemo, useState } from "react";
import * as m from "motion/react-m";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  MapPin,
  Radio,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  WifiOff,
} from "lucide-react";
import { toast } from "sonner";
import { LiveNumber } from "@/components/shared/LiveNumber";
import { useTelemetry } from "@/context/TelemetryContext";
import type { AuditSeverity } from "@/data/mockTelemetry";
import { useSmoothList } from "@/hooks/useSmoothList";
import {
  buildAuditLogsCsv,
  buildGateMovementCsv,
  DAY_OF_WEEK_OPTIONS,
  DEFAULT_TEMPORAL_FILTER,
  downloadCsvFile,
  filterAuditLogsAdvanced,
  filterMovementTrips,
  formatShortDayLabel,
  hasActiveTemporalFilter,
  SHIFT_WINDOW_OPTIONS,
  summarizeMovementTrips,
  TIME_PRESET_OPTIONS,
  toLocalIsoDate,
  type TemporalFilterState,
  type TripStatusFilter,
  type TripZoneFilter,
} from "@/lib/log-filters";
import { computeDirection, EASE_SMOOTH, SPRING_TAB } from "@/lib/motion-tokens";
import { paginateSlice } from "@/lib/pagination";
import {
  buildMovementTripRows,
  evaluateMassDisconnectGuard,
  formatTripDuration,
} from "@/lib/presence-analytics";
import { formatGcuiDuration } from "./gcui-formatters";
import {
  GcuiCard,
  GcuiEmptyState,
  GcuiKpiCard,
  GcuiNoticeBanner,
  GcuiPageHeader,
  GcuiStatusPill,
} from "./GcuiPrimitives";
import { useGcuiIsCompact } from "./use-gcui-media";
import { cn } from "@/lib/utils";

type PresenceTab = "trips" | "logs";
const PRESENCE_TAB_ORDER: ReadonlyArray<PresenceTab> = ["trips", "logs"];

export interface GcuiPresencePageProps {
  onInspectUnit?: (unitId: string) => void;
}

function formatWithShortDay(ts: string): string {
  const day = formatShortDayLabel(ts);
  return day ? `${day} · ${ts}` : ts;
}

export function GcuiPresencePage({ onInspectUnit }: GcuiPresencePageProps = {}) {
  const { units, movement, movementPairs, massDisconnectGuard, auditLogs, dataSource } =
    useTelemetry();

  const [activeTab, setActiveTab] = useState<PresenceTab>("trips");
  const [tabDir, setTabDir] = useState<1 | -1>(1);
  const handleSelectTab = (nextTab: PresenceTab) => {
    if (nextTab !== activeTab) {
      setTabDir(
        computeDirection(
          PRESENCE_TAB_ORDER.indexOf(activeTab),
          PRESENCE_TAB_ORDER.indexOf(nextTab),
        ),
      );
      setActiveTab(nextTab);
    }
  };

  // Trip / Gate movement filters
  const [tripUnitId, setTripUnitId] = useState<string>("ALL");
  const [tripStatus, setTripStatus] = useState<TripStatusFilter>("ALL");
  const [tripZone, setTripZone] = useState<TripZoneFilter>("ALL");
  const [tripQuery, setTripQuery] = useState("");
  const [tripTemporal, setTripTemporal] = useState<TemporalFilterState>(DEFAULT_TEMPORAL_FILTER);
  const [tripPage, setTripPage] = useState(0);
  const [tripPageSize, setTripPageSize] = useState(10);

  // Audit log filters
  const [logQuery, setLogQuery] = useState("");
  const [logSeverity, setLogSeverity] = useState<AuditSeverity | "ALL">("ALL");
  const [logUnitId, setLogUnitId] = useState<string>("ALL");
  const [logEventType, setLogEventType] = useState<string>("ALL");
  const [logTemporal, setLogTemporal] = useState<TemporalFilterState>(DEFAULT_TEMPORAL_FILTER);
  const [logPage, setLogPage] = useState(0);
  const [logPageSize, setLogPageSize] = useState(25);

  const isCompact = useGcuiIsCompact();
  const tripListRef = useSmoothList<HTMLUListElement>();
  const logListRef = useSmoothList<HTMLUListElement>();

  useEffect(() => {
    setTripPage(0);
  }, [tripUnitId, tripStatus, tripZone, tripQuery, tripTemporal]);

  useEffect(() => {
    setLogPage(0);
  }, [logQuery, logSeverity, logUnitId, logEventType, logTemporal]);

  const guardEval = useMemo(
    () => evaluateMassDisconnectGuard(units, dataSource === "LIVE_API", massDisconnectGuard),
    [units, dataSource, massDisconnectGuard],
  );

  const tripRows = useMemo(
    () => buildMovementTripRows(movement, movementPairs, dataSource === "LIVE_API"),
    [movement, movementPairs, dataSource],
  );

  const filteredTripRows = useMemo(
    () =>
      filterMovementTrips(tripRows, units, {
        unitId: tripUnitId,
        status: tripStatus,
        zone: tripZone,
        query: tripQuery,
        temporal: tripTemporal,
      }),
    [tripRows, units, tripUnitId, tripStatus, tripZone, tripQuery, tripTemporal],
  );

  const tripPagination = useMemo(
    () => paginateSlice(filteredTripRows, tripPage, tripPageSize),
    [filteredTripRows, tripPage, tripPageSize],
  );

  const tripSummary = useMemo(() => summarizeMovementTrips(filteredTripRows), [filteredTripRows]);

  const hasActiveTripFilters =
    tripUnitId !== "ALL" ||
    tripStatus !== "ALL" ||
    tripZone !== "ALL" ||
    tripQuery.trim() !== "" ||
    hasActiveTemporalFilter(tripTemporal);

  const resetTripFilters = () => {
    setTripUnitId("ALL");
    setTripStatus("ALL");
    setTripZone("ALL");
    setTripQuery("");
    setTripTemporal(DEFAULT_TEMPORAL_FILTER);
  };

  const eventTypes = useMemo(() => {
    const set = new Set<string>();
    for (const ev of auditLogs) {
      if (ev.event_type) set.add(ev.event_type);
    }
    return Array.from(set).sort();
  }, [auditLogs]);

  const filteredLogs = useMemo(
    () =>
      filterAuditLogsAdvanced(auditLogs, {
        query: logQuery,
        severity: logSeverity,
        unitId: logUnitId,
        eventType: logEventType,
        temporal: logTemporal,
      }),
    [auditLogs, logQuery, logSeverity, logUnitId, logEventType, logTemporal],
  );

  const logPagination = useMemo(
    () => paginateSlice(filteredLogs, logPage, logPageSize),
    [filteredLogs, logPage, logPageSize],
  );

  const hasActiveLogFilters =
    logQuery.trim() !== "" ||
    logSeverity !== "ALL" ||
    logUnitId !== "ALL" ||
    logEventType !== "ALL" ||
    hasActiveTemporalFilter(logTemporal);

  const resetLogFilters = () => {
    setLogQuery("");
    setLogSeverity("ALL");
    setLogUnitId("ALL");
    setLogEventType("ALL");
    setLogTemporal(DEFAULT_TEMPORAL_FILTER);
  };

  const handleExportTripsCsv = () => {
    const csv = buildGateMovementCsv(filteredTripRows, units);
    const filename = `orion-gerbang-${toLocalIsoDate(new Date())}.csv`;
    downloadCsvFile(csv, filename);
    toast.success(`Ekspor CSV gerbang (${filteredTripRows.length} baris) dimulai.`);
  };

  const handleExportLogsCsv = () => {
    const csv = buildAuditLogsCsv(filteredLogs);
    const filename = `orion-audit-log-${toLocalIsoDate(new Date())}.csv`;
    downloadCsvFile(csv, filename);
    toast.success(`Ekspor CSV log audit (${filteredLogs.length} baris) dimulai.`);
  };

  const avgDurationText =
    tripSummary.avgDurationSec !== null
      ? formatGcuiDuration(formatTripDuration(tripSummary.avgDurationSec))
      : "--";

  return (
    <div className="flex flex-col">
      <GcuiPageHeader
        groupLabel="Operasional"
        title="Kehadiran Gerbang & Log Audit"
        subtitle="Pantauan keluar-masuk area Wi-Fi gudang, proteksi outage AP massal, dan jejak log sistem"
      />

      <div className="space-y-6 p-4 sm:p-6">
        <GcuiNoticeBanner
          tone={guardEval.active ? "warning" : "info"}
          title={
            guardEval.active
              ? "Proteksi Gangguan AP Massal Aktif"
              : "Pemantauan Zona Jaringan Normal"
          }
          message={guardEval.reasonText}
          action={
            <GcuiStatusPill
              label={guardEval.active ? "Guard Aktif" : "Siaga Normal"}
              tone={guardEval.active ? "warning" : "neutral"}
              icon={guardEval.active ? "warn" : "none"}
            />
          }
        />

        <div className="gcui-stagger-grid grid grid-cols-1 gap-4 sm:grid-cols-3">
          <GcuiKpiCard
            label="Di Dalam Gudang (YARD)"
            value={<LiveNumber value={guardEval.inYardCount} />}
            unit={`/ ${guardEval.totalUnits} unit`}
            deltaText="Terdeteksi di SSID utama gudang stok"
            tone="success"
            icon={<MapPin className="h-4 w-4" aria-hidden="true" />}
          />
          <GcuiKpiCard
            label="Hotspot Teknisi (TECH)"
            value={<LiveNumber value={guardEval.techHotspotCount} />}
            unit="unit"
            deltaText="Unit sedang road-test bersama teknisi"
            tone="info"
            icon={<Radio className="h-4 w-4" aria-hidden="true" />}
          />
          <GcuiKpiCard
            label="Di Luar / Buffer Offline"
            value={<LiveNumber value={guardEval.awayCount} />}
            unit="unit"
            deltaText={`${guardEval.burstCount} unit memiliki antrean burst LittleFS`}
            tone={guardEval.awayCount > 0 ? "warning" : "neutral"}
            icon={<WifiOff className="h-4 w-4" aria-hidden="true" />}
          />
        </div>

        {/* GCP Tabs */}
        <div
          role="tablist"
          aria-label="Bagian kehadiran dan log audit"
          className="gcui-tablist flex overflow-x-auto border-b border-[var(--gc-border)]"
        >
          {(
            [
              { id: "trips", label: `Riwayat Gerbang (${filteredTripRows.length})` },
              { id: "logs", label: `Log Audit Sistem (${filteredLogs.length})` },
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
                  "gcui-focus gcui-tab-item relative shrink-0 px-4 py-3 text-xs font-medium transition-colors whitespace-nowrap after:hidden",
                  isActive
                    ? "text-[var(--gc-primary)]"
                    : "text-[var(--gc-ink-muted)] hover:text-[var(--gc-ink)]",
                )}
              >
                {tab.label}
                {isActive && (
                  <m.span
                    layoutId="gcui-presence-tab-indicator"
                    transition={SPRING_TAB}
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-[var(--gc-primary)]"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>

        <div className="overflow-x-clip">
          {activeTab === "trips" && (
            <m.div
              key="trips"
              initial={{ x: tabDir * 14 }}
              animate={{ x: 0 }}
              transition={{ duration: 0.22, ease: EASE_SMOOTH }}
            >
              <GcuiCard
                title="Riwayat Keluar-Masuk Area Gudang"
                subtitle="Setiap perpindahan zona terdeteksi otomatis oleh firmware ESP32 dengan filter debounce tahan fluktuasi Wi-Fi"
                noPadding
                actions={
                  <div className="flex flex-wrap items-center gap-2">
                    {hasActiveTripFilters && (
                      <button
                        type="button"
                        onClick={resetTripFilters}
                        className="gcui-focus gcui-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-3 text-xs font-medium lg:min-h-[36px]"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        Reset Filter
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleExportTripsCsv}
                      disabled={filteredTripRows.length === 0}
                      className="gcui-focus gcui-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-3 text-xs font-medium disabled:opacity-50 lg:min-h-[36px]"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      Ekspor CSV
                    </button>
                  </div>
                }
              >
                {/* Advanced Operational Filter Toolbar */}
                <div className="space-y-3 border-b border-[var(--gc-border)] bg-[var(--gc-surface-alt)] px-4 py-3">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
                    <div className="relative">
                      <Search
                        className="pointer-events-none absolute left-2.5 top-3 h-3.5 w-3.5 text-[var(--gc-ink-muted)] lg:top-2.5"
                        aria-hidden="true"
                      />
                      <input
                        type="text"
                        value={tripQuery}
                        onChange={(e) => setTripQuery(e.target.value)}
                        placeholder="Cari ID, unit, zona..."
                        aria-label="Cari riwayat gerbang"
                        className="gcui-focus gcui-control h-11 w-full rounded-[6px] bg-[var(--gc-surface)] pl-8 pr-2.5 text-xs text-[var(--gc-ink)] lg:h-9"
                      />
                    </div>

                    <select
                      aria-label="Pilih unit untuk filter perjalanan"
                      value={tripUnitId}
                      onChange={(e) => setTripUnitId(e.target.value)}
                      className="gcui-focus gcui-control h-11 w-full rounded-[6px] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)] lg:h-9"
                    >
                      <option value="ALL">Semua Unit ({units.length})</option>
                      {units.map((u) => (
                        <option key={u.unit_id} value={u.unit_id}>
                          {u.unit_id} (Bay {u.bay})
                        </option>
                      ))}
                    </select>

                    <select
                      aria-label="Rentang waktu perjalanan"
                      value={tripTemporal.timePreset}
                      onChange={(e) => {
                        const preset = e.target.value as TemporalFilterState["timePreset"];
                        setTripTemporal((prev) => ({
                          ...prev,
                          timePreset: preset,
                          ...(preset !== "CUSTOM" ? { fromDate: "", toDate: "" } : {}),
                        }));
                      }}
                      className="gcui-focus gcui-control h-11 w-full rounded-[6px] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)] lg:h-9"
                    >
                      {TIME_PRESET_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>

                    <select
                      aria-label="Hari dalam seminggu perjalanan"
                      value={tripTemporal.dayOfWeek}
                      onChange={(e) =>
                        setTripTemporal((prev) => ({
                          ...prev,
                          dayOfWeek: e.target.value as TemporalFilterState["dayOfWeek"],
                        }))
                      }
                      className="gcui-focus gcui-control h-11 w-full rounded-[6px] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)] lg:h-9"
                    >
                      {DAY_OF_WEEK_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>

                    <select
                      aria-label="Rentang jam kerja perjalanan"
                      value={tripTemporal.shift}
                      onChange={(e) =>
                        setTripTemporal((prev) => ({
                          ...prev,
                          shift: e.target.value as TemporalFilterState["shift"],
                        }))
                      }
                      className="gcui-focus gcui-control h-11 w-full rounded-[6px] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)] lg:h-9"
                    >
                      {SHIFT_WINDOW_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>

                    <div className="grid grid-cols-2 gap-2">
                      <select
                        aria-label="Status perjalanan unit"
                        value={tripStatus}
                        onChange={(e) => setTripStatus(e.target.value as TripStatusFilter)}
                        className="gcui-focus gcui-control h-11 w-full rounded-[6px] bg-[var(--gc-surface)] px-2 text-xs text-[var(--gc-ink)] lg:h-9"
                      >
                        <option value="ALL">Semua Status</option>
                        <option value="AWAY">Masih Di Luar</option>
                        <option value="RETURNED">Sudah Kembali</option>
                      </select>

                      <select
                        aria-label="Zona tujuan perjalanan"
                        value={tripZone}
                        onChange={(e) => setTripZone(e.target.value as TripZoneFilter)}
                        className="gcui-focus gcui-control h-11 w-full rounded-[6px] bg-[var(--gc-surface)] px-2 text-xs text-[var(--gc-ink)] lg:h-9"
                      >
                        <option value="ALL">Semua Zona</option>
                        <option value="TECH_HOTSPOT">TECH Hotspot</option>
                        <option value="OFFLINE">Luar / Offline</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 text-[var(--gc-ink-secondary)]">
                        <span>Dari</span>
                        <input
                          type="date"
                          aria-label="Tanggal mulai perjalanan"
                          value={tripTemporal.fromDate}
                          onChange={(e) => {
                            const val = e.target.value;
                            setTripTemporal((prev) => ({
                              ...prev,
                              fromDate: val,
                              timePreset: val || prev.toDate ? "CUSTOM" : "ALL",
                            }));
                          }}
                          className="gcui-focus gcui-control h-11 rounded-[6px] bg-[var(--gc-surface)] px-2 text-xs text-[var(--gc-ink)] lg:h-9"
                        />
                      </label>
                      <label className="inline-flex items-center gap-1.5 text-[var(--gc-ink-secondary)]">
                        <span>Sampai</span>
                        <input
                          type="date"
                          aria-label="Tanggal akhir perjalanan"
                          value={tripTemporal.toDate}
                          onChange={(e) => {
                            const val = e.target.value;
                            setTripTemporal((prev) => ({
                              ...prev,
                              toDate: val,
                              timePreset: val || prev.fromDate ? "CUSTOM" : "ALL",
                            }));
                          }}
                          className="gcui-focus gcui-control h-11 rounded-[6px] bg-[var(--gc-surface)] px-2 text-xs text-[var(--gc-ink)] lg:h-9"
                        />
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 gcui-mono text-xs text-[var(--gc-ink-secondary)]">
                      <span>
                        <strong className="text-[var(--gc-ink)]">{tripSummary.totalTrips}</strong>{" "}
                        perjalanan
                      </span>
                      <span>
                        <strong className="text-[var(--gc-ink)]">
                          {tripSummary.uniqueUnitsCount}
                        </strong>{" "}
                        unit
                      </span>
                      <span>
                        <strong className="text-[var(--gc-ink)]">
                          {tripSummary.activeAwayCount}
                        </strong>{" "}
                        masih di luar
                      </span>
                      <span>
                        Rata-rata durasi:{" "}
                        <strong className="text-[var(--gc-ink)]">{avgDurationText}</strong>
                      </span>
                    </div>
                  </div>

                  {/* Quick operational presets */}
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-[var(--gc-ink-muted)]">Preset Cepat:</span>
                    <button
                      type="button"
                      onClick={() =>
                        setTripTemporal((prev) =>
                          prev.timePreset === "TODAY" && prev.shift === "MORNING"
                            ? DEFAULT_TEMPORAL_FILTER
                            : {
                                ...DEFAULT_TEMPORAL_FILTER,
                                timePreset: "TODAY",
                                shift: "MORNING",
                              },
                        )
                      }
                      className={cn(
                        "gcui-focus min-h-[44px] rounded-[6px] border px-2.5 text-xs font-medium sm:min-h-[34px]",
                        tripTemporal.timePreset === "TODAY" && tripTemporal.shift === "MORNING"
                          ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
                          : "border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]",
                      )}
                    >
                      Shift Pagi Hari Ini
                    </button>
                    <button
                      type="button"
                      onClick={() => setTripStatus((prev) => (prev === "AWAY" ? "ALL" : "AWAY"))}
                      className={cn(
                        "gcui-focus min-h-[44px] rounded-[6px] border px-2.5 text-xs font-medium sm:min-h-[34px]",
                        tripStatus === "AWAY"
                          ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
                          : "border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]",
                      )}
                    >
                      Masih Di Luar
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setTripTemporal((prev) =>
                          prev.timePreset === "7D"
                            ? DEFAULT_TEMPORAL_FILTER
                            : { ...DEFAULT_TEMPORAL_FILTER, timePreset: "7D" },
                        )
                      }
                      className={cn(
                        "gcui-focus min-h-[44px] rounded-[6px] border px-2.5 text-xs font-medium sm:min-h-[34px]",
                        tripTemporal.timePreset === "7D"
                          ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
                          : "border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]",
                      )}
                    >
                      7 Hari Terakhir
                    </button>
                  </div>
                </div>

                {filteredTripRows.length === 0 ? (
                  <div className="p-6">
                    <GcuiEmptyState
                      icon={<ShieldCheck className="h-7 w-7 text-[var(--gc-ink-muted)]" />}
                      title={
                        tripRows.length === 0
                          ? "Belum ada pergerakan keluar gudang"
                          : "Tidak ada riwayat yang cocok dengan filter"
                      }
                      description={
                        tripRows.length === 0
                          ? "Semua unit kendaraan masih terdeteksi berada di area parkiran gudang"
                          : "Ubah pilihan unit, hari, atau rentang tanggal lalu coba lagi"
                      }
                    />
                  </div>
                ) : (
                  <>
                    {isCompact ? (
                      <ul
                        ref={tripListRef}
                        aria-label="Daftar riwayat keluar-masuk gerbang"
                        className="divide-y divide-[var(--gc-border)]"
                      >
                        {tripPagination.items.map((row) => (
                          <li key={row.id} className="space-y-2.5 p-4 text-xs">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                {onInspectUnit ? (
                                  <button
                                    type="button"
                                    onClick={() => onInspectUnit(row.unit_id)}
                                    className="gcui-focus gcui-mono inline-flex min-h-[44px] items-center -my-2 rounded-[6px] text-sm font-medium text-[var(--gc-primary)] hover:underline sm:min-h-0 sm:my-0"
                                  >
                                    {row.unit_id}
                                  </button>
                                ) : (
                                  <p className="gcui-mono text-sm font-medium text-[var(--gc-ink)]">
                                    {row.unit_id}
                                  </p>
                                )}
                                <p className="gcui-mono text-[var(--gc-ink-secondary)]">
                                  {row.zoneRoute} · {row.debounceText}
                                </p>
                              </div>
                              {row.isStillAway ? (
                                <GcuiStatusPill label="Masih di luar" tone="warning" />
                              ) : (
                                <span className="gcui-mono font-medium text-[var(--gc-ink)]">
                                  {formatGcuiDuration(row.durationLabel)}
                                </span>
                              )}
                            </div>
                            <div className="grid grid-cols-2 gap-2 rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] p-2.5">
                              <div>
                                <span className="text-[var(--gc-ink-muted)]">Keluar</span>
                                <p className="gcui-mono font-medium text-[var(--gc-ink)]">
                                  {formatWithShortDay(row.exitTime)}
                                </p>
                              </div>
                              <div>
                                <span className="text-[var(--gc-ink-muted)]">Kembali</span>
                                <p className="gcui-mono font-medium text-[var(--gc-ink)]">
                                  {row.returnTime ? formatWithShortDay(row.returnTime) : "--"}
                                </p>
                              </div>
                            </div>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <div
                        tabIndex={0}
                        role="region"
                        aria-label="Tabel riwayat gerbang"
                        className="gcui-table-region overflow-x-auto"
                      >
                        <table className="w-full border-collapse text-left text-xs">
                          <thead className="border-b border-[var(--gc-border)] bg-[var(--gc-surface-alt)] text-xs font-medium text-[var(--gc-ink-secondary)]">
                            <tr>
                              <th className="px-4 py-2.5">Unit ID</th>
                              <th className="px-4 py-2.5">Transisi Zona</th>
                              <th className="px-4 py-2.5">Waktu Keluar</th>
                              <th className="px-4 py-2.5">Waktu Kembali</th>
                              <th className="px-4 py-2.5 text-right">Durasi</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--gc-border)]">
                            {tripPagination.items.map((row) => (
                              <tr
                                key={row.id}
                                className="orion-interactive-row hover:bg-[var(--gc-hover)]"
                              >
                                <td className="px-4 py-2.5 gcui-mono font-medium text-[var(--gc-ink)] whitespace-nowrap">
                                  {onInspectUnit ? (
                                    <button
                                      type="button"
                                      onClick={() => onInspectUnit(row.unit_id)}
                                      className="gcui-focus rounded-[6px] font-medium text-[var(--gc-primary)] hover:underline"
                                    >
                                      {row.unit_id}
                                    </button>
                                  ) : (
                                    row.unit_id
                                  )}
                                </td>
                                <td className="px-4 py-2.5 whitespace-nowrap">
                                  <span className="gcui-mono text-[var(--gc-ink-secondary)]">
                                    {row.zoneRoute}
                                  </span>
                                  <span className="ml-2 text-xs text-[var(--gc-ink-muted)]">
                                    ({row.debounceText})
                                  </span>
                                </td>
                                <td className="px-4 py-2.5 gcui-mono whitespace-nowrap">
                                  {formatWithShortDay(row.exitTime)}
                                </td>
                                <td className="px-4 py-2.5 whitespace-nowrap">
                                  {row.isStillAway ? (
                                    <GcuiStatusPill label="Masih di luar" tone="warning" />
                                  ) : (
                                    <span className="gcui-mono text-[var(--gc-ink)]">
                                      {row.returnTime ? formatWithShortDay(row.returnTime) : "--"}
                                    </span>
                                  )}
                                </td>
                                <td className="px-4 py-2.5 text-right gcui-mono whitespace-nowrap">
                                  {formatGcuiDuration(row.durationLabel)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--gc-border)] bg-[var(--gc-surface-alt)] px-4 py-2.5 text-xs">
                      <span className="gcui-mono text-[var(--gc-ink-muted)]">
                        Menampilkan {tripPagination.startItem}-{tripPagination.endItem} dari{" "}
                        {tripPagination.totalItems} perjalanan
                      </span>
                      <div className="flex items-center gap-2">
                        <select
                          aria-label="Baris per halaman riwayat gerbang"
                          value={tripPageSize}
                          onChange={(e) => {
                            setTripPageSize(Number(e.target.value));
                            setTripPage(0);
                          }}
                          className="gcui-focus gcui-control h-9 rounded-[6px] bg-[var(--gc-surface)] px-2 text-xs text-[var(--gc-ink)]"
                        >
                          {[10, 25, 50].map((sz) => (
                            <option key={sz} value={sz}>
                              {sz} / hal
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={tripPagination.safePage === 0}
                          onClick={() => setTripPage((p) => Math.max(0, p - 1))}
                          aria-label="Halaman sebelumnya riwayat gerbang"
                          className="gcui-focus gcui-btn-secondary inline-flex h-9 w-9 items-center justify-center rounded-[6px] disabled:opacity-40"
                        >
                          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <span className="gcui-mono text-[var(--gc-ink-secondary)]">
                          {tripPagination.safePage + 1} / {Math.max(1, tripPagination.totalPages)}
                        </span>
                        <button
                          type="button"
                          disabled={tripPagination.safePage + 1 >= tripPagination.totalPages}
                          onClick={() => setTripPage((p) => p + 1)}
                          aria-label="Halaman berikutnya riwayat gerbang"
                          className="gcui-focus gcui-btn-secondary inline-flex h-9 w-9 items-center justify-center rounded-[6px] disabled:opacity-40"
                        >
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </GcuiCard>
            </m.div>
          )}

          {activeTab === "logs" && (
            <m.div
              key="logs"
              initial={{ x: tabDir * 14 }}
              animate={{ x: 0 }}
              transition={{ duration: 0.22, ease: EASE_SMOOTH }}
            >
              <GcuiCard
                title="Cloud Audit & Event Logging"
                subtitle="Catatan burst sync, kalibrasi ADC, perubahan konfigurasi, dan peringatan kritis"
                noPadding
                actions={
                  <div className="flex flex-wrap items-center gap-2">
                    {hasActiveLogFilters && (
                      <button
                        type="button"
                        onClick={resetLogFilters}
                        className="gcui-focus gcui-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-3 text-xs font-medium lg:min-h-[36px]"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        Reset Filter
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleExportLogsCsv}
                      disabled={filteredLogs.length === 0}
                      className="gcui-focus gcui-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-3 text-xs font-medium disabled:opacity-50 lg:min-h-[36px]"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      Ekspor CSV
                    </button>
                  </div>
                }
              >
                <div className="space-y-3 border-b border-[var(--gc-border)] bg-[var(--gc-surface-alt)] px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative">
                        <Search
                          className="pointer-events-none absolute left-2.5 top-3 h-3.5 w-3.5 text-[var(--gc-ink-muted)] lg:top-2.5"
                          aria-hidden="true"
                        />
                        <input
                          type="text"
                          value={logQuery}
                          onChange={(e) => setLogQuery(e.target.value)}
                          placeholder="Cari log"
                          aria-label="Cari catatan log sistem"
                          className="gcui-focus gcui-control h-11 w-44 rounded-[6px] bg-[var(--gc-surface)] pl-8 pr-2.5 text-xs text-[var(--gc-ink)] lg:h-9"
                        />
                      </div>

                      <select
                        aria-label="Pilih unit untuk filter log"
                        value={logUnitId}
                        onChange={(e) => setLogUnitId(e.target.value)}
                        className="gcui-focus gcui-control h-11 rounded-[6px] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)] lg:h-9"
                      >
                        <option value="ALL">Semua Unit</option>
                        {units.map((u) => (
                          <option key={u.unit_id} value={u.unit_id}>
                            {u.unit_id} (Bay {u.bay})
                          </option>
                        ))}
                      </select>

                      <select
                        aria-label="Tipe event log sistem"
                        value={logEventType}
                        onChange={(e) => setLogEventType(e.target.value)}
                        className="gcui-focus gcui-control h-11 rounded-[6px] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)] lg:h-9"
                      >
                        <option value="ALL">Semua Tipe Event</option>
                        {eventTypes.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div
                      className="flex flex-wrap items-center gap-1"
                      role="group"
                      aria-label="Filter level log"
                    >
                      {(["ALL", "INFO", "WARN", "CRITICAL"] as const).map((sev) => (
                        <button
                          key={sev}
                          type="button"
                          onClick={() => setLogSeverity(sev)}
                          className={cn(
                            "gcui-focus min-h-[44px] rounded-[6px] border px-2.5 text-xs font-medium lg:min-h-[36px]",
                            logSeverity === sev
                              ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
                              : "border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]",
                          )}
                        >
                          {sev}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label="Rentang waktu log audit"
                        value={logTemporal.timePreset}
                        onChange={(e) => {
                          const preset = e.target.value as TemporalFilterState["timePreset"];
                          setLogTemporal((prev) => ({
                            ...prev,
                            timePreset: preset,
                            ...(preset !== "CUSTOM" ? { fromDate: "", toDate: "" } : {}),
                          }));
                        }}
                        className="gcui-focus gcui-control h-11 rounded-[6px] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)] lg:h-9"
                      >
                        {TIME_PRESET_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>

                      <select
                        aria-label="Hari dalam seminggu log audit"
                        value={logTemporal.dayOfWeek}
                        onChange={(e) =>
                          setLogTemporal((prev) => ({
                            ...prev,
                            dayOfWeek: e.target.value as TemporalFilterState["dayOfWeek"],
                          }))
                        }
                        className="gcui-focus gcui-control h-11 rounded-[6px] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)] lg:h-9"
                      >
                        {DAY_OF_WEEK_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>

                      <input
                        type="date"
                        aria-label="Tanggal mulai log audit"
                        value={logTemporal.fromDate}
                        onChange={(e) => {
                          const val = e.target.value;
                          setLogTemporal((prev) => ({
                            ...prev,
                            fromDate: val,
                            timePreset: val || prev.toDate ? "CUSTOM" : "ALL",
                          }));
                        }}
                        className="gcui-focus gcui-control h-11 rounded-[6px] bg-[var(--gc-surface)] px-2 text-xs text-[var(--gc-ink)] lg:h-9"
                      />
                      <input
                        type="date"
                        aria-label="Tanggal akhir log audit"
                        value={logTemporal.toDate}
                        onChange={(e) => {
                          const val = e.target.value;
                          setLogTemporal((prev) => ({
                            ...prev,
                            toDate: val,
                            timePreset: val || prev.fromDate ? "CUSTOM" : "ALL",
                          }));
                        }}
                        className="gcui-focus gcui-control h-11 rounded-[6px] bg-[var(--gc-surface)] px-2 text-xs text-[var(--gc-ink)] lg:h-9"
                      />
                    </div>

                    <span className="gcui-mono text-xs text-[var(--gc-ink-secondary)]">
                      <strong className="text-[var(--gc-ink)]">{filteredLogs.length}</strong>{" "}
                      catatan
                    </span>
                  </div>
                </div>
                {filteredLogs.length === 0 ? (
                  <div className="p-6">
                    <GcuiEmptyState
                      icon={<ShieldAlert className="h-7 w-7 text-[var(--gc-ink-muted)]" />}
                      title="Tidak ada catatan log yang sesuai"
                      description="Coba ubah kata kunci pencarian atau pilih tingkat keparahan ALL"
                    />
                  </div>
                ) : (
                  <>
                    {isCompact ? (
                      <ul
                        ref={logListRef}
                        aria-label="Daftar log audit sistem"
                        className="divide-y divide-[var(--gc-border)]"
                      >
                        {logPagination.items.map((log) => (
                          <li key={log.id} className="space-y-1.5 p-4 text-xs">
                            <div className="flex items-center justify-between gap-2">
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
                              <span className="gcui-mono text-[var(--gc-ink-muted)]">
                                {formatWithShortDay(log.created_at)}
                              </span>
                            </div>
                            <p className="flex flex-wrap items-center gap-2 gcui-mono font-medium text-[var(--gc-ink)]">
                              {onInspectUnit ? (
                                <button
                                  type="button"
                                  onClick={() => onInspectUnit(log.unit_id)}
                                  className="gcui-focus rounded-[6px] font-medium text-[var(--gc-primary)] hover:underline"
                                >
                                  {log.unit_id}
                                </button>
                              ) : (
                                <span>{log.unit_id}</span>
                              )}
                              <span>· {log.event_type}</span>
                              {log.event_type === "VIN_CHANGED" && (
                                <GcuiStatusPill label="Pindah Unit" tone="warning" icon="warn" />
                              )}
                            </p>
                            <p className="text-[var(--gc-ink-secondary)]">{log.message}</p>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <div
                        tabIndex={0}
                        role="region"
                        aria-label="Tabel log audit sistem"
                        className="gcui-table-region overflow-x-auto"
                      >
                        <table className="w-full border-collapse text-left text-xs">
                          <thead className="border-b border-[var(--gc-border)] bg-[var(--gc-surface-alt)] text-xs font-medium text-[var(--gc-ink-secondary)]">
                            <tr>
                              <th className="px-4 py-2.5">Waktu</th>
                              <th className="px-4 py-2.5">Level</th>
                              <th className="px-4 py-2.5">Unit & Tipe</th>
                              <th className="px-4 py-2.5">Pesan Kejadian</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--gc-border)]">
                            {logPagination.items.map((log) => (
                              <tr
                                key={log.id}
                                className="orion-interactive-row hover:bg-[var(--gc-hover)]"
                              >
                                <td className="px-4 py-2.5 gcui-mono text-xs text-[var(--gc-ink-muted)] whitespace-nowrap">
                                  {formatWithShortDay(log.created_at)}
                                </td>
                                <td className="px-4 py-2.5 whitespace-nowrap">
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
                                </td>
                                <td className="px-4 py-2.5 whitespace-nowrap">
                                  <div className="flex items-center gap-2">
                                    {onInspectUnit ? (
                                      <button
                                        type="button"
                                        onClick={() => onInspectUnit(log.unit_id)}
                                        className="gcui-focus gcui-mono rounded-[6px] font-medium text-[var(--gc-primary)] hover:underline"
                                      >
                                        {log.unit_id}
                                      </button>
                                    ) : (
                                      <span className="gcui-mono font-medium text-[var(--gc-ink)]">
                                        {log.unit_id}
                                      </span>
                                    )}
                                    <span className="text-xs text-[var(--gc-ink-muted)]">
                                      {log.event_type}
                                    </span>
                                    {log.event_type === "VIN_CHANGED" && (
                                      <GcuiStatusPill
                                        label="Pindah Unit"
                                        tone="warning"
                                        icon="warn"
                                      />
                                    )}
                                  </div>
                                </td>
                                <td className="px-4 py-2.5 text-[var(--gc-ink-secondary)]">
                                  {log.message}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--gc-border)] bg-[var(--gc-surface-alt)] px-4 py-2.5 text-xs">
                      <span className="gcui-mono text-[var(--gc-ink-muted)]">
                        Menampilkan {logPagination.startItem}-{logPagination.endItem} dari{" "}
                        {logPagination.totalItems} catatan audit
                      </span>
                      <div className="flex items-center gap-2">
                        <select
                          aria-label="Baris per halaman log audit"
                          value={logPageSize}
                          onChange={(e) => {
                            setLogPageSize(Number(e.target.value));
                            setLogPage(0);
                          }}
                          className="gcui-focus gcui-control h-9 rounded-[6px] bg-[var(--gc-surface)] px-2 text-xs text-[var(--gc-ink)]"
                        >
                          {[10, 25, 50].map((sz) => (
                            <option key={sz} value={sz}>
                              {sz} / hal
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={logPagination.safePage === 0}
                          onClick={() => setLogPage((p) => Math.max(0, p - 1))}
                          aria-label="Halaman sebelumnya log audit"
                          className="gcui-focus gcui-btn-secondary inline-flex h-9 w-9 items-center justify-center rounded-[6px] disabled:opacity-40"
                        >
                          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <span className="gcui-mono text-[var(--gc-ink-secondary)]">
                          {logPagination.safePage + 1} / {Math.max(1, logPagination.totalPages)}
                        </span>
                        <button
                          type="button"
                          disabled={logPagination.safePage + 1 >= logPagination.totalPages}
                          onClick={() => setLogPage((p) => p + 1)}
                          aria-label="Halaman berikutnya log audit"
                          className="gcui-focus gcui-btn-secondary inline-flex h-9 w-9 items-center justify-center rounded-[6px] disabled:opacity-40"
                        >
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </GcuiCard>
            </m.div>
          )}
        </div>
      </div>
    </div>
  );
}
