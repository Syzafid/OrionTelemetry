import { useMemo, useState } from "react";
import { Activity, CheckCircle2, Clock, Download, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { useTelemetry } from "@/context/TelemetryContext";
import { LiveNumber } from "@/components/shared/LiveNumber";
import { useSmoothList } from "@/hooks/useSmoothList";
import { ALT_VERIFY_V, voltageHistory } from "@/data/mockTelemetry";
import { computeBatteryPrediction } from "@/lib/battery-analytics";
import { classifyUnitHealthCategory } from "@/lib/fleet-filter";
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
  formatWarmupMmSs,
  isUnitWarmingUp,
  parseWarmupAuditEvent,
  type ParsedWarmupSessionRow,
} from "@/lib/telemetry-formatters";
import { formatGcuiPredictionStatus, resolveUnitVoltageSeries } from "./gcui-formatters";
import {
  GcuiCard,
  GcuiEmptyState,
  GcuiKpiCard,
  GcuiPageHeader,
  GcuiProgressBar,
  GcuiStatusPill,
} from "./GcuiPrimitives";
import { useGcuiIsCompact } from "./use-gcui-media";

interface GcuiWarmupPageProps {
  onInspectUnit: (unitId: string) => void;
}

type WarmupFilter = "ALL" | "URGENT" | "ACTIVE";

