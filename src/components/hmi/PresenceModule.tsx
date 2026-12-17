import { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Download,
  HardDriveUpload,
  History,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  WifiOff,
  X,
} from "lucide-react";
import * as m from "motion/react-m";
import { toast } from "sonner";
import { useTelemetry } from "@/context/TelemetryContext";
import { getUnitConnectionState } from "@/data/mockTelemetry";
import { matchesFleetSearch } from "@/lib/fleet-filter";
import {
  buildGateMovementCsv,
  DAY_OF_WEEK_OPTIONS,
  DEFAULT_TEMPORAL_FILTER,
  downloadCsvFile,
  filterMovementTrips,
  formatShortDayLabel,
  hasActiveTemporalFilter,
  matchesTemporalFilter,
  SHIFT_WINDOW_OPTIONS,
  summarizeMovementTrips,
  TIME_PRESET_OPTIONS,
  toLocalIsoDate,
  type TemporalFilterState,
  type TripStatusFilter,
  type TripZoneFilter,
} from "@/lib/log-filters";
import { DURATION, EASE_SMOOTH } from "@/lib/motion-tokens";
import {
  buildMovementTripRows,
  evaluateMassDisconnectGuard,
  formatTripDuration,
  resolveRawDebounceLabel,
  resolveRawEventStatus,
} from "@/lib/presence-analytics";
import { formatDurationCompact } from "@/lib/vehicle-topology";
import { formatRssiSafe } from "@/lib/telemetry-formatters";
import { paginateSlice } from "@/lib/pagination";
import { PaginationBar } from "./PaginationBar";
import { UnitQuickSelector } from "./UnitQuickSelector";
import { Led, Panel, fmtV } from "./primitives";
import { cn } from "@/lib/utils";

type PresenceFilter = "ALL" | "IN_YARD" | "OUT_OF_YARD" | "BURST_SYNCED";
type LogViewMode = "PAIRED" | "RAW";
type UnitScopeMode = "ALL" | "SELECTED";

const FILTER_ACTIVE_TONES = {
  dim: "border-foreground/60 bg-foreground/10 font-semibold text-foreground",
  emerald: "border-emerald/60 bg-emerald/15 font-semibold text-emerald",
  amber: "border-amber/60 bg-amber/15 font-semibold text-amber",
} as const;

export function PresenceModule() {
  const {
    units,
    selected,
    selectUnit,
    movement,
    movementPairs,
    massDisconnectGuard,
    auditLogs,
    flushBuffer,
    simulateBurstSync,
    simulate,
    dataSource,
    apiStatus,
    isOfflineSnapshot,
    lastSyncTime,
    pollNow,
    setActiveModule,
  } = useTelemetry();

  const [searchQuery, setSearchQuery] = useState("");
  const [presenceFilter, setPresenceFilter] = useState<PresenceFilter>("ALL");
  const [logViewMode, setLogViewMode] = useState<LogViewMode>("PAIRED");
  const [unitScope, setUnitScope] = useState<UnitScopeMode>("ALL");
  const [logPage, setLogPage] = useState(0);
  const [logPageSize, setLogPageSize] = useState(5);
  const [logUnitId, setLogUnitId] = useState<string>("ALL");
  const [tripStatusFilter, setTripStatusFilter] = useState<TripStatusFilter>("ALL");
  const [tripZoneFilter, setTripZoneFilter] = useState<TripZoneFilter>("ALL");
  const [temporalFilter, setTemporalFilter] =
    useState<TemporalFilterState>(DEFAULT_TEMPORAL_FILTER);
  const rowsMountedRef = useRef(false);

  useEffect(() => {
    rowsMountedRef.current = true;
  }, []);

  useEffect(() => {
    setLogPage(0);
  }, [
    logViewMode,
    unitScope,
    presenceFilter,
    searchQuery,
    logUnitId,
    tripStatusFilter,
    tripZoneFilter,
    temporalFilter,
  ]);

  const isLiveApi = dataSource === "LIVE_API";
  const used = selected.buffer_used;
  const conn = getUnitConnectionState(selected, isLiveApi);
  const resolvedSsid = (selected.telemetry.sync_ssid || selected.sync_ssid || "").trim();
  const activeZone =
    selected.telemetry.net_zone || selected.net_zone || (selected.in_yard ? "YARD" : "OFFLINE");

  const guardEval = useMemo(
    () => evaluateMassDisconnectGuard(units, isLiveApi, massDisconnectGuard),
    [units, isLiveApi, massDisconnectGuard],
  );

  const filteredUnits = useMemo(() => {
    return units.filter((u) => {
      if (!matchesFleetSearch(u, searchQuery)) return false;
      if (presenceFilter === "IN_YARD") return u.in_yard;
      if (presenceFilter === "OUT_OF_YARD") return !u.in_yard;
      if (presenceFilter === "BURST_SYNCED") return u.buffer_used > 0;
      return true;
    });
  }, [units, searchQuery, presenceFilter]);

  const tripRows = useMemo(
    () => buildMovementTripRows(movement, movementPairs, isLiveApi),
    [movement, movementPairs, isLiveApi],
  );

  const effectiveLogUnitId = unitScope === "SELECTED" ? selected.unit_id : logUnitId;

  const filteredTripRows = useMemo(
    () =>
      filterMovementTrips(tripRows, units, {
        unitId: effectiveLogUnitId,
        status: tripStatusFilter,
        zone: tripZoneFilter,
        query: searchQuery,
        temporal: temporalFilter,
      }),
    [
      tripRows,
      units,
      effectiveLogUnitId,
      tripStatusFilter,
      tripZoneFilter,
      searchQuery,
      temporalFilter,
    ],
  );

  const tripSummary = useMemo(() => summarizeMovementTrips(filteredTripRows), [filteredTripRows]);

  const filteredRawMovement = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return movement.filter((e) => {
      if (effectiveLogUnitId !== "ALL" && e.unit_id !== effectiveLogUnitId) return false;
      if (tripZoneFilter !== "ALL") {
        const dest = (e.to_zone ?? "").toUpperCase();
        const origin = (e.from_zone ?? "").toUpperCase();
        if (!dest.includes(tripZoneFilter) && !origin.includes(tripZoneFilter)) return false;
      }
      if (tripStatusFilter !== "ALL") {
        const rawSt = resolveRawEventStatus(e);
        if (tripStatusFilter === "AWAY" && !rawSt.isStillAway) return false;
        if (tripStatusFilter === "RETURNED" && rawSt.isStillAway) return false;
      }
      if (!matchesTemporalFilter(e.departed, temporalFilter)) return false;
      if (!q) return true;
      const u = units.find((x) => x.unit_id === e.unit_id);
      return (
        e.id.toLowerCase().includes(q) ||
        e.unit_id.toLowerCase().includes(q) ||
        (e.from_zone && e.from_zone.toLowerCase().includes(q)) ||
        (e.to_zone && e.to_zone.toLowerCase().includes(q)) ||
        (e.tag && e.tag.toLowerCase().includes(q)) ||
        (u && matchesFleetSearch(u, q))
      );
    });
  }, [
    movement,
    effectiveLogUnitId,
    tripZoneFilter,
    tripStatusFilter,
    temporalFilter,
    searchQuery,
    units,
  ]);

  const burstSyncAuditRows = useMemo(
    () => auditLogs.filter((ev) => /BURST_SYNC/i.test(ev.event_type)).slice(0, 4),
    [auditLogs],
  );

  const resetAllFilters = () => {
    setSearchQuery("");
    setPresenceFilter("ALL");
    setUnitScope("ALL");
    setLogUnitId("ALL");
    setTripStatusFilter("ALL");
    setTripZoneFilter("ALL");
    setTemporalFilter(DEFAULT_TEMPORAL_FILTER);
  };

  const hasActiveFilter =
    searchQuery.trim().length > 0 ||
    presenceFilter !== "ALL" ||
    unitScope !== "ALL" ||
    logUnitId !== "ALL" ||
    tripStatusFilter !== "ALL" ||
    tripZoneFilter !== "ALL" ||
    hasActiveTemporalFilter(temporalFilter);

  const handleExportTripsCsv = () => {
    const csv = buildGateMovementCsv(filteredTripRows, units);
    downloadCsvFile(csv, `orion-hmi-gerbang-${toLocalIsoDate(new Date())}.csv`);
    toast.success(`Ekspor CSV pergerakan (${filteredTripRows.length} sesi) dimulai.`);
  };

  const formatWithShortDay = (ts: string) => {
    const day = formatShortDayLabel(ts);
    return day ? `${day} · ${ts}` : ts;
  };
  const visibleRowCount =
    logViewMode === "PAIRED" ? filteredTripRows.length : filteredRawMovement.length;

  const tripPagination = useMemo(
    () => paginateSlice(filteredTripRows, logPage, logPageSize),
    [filteredTripRows, logPage, logPageSize],
  );
  const rawPagination = useMemo(
    () => paginateSlice(filteredRawMovement, logPage, logPageSize),
    [filteredRawMovement, logPage, logPageSize],
  );
  const activeLogPagination = logViewMode === "PAIRED" ? tripPagination : rawPagination;

  return (
    <div className="module-presence flex h-full min-h-0 flex-1 flex-col gap-3">
      {/* Offline Cache Alert Banner when Live API fails */}
      {isLiveApi && (apiStatus === "FALLBACK_ERROR" || isOfflineSnapshot) && (
        <div
          role="alert"
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-[4px] border border-amber/60 bg-amber/10 px-3 py-2 num text-xs text-amber"
        >
          <div className="flex items-center gap-2">
            <WifiOff size={14} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
            <span>
              Koneksi Live API terganggu. Menampilkan snapshot terakhir (sinkron:{" "}
              {selected.last_seen ?? (lastSyncTime || "belum tercatat")}).
            </span>
          </div>
          <button
            type="button"
            onClick={pollNow}
            className="min-h-[44px] md:min-h-[36px] cursor-pointer rounded-[4px] border border-amber/70 bg-amber/15 px-3 py-1 text-xs font-semibold text-foreground hover:bg-amber/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Muat Ulang API
          </button>
        </div>
      )}

      <div
        data-guide-target="m05-guard"
        className="panel panel-toolbar flex shrink-0 flex-col gap-2.5 px-3 py-2.5 sm:px-4"
      >
        <h1 className="sr-only">Presensi Yard, Buffer Offline &amp; Log Pergerakan</h1>
        <div
          className={cn(
            "flex flex-wrap items-center justify-between gap-2.5",
            guardEval.active && "text-amber",
          )}
        >
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <ShieldAlert
              size={18}
              strokeWidth={1.5}
              className={cn("shrink-0", guardEval.active ? "text-amber" : "text-muted-foreground")}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <div className="font-display text-xs tracking-[0.08em] text-foreground">
                Proteksi Putus Wi-Fi Massal
              </div>
              <div className="num text-xs text-muted-foreground">{guardEval.reasonText}</div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2 num text-xs">
            <span className="hidden sm:inline font-medium">
              {guardEval.active
                ? "Proteksi Aktif (Keberangkatan Ditahan)"
                : `Pemantauan Aktif (${guardEval.awayCount}/${guardEval.totalUnits} di luar yard)`}
            </span>
            <span className="inline sm:hidden font-medium">
              {guardEval.active
                ? "Proteksi Aktif"
                : `${guardEval.awayCount}/${guardEval.totalUnits} Luar`}
            </span>
          </div>
        </div>

        <div
          data-guide-target="m05-filter-row"
          className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline/80 pt-2"
        >
          <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
            <Search
              size={13}
              strokeWidth={1.5}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari Bay, Model, VIN, atau Zona"
              aria-label="Cari unit presensi dan log pergerakan"
              className="min-h-[44px] w-full rounded-[4px] border border-input bg-background pl-8 pr-11 py-1.5 num text-xs text-foreground placeholder:text-dim focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Hapus pencarian presensi"
                className="absolute right-0.5 top-1/2 -translate-y-1/2 inline-flex min-h-[44px] min-w-[44px] sm:min-h-[38px] sm:min-w-[38px] cursor-pointer items-center justify-center rounded-[4px] text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X size={14} strokeWidth={1.5} aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "ALL", label: "Semua", count: units.length, tone: "dim" },
                {
                  id: "IN_YARD",
                  label: "Di Dalam Yard",
                  count: guardEval.inYardCount,
                  tone: "emerald",
                },
                {
                  id: "OUT_OF_YARD",
                  label: "Di Luar Yard",
                  count: guardEval.awayCount,
                  tone: "amber",
                },
                {
                  id: "BURST_SYNCED",
                  label: "Antrean Buffer > 0",
                  count: guardEval.burstCount,
                  tone: "amber",
                },
              ] as const
            ).map((f) => {
              const active = presenceFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setPresenceFilter(f.id)}
                  className={cn(
                    "num inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[4px] border px-3 py-1.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                    active
                      ? FILTER_ACTIVE_TONES[f.tone]
                      : "border-input bg-background/50 text-muted-foreground hover:border-muted-foreground hover:text-foreground",
                  )}
                >
                  <span>{f.label}</span>
                  <span className="rounded-[4px] bg-card px-1.5 py-0.5 text-xs font-medium">
                    {f.count}
                  </span>
                </button>
              );
            })}

            {isLiveApi && (
              <button
                type="button"
                onClick={pollNow}
                title="Sinkronisasi data terbaru dari server sekarang"
                className="num inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[4px] border border-input bg-background px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:border-foreground/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <RefreshCw size={13} strokeWidth={1.5} aria-hidden="true" />
                <span>Segarkan Data ({lastSyncTime ?? "--"})</span>
              </button>
            )}
          </div>
        </div>

        {/* Sandbox Controls & Cross-Module Navigation Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline/60 pt-2 num text-xs">
          <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
            <span className="font-semibold text-foreground">
              {selected.bay} · {selected.model}
            </span>
            <span className="text-border" aria-hidden="true">
              |
            </span>
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-[4px] border px-2 py-0.5 text-xs font-semibold",
                conn.isOnline
                  ? "border-emerald/50 bg-emerald/15 text-emerald"
                  : "border-hairline bg-secondary/80 text-foreground",
              )}
            >
              {conn.isOnline && <Led tone="emerald" />}
              {conn.badgeText}
            </span>
            {(selected.last_seen || conn.lastSeenSec !== null) && (
              <span>
                Last seen:{" "}
                <strong className="text-foreground">
                  {selected.last_seen ?? formatDurationCompact(conn.lastSeenSec)}
                </strong>
                {selected.last_seen && conn.lastSeenSec !== null
                  ? ` (${formatDurationCompact(conn.lastSeenSec)})`
                  : ""}
              </span>
            )}
            <span className="text-border" aria-hidden="true">
              |
            </span>
            <span>
              Zona: <strong className="text-foreground">{activeZone}</strong>
              {resolvedSsid ? ` (${resolvedSsid})` : ""}
            </span>
            <span className="text-border" aria-hidden="true">
              |
            </span>
            <span>
              Sinyal:{" "}
              <strong className="text-foreground">
                {formatRssiSafe(selected.telemetry.rssi, conn.isOnline).value}
              </strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {!isLiveApi && (
              <div className="flex flex-wrap items-center gap-1.5 border-r border-hairline/70 pr-2 mr-0.5">
                <span className="text-xs text-muted-foreground">Uji Sandbox:</span>
                <button
                  type="button"
                  onClick={() => simulate(selected.in_yard ? "DEPARTED" : "STANDBY")}
                  className="min-h-[44px] md:min-h-[36px] cursor-pointer rounded-[4px] border border-input bg-secondary/40 px-2.5 py-1 text-xs font-semibold text-foreground hover:border-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {selected.in_yard ? "Simulasikan Keluar Yard" : "Kembalikan ke Yard"}
                </button>
                <button
                  type="button"
                  onClick={() => simulateBurstSync(selected.unit_id)}
                  className="min-h-[44px] md:min-h-[36px] cursor-pointer rounded-[4px] border border-amber/50 bg-amber/10 px-2.5 py-1 text-xs font-semibold text-amber hover:bg-amber/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Simulasi 28 Data Offline
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setActiveModule("01")}
              className="inline-flex min-h-[44px] md:min-h-[36px] cursor-pointer items-center rounded-[4px] border border-input bg-card px-2.5 py-1 text-xs font-semibold text-foreground hover:border-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Topologi &amp; RF (01)
            </button>
            <button
              type="button"
              onClick={() => setActiveModule("06")}
              className="inline-flex min-h-[44px] md:min-h-[36px] cursor-pointer items-center rounded-[4px] border border-input bg-card px-2.5 py-1 text-xs font-semibold text-foreground hover:border-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Config Debounce (06)
            </button>
          </div>
        </div>
      </div>

      <div className="presence-details grid min-h-0 flex-1 gap-4 [&>*]:min-w-0">
        <Panel
          title="Presensi Unit & Antrean Dua Tingkat"
          code="BUF"
          guideTarget="m05-buffer"
          right={<span className="num text-xs text-muted-foreground">Maks 2.020 Slot</span>}
        >
          {/* Scalable Unit Selector (pills <= 12, zone + select > 12) */}
          <UnitQuickSelector
            units={filteredUnits}
            selectedId={selected.unit_id}
            onSelect={selectUnit}
            ariaLabel="Pilih unit presensi & antrean buffer"
            className="mb-3"
            getOptionLabel={(u) =>
              `Bay ${u.bay} - ${u.model} (Antrean: ${u.buffer_used > 0 ? u.buffer_used : "0"})`
            }
            getPillClassName={(_u, isSelected) =>
              isSelected
                ? "border-foreground/70 bg-foreground/10 font-semibold text-foreground"
                : "border-input text-muted-foreground hover:border-muted-foreground hover:text-foreground"
            }
            renderPillContent={(u) => (
              <span>
                {u.bay} ({u.buffer_used > 0 ? `${u.buffer_used}` : "0"})
              </span>
            )}
            emptyContent={
              <div className="mb-3 flex flex-wrap items-center gap-2 py-1 num text-xs text-muted-foreground">
                <span>Tidak ada unit cocok dengan filter aktif</span>
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="min-h-[44px] md:min-h-[36px] cursor-pointer rounded-[4px] border border-input bg-secondary/50 px-2.5 py-1 text-xs font-semibold text-foreground hover:border-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Reset Filter
                </button>
              </div>
            }
          />

          {/* Architecture Spec Banner */}
          <div className="mb-3 space-y-1.5 rounded-[4px] border border-hairline bg-background/60 p-2.5 num text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-sans text-xs font-semibold text-foreground">
                Arsitektur Antrean Dua Tingkat (Two-Tier Queue)
              </span>
              <span className="rounded-[4px] border border-hairline bg-secondary/60 px-1.5 py-0.5 text-xs font-medium text-foreground">
                Kapasitas: 2.020 Slot
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-muted-foreground">
              <span>Tier 1: 20 Slot (RTC SRAM Cepat)</span>
              <span>Tier 2: 2.000 Slot (LittleFS Flash)</span>
            </div>
          </div>

          {/* Tier 1 Visualization: Honest Slot Occupancy (No fabricated hex addresses) */}
          <div className="mb-2 flex items-center justify-between num text-xs text-muted-foreground">
            <span className="font-sans font-medium text-foreground">
              Tier 1: Antrean RTC SRAM (20 Slot)
            </span>
            <span>{Math.min(used, 20)}/20 terisi</span>
          </div>
          <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-5">
            {Array.from({ length: 20 }).map((_, i) => {
              const occupied = i < used;
              return (
                <div
                  key={i}
                  data-slot-active={occupied ? "1" : "0"}
                  className={cn(
                    "relative flex aspect-[1.8/1] flex-col justify-between border p-1.5 transition-colors duration-200",
                    occupied ? "border-amber/60 bg-amber/10" : "border-hairline",
                  )}
                >
                  <span className="num text-xs text-muted-foreground">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <span
                    className={cn(
                      "num text-xs font-semibold",
                      occupied ? "text-amber" : "text-dim",
                    )}
                  >
                    {occupied ? "TERISI" : "KOSONG"}
                  </span>
                </div>
              );
            })}
          </div>

          {used > 20 && (
            <div className="mt-2.5 flex items-center justify-between rounded-[4px] border border-amber/40 bg-amber/5 p-2 num text-xs text-amber">
              <span>Spillover Flash Non-Volatil Tier-2</span>
              <span className="font-semibold">+{used - 20} rekaman di LittleFS</span>
            </div>
          )}

          {/* Queue Status & Two-Way Flush Acknowledge Control */}
          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-3">
            <div className="num text-sm">
              {used > 0 ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-amber">{used} rekaman tertahan</span>
                  <span className="rounded-[4px] border border-amber/50 bg-amber/10 px-1.5 py-0.5 text-xs text-amber">
                    {used > 20 ? "Tier 1 + Tier 2 Flash (> 20)" : "Tier 1 RTC Cache (<= 20)"}
                  </span>
                </div>
              ) : conn.isOnline ? (
                <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                  <Led tone="emerald" />
                  Streaming Langsung (Antrean Kosong)
                </span>
              ) : (
                <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  Antrean Kosong ({conn.badgeText})
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {!isLiveApi && used > 0 && (
                <button
                  type="button"
                  onClick={() => flushBuffer(selected.unit_id)}
                  className="num inline-flex min-h-[44px] md:min-h-[36px] cursor-pointer items-center gap-1.5 rounded-[4px] border border-emerald/50 bg-emerald/10 px-2.5 py-1 text-xs font-semibold text-emerald hover:bg-emerald/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <CheckCircle2 size={13} strokeWidth={1.5} aria-hidden="true" />
                  <span>Konfirmasi / Reset Antrean</span>
                </button>
              )}
              {isLiveApi && used > 0 && (
                <span className="num text-xs text-muted-foreground">
                  Disinkronkan otomatis oleh Burst Sync ESP32
                </span>
              )}
              <span className="num text-xs text-muted-foreground">
                Boot #{selected.telemetry.boot}
              </span>
            </div>
          </div>

          <div data-guide-target="m05-buffer-actions" className="mt-3 space-y-3">
            {/* Honest Queue Callout */}
            <div className="rounded-[4px] border border-hairline bg-background/50 p-3 num text-xs leading-relaxed">
              <div className="flex items-center gap-2">
                <HardDriveUpload
                  size={14}
                  className={
                    used > 0
                      ? "text-amber"
                      : conn.isOnline
                        ? "text-emerald"
                        : "text-muted-foreground"
                  }
                  aria-hidden="true"
                />
                <span className="font-semibold text-foreground">
                  {used > 0
                    ? `Antrean Offline Aktif (${used} Rekaman Menunggu Burst Sync)`
                    : conn.isOnline
                      ? "Sinkronisasi Live Penuh (Antrean Kosong)"
                      : `Unit Sedang Standby / Offline (${conn.badgeText})`}
                </span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {used > 0
                  ? "Node menyimpan rekaman di Tier-1 RTC SRAM & Tier-2 LittleFS Flash selama terputus. Firmware ESP32 mengirim batch FIFO per 5 rekaman secara otomatis begitu terhubung ke Wi-Fi gudang atau hotspot teknisi."
                  : conn.isOnline
                    ? "Seluruh rekaman telah terkirim ke server tanpa penumpukan pada memori flash lokal."
                    : "Memori antrean di node kosong (0 tertahan). Data akan kembali mengalir saat siklus bangun atau kontak ON berikutnya."}
              </p>
            </div>

            {/* Real Burst Sync History from audit_logs */}
            <div className="rounded-[4px] border border-hairline/80 bg-background/40 p-3">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="label-hmi text-xs text-foreground flex items-center gap-1.5">
                  <History
                    size={12}
                    strokeWidth={1.5}
                    className="text-muted-foreground"
                    aria-hidden="true"
                  />
                  Riwayat Burst Sync Terkirim (Audit Server)
                </span>
                <span className="num text-xs text-muted-foreground">
                  {burstSyncAuditRows.length} Terbaru
                </span>
              </div>
              {burstSyncAuditRows.length > 0 ? (
                <ul className="space-y-1.5 num text-xs">
                  {burstSyncAuditRows.map((ev) => (
                    <li
                      key={ev.id}
                      className="flex flex-wrap items-baseline justify-between gap-2 border-t border-hairline/40 pt-1.5 first:border-t-0 first:pt-0"
                    >
                      <span className="text-foreground/90">{ev.message}</span>
                      <span className="text-xs text-muted-foreground shrink-0">
                        {ev.created_at}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="num text-xs text-muted-foreground">
                  Belum ada histori event BURST_SYNC yang tercatat pada sesi audit ini.
                </p>
              )}
            </div>
          </div>

          {/* Filtered Fleet Presence Directory */}
          <div className="mt-4 border-t border-hairline pt-3">
            <div className="label-hmi mb-2 text-xs">
              Direktori Presensi Armada ({filteredUnits.length} Unit)
            </div>
            {filteredUnits.length === 0 ? (
              <div className="rounded-[4px] border border-dashed border-hairline p-4 text-center num text-xs text-muted-foreground space-y-2">
                <div>Tidak ada unit yang cocok dengan filter aktif.</div>
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="min-h-[44px] md:min-h-[36px] cursor-pointer rounded-[4px] border border-input bg-secondary/50 px-3 py-1 text-xs font-semibold text-foreground hover:border-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Reset Filter
                </button>
              </div>
            ) : (
              <div className="flex flex-row flex-nowrap overflow-x-auto snap-x snap-mandatory gap-2 pb-2 lg:flex-col lg:overflow-visible lg:space-y-1.5 card-scroll">
                {filteredUnits.map((u) => {
                  const uConn = getUnitConnectionState(u, isLiveApi);
                  const uZone = u.telemetry?.net_zone || u.net_zone || "";
                  const isTechHotspot = !u.in_yard && uZone === "TECH_HOTSPOT";
                  return (
                    <button
                      key={u.unit_id}
                      type="button"
                      aria-pressed={u.unit_id === selected.unit_id}
                      onClick={() => selectUnit(u.unit_id)}
                      className={cn(
                        "flex min-h-[44px] shrink-0 cursor-pointer items-center justify-between rounded-[4px] border px-2.5 py-2 text-left num text-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                        "w-[235px] snap-start lg:w-full",
                        u.unit_id === selected.unit_id
                          ? "border-foreground/70 bg-foreground/[0.06]"
                          : "border-input bg-background/40 hover:border-muted-foreground",
                      )}
                    >
                      <div className="min-w-0 pr-1.5">
                        <span className="font-semibold text-foreground">{u.bay}</span>{" "}
                        <span className="font-medium text-foreground truncate block sm:inline">
                          {u.model}
                        </span>{" "}
                        <span className="text-xs text-muted-foreground">({u.trim})</span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-xs text-muted-foreground">
                          {fmtV(u.telemetry.v_bat)}V
                        </span>
                        <span
                          className={cn(
                            "rounded-[4px] border px-1.5 py-0.5 text-xs font-semibold",
                            u.in_yard
                              ? uConn.isOnline
                                ? "border-emerald/40 bg-emerald/15 text-emerald"
                                : "border-hairline bg-secondary/70 text-foreground"
                              : isTechHotspot
                                ? "border-amber/50 bg-amber/15 text-amber"
                                : "border-amber/40 bg-amber/10 text-amber",
                          )}
                        >
                          {u.in_yard
                            ? uConn.isOnline
                              ? "DI YARD · LIVE"
                              : "DI YARD · SLEEP"
                            : isTechHotspot
                              ? "HOTSPOT TEKNISI"
                              : "DI LUAR YARD"}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </Panel>

        <Panel
          title="Log Pergerakan & Transisi Zona"
          code="LOG"
          guideTarget="m05-log-table"
          right={
            <div
              data-guide-target="m05-log-controls"
              className="flex flex-wrap items-center gap-1.5"
            >
              <div className="flex items-center gap-1" role="group" aria-label="Cakupan unit log">
                <button
                  type="button"
                  aria-pressed={unitScope === "ALL"}
                  onClick={() => {
                    setUnitScope("ALL");
                    setLogUnitId("ALL");
                  }}
                  className={cn(
                    "num min-h-[44px] md:min-h-[36px] cursor-pointer rounded-[4px] border px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    unitScope === "ALL" && logUnitId === "ALL"
                      ? "border-foreground/70 bg-foreground/10 text-foreground"
                      : "border-input text-muted-foreground hover:text-foreground",
                  )}
                >
                  Semua Unit
                </button>
                <button
                  type="button"
                  aria-pressed={unitScope === "SELECTED"}
                  onClick={() => {
                    setUnitScope("SELECTED");
                    setLogUnitId("ALL");
                  }}
                  className={cn(
                    "num min-h-[44px] md:min-h-[36px] cursor-pointer rounded-[4px] border px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    unitScope === "SELECTED"
                      ? "border-foreground/70 bg-foreground/10 text-foreground"
                      : "border-input text-muted-foreground hover:text-foreground",
                  )}
                >
                  Unit {selected.bay}
                </button>
              </div>
              <div
                className="flex items-center gap-1 border-l border-hairline pl-1.5"
                role="group"
                aria-label="Mode tampilan log pergerakan"
              >
                <button
                  type="button"
                  aria-pressed={logViewMode === "PAIRED"}
                  onClick={() => setLogViewMode("PAIRED")}
                  className={cn(
                    "num min-h-[44px] md:min-h-[36px] cursor-pointer rounded-[4px] border px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    logViewMode === "PAIRED"
                      ? "border-emerald/60 bg-emerald/15 text-emerald"
                      : "border-input text-muted-foreground hover:text-foreground",
                  )}
                >
                  Sesi Keluar-Masuk
                </button>
                <button
                  type="button"
                  aria-pressed={logViewMode === "RAW"}
                  onClick={() => setLogViewMode("RAW")}
                  className={cn(
                    "num min-h-[44px] md:min-h-[36px] cursor-pointer rounded-[4px] border px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    logViewMode === "RAW"
                      ? "border-foreground/70 bg-foreground/10 text-foreground"
                      : "border-input text-muted-foreground hover:text-foreground",
                  )}
                >
                  Transisi 4-Zona
                </button>
              </div>
              <button
                type="button"
                onClick={handleExportTripsCsv}
                disabled={filteredTripRows.length === 0}
                className="inline-flex min-h-[44px] md:min-h-[36px] cursor-pointer items-center gap-1.5 rounded-[4px] border border-input bg-secondary/40 px-2.5 py-1 num text-xs font-semibold text-foreground hover:border-foreground/60 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Download size={13} strokeWidth={1.6} aria-hidden="true" />
                Ekspor CSV
              </button>
            </div>
          }
        >
          {/* Advanced Operational Filter Toolbar (Unit, Tanggal, Hari, Jam, Zona, Status) */}
          <div className="mb-3 space-y-2 rounded-[4px] border border-hairline bg-card/50 p-2.5">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
              <select
                aria-label="Pilih unit untuk filter log"
                value={effectiveLogUnitId}
                onChange={(e) => {
                  const val = e.target.value;
                  setUnitScope("ALL");
                  setLogUnitId(val);
                }}
                className="min-h-[44px] md:min-h-[36px] w-full rounded-[4px] border border-input bg-background px-2 num text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="ALL">Semua Unit ({units.length})</option>
                {units.map((u) => (
                  <option key={u.unit_id} value={u.unit_id}>
                    {u.model} (Bay {u.bay})
                  </option>
                ))}
              </select>

              <select
                aria-label="Rentang waktu log"
                value={temporalFilter.timePreset}
                onChange={(e) => {
                  const preset = e.target.value as TemporalFilterState["timePreset"];
                  setTemporalFilter((prev) => ({
                    ...prev,
                    timePreset: preset,
                    ...(preset !== "CUSTOM" ? { fromDate: "", toDate: "" } : {}),
                  }));
                }}
                className="min-h-[44px] md:min-h-[36px] w-full rounded-[4px] border border-input bg-background px-2 num text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {TIME_PRESET_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Hari dalam seminggu log"
                value={temporalFilter.dayOfWeek}
                onChange={(e) =>
                  setTemporalFilter((prev) => ({
                    ...prev,
                    dayOfWeek: e.target.value as TemporalFilterState["dayOfWeek"],
                  }))
                }
                className="min-h-[44px] md:min-h-[36px] w-full rounded-[4px] border border-input bg-background px-2 num text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {DAY_OF_WEEK_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Rentang jam kerja log"
                value={temporalFilter.shift}
                onChange={(e) =>
                  setTemporalFilter((prev) => ({
                    ...prev,
                    shift: e.target.value as TemporalFilterState["shift"],
                  }))
                }
                className="min-h-[44px] md:min-h-[36px] w-full rounded-[4px] border border-input bg-background px-2 num text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {SHIFT_WINDOW_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <div className="grid grid-cols-2 gap-1.5">
                <select
                  aria-label="Status perjalanan log"
                  value={tripStatusFilter}
                  onChange={(e) => setTripStatusFilter(e.target.value as TripStatusFilter)}
                  className="min-h-[44px] md:min-h-[36px] w-full rounded-[4px] border border-input bg-background px-2 num text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="ALL">Status: Semua</option>
                  <option value="AWAY">Masih Di Luar</option>
                  <option value="RETURNED">Sudah Kembali</option>
                </select>

                <select
                  aria-label="Zona tujuan log"
                  value={tripZoneFilter}
                  onChange={(e) => setTripZoneFilter(e.target.value as TripZoneFilter)}
                  className="min-h-[44px] md:min-h-[36px] w-full rounded-[4px] border border-input bg-background px-2 num text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="ALL">Zona: Semua</option>
                  <option value="TECH_HOTSPOT">TECH Hotspot</option>
                  <option value="OFFLINE">Luar / Offline</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs num">
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <span>Dari</span>
                  <input
                    type="date"
                    aria-label="Tanggal mulai filter log"
                    value={temporalFilter.fromDate}
                    onChange={(e) => {
                      const val = e.target.value;
                      setTemporalFilter((prev) => ({
                        ...prev,
                        fromDate: val,
                        timePreset: val || prev.toDate ? "CUSTOM" : "ALL",
                      }));
                    }}
                    className="min-h-[44px] md:min-h-[34px] rounded-[4px] border border-input bg-background px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </label>
                <label className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <span>Sampai</span>
                  <input
                    type="date"
                    aria-label="Tanggal akhir filter log"
                    value={temporalFilter.toDate}
                    onChange={(e) => {
                      const val = e.target.value;
                      setTemporalFilter((prev) => ({
                        ...prev,
                        toDate: val,
                        timePreset: val || prev.fromDate ? "CUSTOM" : "ALL",
                      }));
                    }}
                    className="min-h-[44px] md:min-h-[34px] rounded-[4px] border border-input bg-background px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </label>
                {hasActiveFilter && (
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="inline-flex min-h-[44px] md:min-h-[34px] cursor-pointer items-center gap-1 rounded-[4px] border border-input bg-secondary/40 px-2.5 text-xs font-semibold text-foreground hover:border-foreground/60"
                  >
                    <RotateCcw size={12} aria-hidden="true" />
                    Reset Filter
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
                <span>
                  <strong className="text-foreground">{tripSummary.totalTrips}</strong> sesi
                </span>
                <span>
                  <strong className="text-foreground">{tripSummary.uniqueUnitsCount}</strong> unit
                </span>
                <span>
                  <strong className="text-foreground">{tripSummary.activeAwayCount}</strong> di luar
                </span>
                <span>
                  Rata-rata:{" "}
                  <strong className="text-foreground">
                    {tripSummary.avgDurationSec !== null
                      ? formatTripDuration(tripSummary.avgDurationSec)
                      : "--"}
                  </strong>
                </span>
              </div>
            </div>
          </div>
          {visibleRowCount === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-[4px] border border-dashed border-hairline p-8 text-center num text-xs text-muted-foreground space-y-2">
              <div className="font-semibold text-foreground">
                {hasActiveFilter
                  ? "Tidak ada log pergerakan cocok dengan filter atau pencarian."
                  : "Belum ada catatan pergerakan unit di luar area gudang."}
              </div>
              <p className="max-w-md text-xs">
                Event keluar-masuk otomatis dicatat saat unit meninggalkan jangkauan Wi-Fi gudang
                melewati debounce 3x miss scan.
              </p>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="min-h-[44px] md:min-h-[36px] cursor-pointer rounded-[4px] border border-input bg-secondary/50 px-3 py-1.5 text-xs font-semibold text-foreground hover:border-foreground/60"
                >
                  Reset Filter
                </button>
              )}
            </div>
          ) : logViewMode === "PAIRED" ? (
            <>
              <div className="space-y-2.5 md:hidden">
                {tripPagination.items.map((row) => {
                  const u = units.find((x) => x.unit_id === row.unit_id);
                  return (
                    <div
                      key={row.id}
                      className="rounded-[4px] border border-hairline bg-card/60 p-3 space-y-2 num text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <span className="font-semibold text-foreground">{row.id}</span>
                          <div className="text-xs text-muted-foreground">
                            {u?.model ?? row.unit_id} (Bay {u?.bay ?? "--"})
                          </div>
                        </div>
                        <span className="rounded-[4px] border border-hairline bg-secondary/50 px-2 py-0.5 text-xs text-foreground">
                          {row.durationLabel}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 border-t border-hairline/50 pt-2 text-xs">
                        <div>
                          <span className="text-muted-foreground block text-xs">Keluar:</span>
                          <span className="text-foreground">
                            {formatWithShortDay(row.exitTime)}
                          </span>
                        </div>
                        <div>
                          <span className="text-muted-foreground block text-xs">Kembali:</span>
                          {row.isStillAway ? (
                            <span className="inline-flex items-center text-amber font-semibold">
                              Masih di Luar
                            </span>
                          ) : (
                            <span className="text-foreground">
                              {row.returnTime ? formatWithShortDay(row.returnTime) : "Selesai"}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs text-muted-foreground">
                        <span>{row.zoneRoute}</span>
                        <span>{row.debounceText}</span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="hidden md:block card-scroll overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="border-b border-hairline">
                      {[
                        "Sesi / Event",
                        "Kendaraan & Zona",
                        "Waktu Keluar",
                        "Waktu Kembali",
                        "Durasi",
                        "Debounce",
                      ].map((h) => (
                        <th key={h} className="label-hmi py-2 pr-3 font-normal whitespace-nowrap">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {tripPagination.items.map((row) => {
                      const u = units.find((x) => x.unit_id === row.unit_id);
                      return (
                        <m.tr
                          key={row.id}
                          initial={rowsMountedRef.current ? { opacity: 0, y: -4 } : false}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: DURATION.instant, ease: EASE_SMOOTH }}
                          className="border-b border-hairline/60"
                        >
                          <td className="num py-2.5 pr-3 text-xs font-medium text-foreground">
                            <div>{row.id}</div>
                            {row.pairedId && (
                              <div className="text-xs text-muted-foreground">
                                Masuk: {row.pairedId}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 pr-3">
                            <div className="font-display text-xs font-medium  ">
                              {u?.model ?? row.unit_id}
                            </div>
                            <div className="num text-xs text-muted-foreground">
                              Bay {u?.bay ?? "--"} · {row.zoneRoute}
                            </div>
                          </td>
                          <td className="num py-2.5 pr-3 text-xs whitespace-nowrap">
                            {formatWithShortDay(row.exitTime)}
                          </td>
                          <td className="num py-2.5 pr-3 text-xs whitespace-nowrap">
                            {row.isStillAway ? (
                              <span className="inline-flex items-center text-amber font-semibold">
                                Masih di Luar
                              </span>
                            ) : (
                              <span>
                                {row.returnTime ? formatWithShortDay(row.returnTime) : "Selesai"}
                              </span>
                            )}
                          </td>
                          <td
                            className="num py-2.5 pr-3 text-xs whitespace-nowrap"
                            title={
                              row.clockAdjusted
                                ? "Estimasi waktu server akibat sinkronisasi jam NTP RTC"
                                : undefined
                            }
                          >
                            <span className="font-semibold text-foreground">
                              {row.durationLabel}
                            </span>
                          </td>
                          <td className="num py-2.5 pr-3 text-xs text-muted-foreground whitespace-nowrap">
                            {row.debounceText}
                          </td>
                        </m.tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            /* RAW 4-ZONE TRANSITION VIEW */
            <>
              <div className="space-y-2.5 md:hidden">
                {rawPagination.items.map((e) => {
                  const u = units.find((x) => x.unit_id === e.unit_id);
                  const rawStatus = resolveRawEventStatus(e);
                  const durLabel = formatTripDuration(
                    e.durasi_di_luar_sec,
                    e.away_min,
                    e.clock_adjusted,
                  );
                  return (
                    <div
                      key={e.id}
                      className="rounded-[4px] border border-hairline bg-card/60 p-3 space-y-2 num text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-foreground">{e.id}</span>
                        <span className="rounded-[4px] border border-hairline bg-secondary/50 px-2 py-0.5 text-xs">
                          {e.event_type ?? "EXIT_YARD"}
                        </span>
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {u?.model ?? e.unit_id} (Bay {u?.bay ?? "--"}) · {e.from_zone ?? "YARD"}{" "}
                        -&gt; {e.to_zone ?? "OFFLINE"}
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <span>{formatWithShortDay(e.departed)}</span>
                        <span>
                          {durLabel} · {resolveRawDebounceLabel(e)}
                        </span>
                      </div>
                      <div className="text-xs">
                        Status:{" "}
                        <strong
                          className={rawStatus.isStillAway ? "text-amber" : "text-foreground"}
                        >
                          {rawStatus.label}
                        </strong>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="hidden md:block card-scroll overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="border-b border-hairline">
                      {[
                        "Event ID",
                        "Kendaraan",
                        "Transisi Zona",
                        "Waktu Event",
                        "Kembali / Status",
                        "Durasi",
                        "Debounce",
                      ].map((h) => (
                        <th key={h} className="label-hmi py-2 pr-3 font-normal whitespace-nowrap">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rawPagination.items.map((e) => {
                      const u = units.find((x) => x.unit_id === e.unit_id);
                      const rawStatus = resolveRawEventStatus(e);
                      const durLabel = formatTripDuration(
                        e.durasi_di_luar_sec,
                        e.away_min,
                        e.clock_adjusted,
                      );
                      const isEnter = e.event_type === "ENTER_YARD";
                      return (
                        <tr key={e.id} className="border-b border-hairline/60">
                          <td className="num py-2.5 pr-3 text-xs font-medium text-foreground">
                            {e.id}
                          </td>
                          <td className="py-2.5 pr-3">
                            <div className="font-display text-xs font-medium  ">
                              {u?.model ?? e.unit_id}
                            </div>
                            <div className="num text-xs text-muted-foreground">
                              Bay {u?.bay ?? "--"}
                            </div>
                          </td>
                          <td className="num py-2.5 pr-3 text-xs">
                            <span
                              className={cn(
                                "rounded-[4px] border px-1.5 py-0.5 text-xs font-semibold",
                                isEnter
                                  ? "border-emerald/40 bg-emerald/10 text-emerald"
                                  : "border-amber/40 bg-amber/10 text-amber",
                              )}
                            >
                              {e.from_zone ?? "YARD"} -&gt; {e.to_zone ?? "OFFLINE"}
                            </span>
                          </td>
                          <td className="num py-2.5 pr-3 text-xs whitespace-nowrap">
                            {formatWithShortDay(e.departed)}
                          </td>
                          <td className="num py-2.5 pr-3 text-xs whitespace-nowrap">
                            {rawStatus.isStillAway ? (
                              <span className="inline-flex items-center text-amber font-semibold">
                                {rawStatus.label}
                              </span>
                            ) : (
                              <span>{rawStatus.label}</span>
                            )}
                          </td>
                          <td className="num py-2.5 pr-3 text-xs whitespace-nowrap">{durLabel}</td>
                          <td className="num py-2.5 pr-3 text-xs text-muted-foreground whitespace-nowrap">
                            {resolveRawDebounceLabel(e)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {visibleRowCount > 0 && (
            <PaginationBar
              compact
              className="mt-3"
              page={activeLogPagination.safePage}
              totalItems={activeLogPagination.totalItems}
              pageSize={logPageSize}
              onPageChange={setLogPage}
              pageSizeOptions={[5, 10, 20]}
              onPageSizeChange={(nextSize) => {
                setLogPageSize(nextSize);
                setLogPage(0);
              }}
              itemLabel="log"
              ariaLabel="Navigasi halaman log pergerakan"
            />
          )}
        </Panel>
      </div>
    </div>
  );
}