export function GcuiWarmupPage({ onInspectUnit }: GcuiWarmupPageProps) {
  const { units, configs, history, auditLogs, dataSource } = useTelemetry();
  const [filter, setFilter] = useState<WarmupFilter>("ALL");
  const [historyUnitId, setHistoryUnitId] = useState<string>("ALL");
  const [historySop, setHistorySop] = useState<WarmupSopFilter>("ALL");
  const [historyTemporal, setHistoryTemporal] =
    useState<TemporalFilterState>(DEFAULT_TEMPORAL_FILTER);
  const isCompact = useGcuiIsCompact();
  const warmupMobileRef = useSmoothList<HTMLUListElement>();
  const warmupTableBodyRef = useSmoothList<HTMLTableSectionElement>();

  const unitMap = useMemo(() => new Map(units.map((u) => [u.unit_id, u])), [units]);

  const rows = useMemo(() => {
    return units
      .map((u) => {
        const critV = configs[u.unit_id]?.crit_v ?? 11.8;
        const hist = resolveUnitVoltageSeries(
          u,
          history[u.unit_id],
          dataSource,
          voltageHistory,
        ).points;
        const pred = computeBatteryPrediction(
          hist,
          u.telemetry.v_bat,
          critV,
          u.telemetry.engine_on,
          u.telemetry.rtc_temp_c,
        );
        const category = classifyUnitHealthCategory(u, critV);
        const isWarming = isUnitWarmingUp(u, ALT_VERIFY_V);
        const priorityScore =
          category === "CRITICAL" ? 0 : category === "WARNING" ? 1 : isWarming ? 2 : 3;

        return { unit: u, critV, pred, category, isWarming, priorityScore };
      })
      .sort(
        (a, b) =>
          a.priorityScore - b.priorityScore || a.unit.telemetry.v_bat - b.unit.telemetry.v_bat,
      );
  }, [units, configs, history, dataSource]);

  const counts = useMemo(() => {
    let urgent = 0;
    let standbyWarn = 0;
    let warming = 0;
    let healthy = 0;
    for (const r of rows) {
      if (r.category === "CRITICAL") urgent++;
      else if (r.category === "WARNING") standbyWarn++;
      else if (r.isWarming) warming++;
      else healthy++;
    }
    return { urgent, standbyWarn, warming, healthy };
  }, [rows]);

  const visibleRows = useMemo(() => {
    if (filter === "URGENT") {
      return rows.filter((r) => r.category !== "HEALTHY");
    }
    if (filter === "ACTIVE") {
      return rows.filter((r) => r.isWarming);
    }
    return rows;
  }, [rows, filter]);

  const warmupHistoryRows = useMemo<ParsedWarmupSessionRow[]>(() => {
    const out: ParsedWarmupSessionRow[] = [];
    for (const ev of auditLogs) {
      const unit = unitMap.get(ev.unit_id);
      const parsed = parseWarmupAuditEvent(ev, unit);
      if (parsed) {
        out.push(parsed);
      }
    }
    return out;
  }, [auditLogs, unitMap]);

  const filteredHistoryRows = useMemo(
    () =>
      filterWarmupSessions(warmupHistoryRows, {
        unitId: historyUnitId,
        sopStatus: historySop,
        temporal: historyTemporal,
      }),
    [warmupHistoryRows, historyUnitId, historySop, historyTemporal],
  );

  const hasHistoryFilters =
    historyUnitId !== "ALL" || historySop !== "ALL" || hasActiveTemporalFilter(historyTemporal);

  const resetHistoryFilters = () => {
    setHistoryUnitId("ALL");
    setHistorySop("ALL");
    setHistoryTemporal(DEFAULT_TEMPORAL_FILTER);
  };

  const handleExportWarmupCsv = () => {
    const csv = buildWarmupHistoryCsv(filteredHistoryRows);
    downloadCsvFile(csv, `orion-pemanasan-${toLocalIsoDate(new Date())}.csv`);
    toast.success(`Ekspor CSV sesi pemanasan (${filteredHistoryRows.length} baris) dimulai.`);
  };

  const formatHistoryTime = (row: ParsedWarmupSessionRow) => {
    const day = formatShortDayLabel(row.rawTimestamp ?? row.timestamp);
    return day ? `${day} · ${row.timestamp}` : row.timestamp;
  };

  return (
    <div className="flex flex-col">
      <GcuiPageHeader
        groupLabel="Operasional"
        title="Antrean Pemanasan Mesin"
        subtitle="Deteksi otomatis pemanasan mesin & pengisian alternator (>= 13.50 V) dari telemetri ESP32"
      />

      <div className="space-y-6 p-4 sm:p-6">
        <div className="gcui-stagger-grid grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <GcuiKpiCard
            label="Prioritas Segera"
            value={<LiveNumber value={counts.urgent} />}
            unit="unit"
            emphasis={counts.urgent > 0 ? "primary" : "default"}
            deltaText="Tegangan di bawah ambang kritis"
            tone={counts.urgent > 0 ? "danger" : "success"}
          />
          <GcuiKpiCard
            label="Siaga Penurunan"
            value={<LiveNumber value={counts.standbyWarn} />}
            unit="unit"
            deltaText="Di bawah 12.30 V tanpa mesin menyala"
            tone={counts.standbyWarn > 0 ? "warning" : "success"}
          />
          <GcuiKpiCard
            label="Sedang Pemanasan"
            value={<LiveNumber value={counts.warming} />}
            unit="unit"
            deltaText="Alternator sedang mengisi aki"
            tone="info"
          />
          <GcuiKpiCard
            label="Cadangan Sehat"
            value={<LiveNumber value={counts.healthy} />}
            unit="unit"
            deltaText="Tegangan stabil di atas 12.30 V"
            tone="success"
          />
        </div>

        <GcuiCard
          title="Daftar Prioritas Pemanasan"
          subtitle="Diurutkan berdasarkan tingkat urgensi dan prediksi waktu menuju kritis (TTC)"
          noPadding
          actions={
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label="Filter antrean"
            >
              {(
                [
                  { id: "ALL", label: "Semua Unit" },
                  { id: "URGENT", label: "Butuh Pemanasan" },
                  { id: "ACTIVE", label: "Sedang Aktif" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFilter(opt.id)}
                  className={`gcui-focus min-h-[44px] rounded-[6px] border px-3 text-xs font-medium transition-colors lg:min-h-[36px] ${
                    filter === opt.id
                      ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
                      : "border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          }
        >
          {visibleRows.length === 0 ? (
            <div className="p-6">
              <GcuiEmptyState
                title="Tidak ada unit pada kategori ini"
                description="Pilih filter Semua Unit untuk melihat seluruh armada di gudang"
              />
            </div>
          ) : isCompact ? (
            <ul
              ref={warmupMobileRef}
              aria-label="Daftar antrean pemanasan"
              className="divide-y divide-[var(--gc-border)]"
            >
              {visibleRows.map(({ unit, pred, category, isWarming }) => {
                const pillTone =
                  category === "CRITICAL"
                    ? "danger"
                    : category === "WARNING"
                      ? "warning"
                      : isWarming
                        ? "info"
                        : "success";
                const pillLabel =
                  category === "CRITICAL"
                    ? "Segera"
                    : category === "WARNING"
                      ? "Perlu Pantau"
                      : isWarming
                        ? unit.telemetry.v_bat >= ALT_VERIFY_V
                          ? "Alternator OK"
                          : "Mesin Aktif"
                        : "Stabil";
                const altPct = Math.min(
                  100,
                  Math.max(
                    0,
                    Math.round(((unit.telemetry.v_bat - 11.8) / (ALT_VERIFY_V - 11.8)) * 100),
                  ),
                );

                return (
                  <li key={unit.unit_id} className="space-y-3 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onInspectUnit(unit.unit_id)}
                        className="gcui-focus min-h-[44px] min-w-0 flex-1 text-left"
                      >
                        <p className="truncate text-sm font-medium text-[var(--gc-primary)]">
                          {unit.bay} · {unit.model} {unit.trim}
                        </p>
                        <p className="gcui-mono text-xs text-[var(--gc-ink-muted)]">
                          {unit.unit_id}
                        </p>
                      </button>
                      <GcuiStatusPill
                        label={pillLabel}
                        tone={category === "HEALTHY" && !isWarming ? "neutral" : pillTone}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3 rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] p-3 text-xs">
                      <div className="space-y-1">
                        <span className="text-[var(--gc-ink-muted)]">Voltase & Target</span>
                        <p className="gcui-mono text-sm font-medium text-[var(--gc-ink)]">
                          {unit.telemetry.v_bat.toFixed(2)} V
                        </p>
                        {isWarming ? (
                          <GcuiProgressBar
                            value={altPct}
                            tone="info"
                            label={`Target pengisian ${unit.unit_id}`}
                          />
                        ) : (
                          <p className="gcui-mono text-[var(--gc-ink-muted)]">
                            {pred.slopeMvPerHour >= 0
                              ? `+${pred.slopeMvPerHour} mV/jam`
                              : `${pred.slopeMvPerHour} mV/jam`}
                          </p>
                        )}
                      </div>
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[var(--gc-ink-muted)]">SOC 25°C</span>
                          <span className="gcui-mono font-medium text-[var(--gc-ink)]">
                            {pred.tempCompensatedSocPct}%
                          </span>
                        </div>
                        <GcuiProgressBar
                          value={pred.tempCompensatedSocPct}
                          tone={pillTone}
                          label={`SOC ${unit.unit_id}`}
                        />
                        <p className="truncate text-[var(--gc-ink-muted)]">
                          {formatGcuiPredictionStatus(pred.statusText)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="inline-flex items-center gap-1.5 text-xs text-[var(--gc-ink-secondary)]">
                        {isWarming ? (
                          <>
                            <CheckCircle2
                              className="h-3.5 w-3.5 text-[var(--gc-success)]"
                              aria-hidden="true"
                            />
                            <span>
                              {unit.telemetry.v_bat >= ALT_VERIFY_V
                                ? `Mengisi (Target >= ${ALT_VERIFY_V.toFixed(1)} V)`
                                : `Mesin ON (${unit.telemetry.rpm} RPM)`}
                            </span>
                          </>
                        ) : (
                          <span>Deteksi otomatis ESP32</span>
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => onInspectUnit(unit.unit_id)}
                        className="gcui-focus gcui-btn-secondary inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[4px] px-3 text-xs font-medium"
                      >
                        <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Pantau Unit</span>
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-label="Tabel prioritas pemanasan"
              className="gcui-table-region overflow-x-auto"
            >
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-[var(--gc-border)] bg-[var(--gc-surface-alt)] text-xs font-medium text-[var(--gc-ink-secondary)]">
                  <tr>
                    <th className="py-2.5 pl-4 pr-3">Unit & Bay</th>
                    <th className="px-3 py-2.5">Kondisi</th>
                    <th className="px-3 py-2.5 text-right">Voltase</th>
                    <th className="px-3 py-2.5 text-right">Laju Kuras</th>
                    <th className="px-3 py-2.5">SOC 25°C</th>
                    <th className="px-3 py-2.5">Estimasi / TTC</th>
                    <th className="py-2.5 pl-3 pr-4 text-right">Status & Pantau</th>
                  </tr>
                </thead>
                <tbody ref={warmupTableBodyRef} className="divide-y divide-[var(--gc-border)]">
                  {visibleRows.map(({ unit, pred, category, isWarming }) => {
                    const pillTone =
                      category === "CRITICAL"
                        ? "danger"
                        : category === "WARNING"
                          ? "warning"
                          : isWarming
                            ? "info"
                            : "success";
                    const pillLabel =
                      category === "CRITICAL"
                        ? "Segera"
                        : category === "WARNING"
                          ? "Perlu Pantau"
                          : isWarming
                            ? unit.telemetry.v_bat >= ALT_VERIFY_V
                              ? "Alternator OK"
                              : "Mesin Aktif"
                            : "Stabil";
                    const altPct = Math.min(
                      100,
                      Math.max(
                        0,
                        Math.round(((unit.telemetry.v_bat - 11.8) / (ALT_VERIFY_V - 11.8)) * 100),
                      ),
                    );

                    return (
                      <tr
                        key={unit.unit_id}
                        onClick={() => onInspectUnit(unit.unit_id)}
                        className="orion-interactive-row cursor-pointer hover:bg-[var(--gc-hover)]"
                      >
                        <td className="py-3 pl-4 pr-3 whitespace-nowrap">
                          <span className="font-medium text-[var(--gc-primary)]">
                            {unit.bay} · {unit.model} {unit.trim}
                          </span>
                          <span className="block gcui-mono text-xs text-[var(--gc-ink-muted)]">
                            {unit.unit_id}
                          </span>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <GcuiStatusPill
                            label={pillLabel}
                            tone={category === "HEALTHY" && !isWarming ? "neutral" : pillTone}
                          />
                        </td>
                        <td className="px-3 py-3 text-right gcui-mono font-medium whitespace-nowrap">
                          <div>{unit.telemetry.v_bat.toFixed(2)} V</div>
                          {isWarming && (
                            <div className="mt-1 ml-auto w-20">
                              <GcuiProgressBar
                                value={altPct}
                                tone="info"
                                label={`Target pengisian ${unit.unit_id}`}
                              />
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right gcui-mono text-[var(--gc-ink-secondary)] whitespace-nowrap">
                          {pred.slopeMvPerHour >= 0
                            ? `+${pred.slopeMvPerHour} mV/jam`
                            : `${pred.slopeMvPerHour} mV/jam`}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <div className="w-24 space-y-1">
                            <div className="gcui-mono text-xs font-medium text-[var(--gc-ink)]">
                              {pred.tempCompensatedSocPct}%
                            </div>
                            <GcuiProgressBar
                              value={pred.tempCompensatedSocPct}
                              tone={pillTone}
                              label={`SOC ${unit.unit_id}`}
                            />
                          </div>
                        </td>
                        <td className="px-3 py-3 text-[var(--gc-ink-secondary)] whitespace-nowrap">
                          {formatGcuiPredictionStatus(pred.statusText)}
                        </td>
                        <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-2">
                            {isWarming && (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--gc-success)]">
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>
                                  {unit.telemetry.v_bat >= ALT_VERIFY_V ? "Mengisi" : "Aktif"}
                                </span>
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onInspectUnit(unit.unit_id);
                              }}
                              className="gcui-focus gcui-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-3 text-xs font-medium lg:min-h-[36px]"
                            >
                              <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Pantau Unit</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </GcuiCard>

        <GcuiCard
          title="Riwayat Sesi Pemanasan Otomatis"
          subtitle="Tercatat otomatis oleh server saat mesin menyala (RPM > 0 atau voltase >= 13.50 V) hingga sesi selesai"
          noPadding
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <span className="gcui-mono text-xs text-[var(--gc-ink-muted)]">
                {filteredHistoryRows.length} sesi tercatat
              </span>
              {hasHistoryFilters && (
                <button
                  type="button"
                  onClick={resetHistoryFilters}
                  className="gcui-focus gcui-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-3 text-xs font-medium lg:min-h-[36px]"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Reset
                </button>
              )}
              <button
                type="button"
                onClick={handleExportWarmupCsv}
                disabled={filteredHistoryRows.length === 0}
                className="gcui-focus gcui-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-3 text-xs font-medium disabled:opacity-50 lg:min-h-[36px]"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Ekspor CSV
              </button>
            </div>
          }
        >
          <div className="flex flex-wrap items-center gap-2 border-b border-[var(--gc-border)] bg-[var(--gc-surface-alt)] px-4 py-3 text-xs">
            <select
              aria-label="Pilih unit riwayat pemanasan"
              value={historyUnitId}
              onChange={(e) => setHistoryUnitId(e.target.value)}
              className="gcui-focus gcui-control h-11 rounded-[6px] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)] lg:h-9"
            >
              <option value="ALL">Semua Unit</option>
              {units.map((u) => (
                <option key={u.unit_id} value={u.unit_id}>
                  {u.bay} · {u.model}
                </option>
              ))}
            </select>

            <select
              aria-label="Status SOP pemanasan"
              value={historySop}
              onChange={(e) => setHistorySop(e.target.value as WarmupSopFilter)}
              className="gcui-focus gcui-control h-11 rounded-[6px] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)] lg:h-9"
            >
              <option value="ALL">Semua Status SOP</option>
              <option value="PASS">SOP Lolos</option>
              <option value="STARTED">Dimulai</option>
              <option value="INCOMPLETE">Belum Tuntas</option>
            </select>

            <select
              aria-label="Hari sesi pemanasan"
              value={historyTemporal.dayOfWeek}
              onChange={(e) =>
                setHistoryTemporal((prev) => ({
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
              className="gcui-focus gcui-control h-11 rounded-[6px] bg-[var(--gc-surface)] px-2 text-xs text-[var(--gc-ink)] lg:h-9"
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
              className="gcui-focus gcui-control h-11 rounded-[6px] bg-[var(--gc-surface)] px-2 text-xs text-[var(--gc-ink)] lg:h-9"
            />
          </div>

          {filteredHistoryRows.length === 0 ? (
            <div className="p-6">
              <GcuiEmptyState
                icon={<Clock className="h-7 w-7 text-[var(--gc-ink-muted)]" />}
                title={
                  warmupHistoryRows.length === 0
                    ? "Belum ada sesi pemanasan otomatis tercatat"
                    : "Tidak ada sesi pemanasan yang sesuai filter"
                }
                description={
                  warmupHistoryRows.length === 0
                    ? "Sesi akan tercatat otomatis ketika server mendeteksi lonjakan alternator >= 13.50 V atau putaran mesin RPM > 0"
                    : "Ubah unit, status SOP, atau rentang tanggal filter"
                }
              />
            </div>
          ) : isCompact ? (
            <ul
              aria-label="Daftar riwayat sesi pemanasan otomatis"
              className="divide-y divide-[var(--gc-border)]"
            >
              {filteredHistoryRows.map((log) => (
                <li key={log.id} className="space-y-2 p-4 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-medium text-[var(--gc-ink)]">
                        {log.bay} · {log.model}
                      </p>
                      <p className="gcui-mono text-[var(--gc-ink-muted)]">
                        {formatHistoryTime(log)}
                      </p>
                    </div>
                    <GcuiStatusPill
                      label={
                        log.sopStatus === "PASS"
                          ? "SOP Lolos"
                          : log.sopStatus === "STARTED"
                            ? "Dimulai"
                            : "Belum Tuntas"
                      }
                      tone={
                        log.sopStatus === "PASS"
                          ? "success"
                          : log.sopStatus === "STARTED"
                            ? "info"
                            : "warning"
                      }
                    />
                  </div>
                  <div className="flex items-center justify-between gcui-mono text-[var(--gc-ink-secondary)]">
                    <span>
                      Durasi: {log.durationSec !== null ? formatWarmupMmSs(log.durationSec) : "--"}
                    </span>
                    <span>Puncak: {log.peakV !== null ? `${log.peakV.toFixed(2)} V` : "--"}</span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-label="Tabel riwayat sesi pemanasan otomatis"
              className="gcui-table-region overflow-x-auto"
            >
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-[var(--gc-border)] bg-[var(--gc-surface-alt)] text-xs font-medium text-[var(--gc-ink-secondary)]">
                  <tr>
                    <th className="py-2.5 pl-4 pr-3">Unit & Bay</th>
                    <th className="px-3 py-2.5">Waktu</th>
                    <th className="px-3 py-2.5 text-right">Durasi</th>
                    <th className="px-3 py-2.5 text-right">Puncak Volt</th>
                    <th className="py-2.5 pl-3 pr-4 text-right">Status SOP</th>
                  </tr>
                </thead>
                <tbody ref={warmupTableBodyRef} className="divide-y divide-[var(--gc-border)]">
                  {filteredHistoryRows.map((log) => (
                    <tr
                      key={log.id}
                      className="orion-interactive-row hover:bg-[var(--gc-hover)]"
                      title={log.note}
                    >
                      <td className="py-2.5 pl-4 pr-3 whitespace-nowrap font-medium text-[var(--gc-ink)]">
                        {log.bay} · {log.model}
                      </td>
                      <td className="px-3 py-2.5 gcui-mono text-[var(--gc-ink-secondary)] whitespace-nowrap">
                        {formatHistoryTime(log)}
                      </td>
                      <td className="px-3 py-2.5 text-right gcui-mono whitespace-nowrap">
                        {log.durationSec !== null ? formatWarmupMmSs(log.durationSec) : "--"}
                      </td>
                      <td className="px-3 py-2.5 text-right gcui-mono whitespace-nowrap">
                        {log.peakV !== null ? `${log.peakV.toFixed(2)} V` : "--"}
                      </td>
                      <td className="py-2.5 pl-3 pr-4 text-right whitespace-nowrap">
                        <GcuiStatusPill
                          label={
                            log.sopStatus === "PASS"
                              ? "SOP Lolos"
                              : log.sopStatus === "STARTED"
                                ? "Dimulai"
                                : "Belum Tuntas"
                          }
                          tone={
                            log.sopStatus === "PASS"
                              ? "success"
                              : log.sopStatus === "STARTED"
                                ? "info"
                                : "warning"
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </GcuiCard>
      </div>
    </div>
  );
}
