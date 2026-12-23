import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, ArrowLeft, Download, Info, RefreshCw, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import type { VehicleUnit } from "@/data/mockTelemetry";
import { useAuth } from "@/context/auth-store";
import {
  OBD_METRIC_GROUP_META,
  OBD_METRIC_REGISTRY,
  buildSimulatorMetricDetail,
  downloadDiagnosticMetricCsv,
  fetchDiagnosticMetricDetail,
  formatMetricValue,
  type DiagnosticMetricDetailFilters,
  type DiagnosticMetricDetailResponse,
  type DiagnosticMetricRegistryItem,
  type DiagnosticPhase,
  type DiagnosticPreset,
} from "@/lib/obd-metrics";
import { ObdMetricDetailChart } from "@/components/shared/ObdMetricDetailChart";
import { cn } from "@/lib/utils";

export interface ObdMetricLogSectionContext {
  detail: DiagnosticMetricDetailResponse;
  filters: DiagnosticMetricDetailFilters;
  selectedLogId: number | null;
  onSelectLogId: (id: number | null) => void;
  onChangeLogQuery: (patch: Partial<DiagnosticMetricDetailFilters>) => void;
}

export interface ObdMetricDetailViewProps {
  unitId: string;
  unitLabel: string;
  metricKey: string;
  compareKey?: string | null | undefined;
  availableMetrics?: DiagnosticMetricRegistryItem[] | undefined;
  dataSource: "LIVE_API" | "SIMULATOR";
  apiBase?: string | null | undefined;
  simulatorUnit?: VehicleUnit | undefined;
  variant?: "gcui" | "classic" | undefined;
  onBack: () => void;
  onChangeMetric: (nextMetricKey: string, nextCompareKey?: string | null) => void;
  onChangeCompare?: (nextCompareKey: string | null) => void;
  renderLogSection?: (ctx: ObdMetricLogSectionContext) => ReactNode;
}

export function ObdMetricDetailView({
  unitId,
  unitLabel,
  metricKey,
  compareKey = null,
  availableMetrics,
  dataSource,
  apiBase,
  simulatorUnit,
  variant = "gcui",
  onBack,
  onChangeMetric,
  onChangeCompare,
  renderLogSection,
}: ObdMetricDetailViewProps) {
  const isGcui = variant === "gcui";
  const isLiveApi = dataSource === "LIVE_API";
  const auth = useAuth();
  const effectiveApiBase = apiBase || auth.apiBase;

  const catalog = useMemo(
    () =>
      availableMetrics && availableMetrics.length > 0 ? availableMetrics : OBD_METRIC_REGISTRY,
    [availableMetrics],
  );

  const [preset, setPreset] = useState<DiagnosticPreset>("ALL");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [phase, setPhase] = useState<DiagnosticPhase>("ALL");
  const [sessionId, setSessionId] = useState("");
  const [minValDraft, setMinValDraft] = useState("");
  const [maxValDraft, setMaxValDraft] = useState("");
  const [appliedMinVal, setAppliedMinVal] = useState<number | null>(null);
  const [appliedMaxVal, setAppliedMaxVal] = useState<number | null>(null);
  const [anomalyOnly, setAnomalyOnly] = useState(false);
  const [localCompare, setLocalCompare] = useState<string>(compareKey ?? "");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState<25 | 50 | 100>(25);
  const [selectedLogId, setSelectedLogId] = useState<number | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const [detail, setDetail] = useState<DiagnosticMetricDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [downloadingCsv, setDownloadingCsv] = useState(false);

  useEffect(() => {
    setLocalCompare(compareKey ?? "");
  }, [compareKey]);

  const activeFilters: DiagnosticMetricDetailFilters = useMemo(
    () => ({
      preset,
      ...(preset === "CUSTOM" && fromDate ? { from: fromDate } : {}),
      ...(preset === "CUSTOM" && toDate ? { to: toDate } : {}),
      phase,
      session_id: sessionId || null,
      min_val: appliedMinVal,
      max_val: appliedMaxVal,
      anomaly_only: anomalyOnly,
      compare: localCompare || null,
      search,
      sort,
      page,
      per_page: perPage,
      max_points: 400,
    }),
    [
      anomalyOnly,
      appliedMaxVal,
      appliedMinVal,
      fromDate,
      localCompare,
      page,
      perPage,
      phase,
      preset,
      search,
      sessionId,
      sort,
      toDate,
    ],
  );

  const loadDetail = useCallback(
    async (signal?: AbortSignal) => {
      if (!isLiveApi) {
        if (!simulatorUnit) {
          setDetail(null);
          setErrorMsg("Data unit simulator tidak tersedia.");
          return;
        }
        setLoading(false);
        setErrorMsg(null);
        setDetail(buildSimulatorMetricDetail(simulatorUnit, metricKey, activeFilters));
        return;
      }

      if (!effectiveApiBase) {
        setDetail(null);
        setErrorMsg("Endpoint API Laravel belum dikonfigurasi.");
        return;
      }

      setLoading(true);
      setErrorMsg(null);
      const res = await fetchDiagnosticMetricDetail(
        effectiveApiBase,
        unitId,
        metricKey,
        activeFilters,
        auth.getAuthHeaders(),
        signal,
      );

      if (signal?.aborted) return;
      setLoading(false);

      if (!res.ok) {
        if (res.unauthorized) {
          auth.clearSessionOnUnauthorized();
        }
        setDetail(null);
        setErrorMsg(res.message);
        return;
      }

      setDetail(res.data);
    },
    [activeFilters, auth, effectiveApiBase, isLiveApi, metricKey, simulatorUnit, unitId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadDetail(controller.signal);
    return () => controller.abort();
  }, [loadDetail, refreshTick]);

  const applyRangeDraft = () => {
    const parsedMin = minValDraft.trim() !== "" ? Number(minValDraft) : null;
    const parsedMax = maxValDraft.trim() !== "" ? Number(maxValDraft) : null;
    setAppliedMinVal(parsedMin !== null && Number.isFinite(parsedMin) ? parsedMin : null);
    setAppliedMaxVal(parsedMax !== null && Number.isFinite(parsedMax) ? parsedMax : null);
    setPage(1);
  };

  const resetFilters = () => {
    setPreset("ALL");
    setFromDate("");
    setToDate("");
    setPhase("ALL");
    setSessionId("");
    setMinValDraft("");
    setMaxValDraft("");
    setAppliedMinVal(null);
    setAppliedMaxVal(null);
    setAnomalyOnly(false);
    setSearch("");
    setSort("desc");
    setPage(1);
    setSelectedLogId(null);
  };

  const handleCompareChange = (next: string) => {
    setLocalCompare(next);
    setPage(1);
    onChangeCompare?.(next || null);
  };

  const handleChangeLogQuery = (patch: Partial<DiagnosticMetricDetailFilters>) => {
    if (patch.search !== undefined) {
      setSearch(patch.search);
      setPage(1);
    }
    if (patch.sort !== undefined) {
      setSort(patch.sort);
      setPage(1);
    }
    if (patch.per_page !== undefined) {
      setPerPage(patch.per_page);
      setPage(1);
    }
    if (patch.page !== undefined) {
      setPage(patch.page);
    }
  };

  const handleDownloadCsv = async () => {
    if (!isLiveApi) {
      toast.info("Unduh CSV server hanya tersedia pada mode LIVE_API (Laravel).");
      return;
    }
    if (!effectiveApiBase) {
      toast.error("Endpoint API Laravel belum dikonfigurasi.");
      return;
    }
    setDownloadingCsv(true);
    try {
      const res = await downloadDiagnosticMetricCsv(
        effectiveApiBase,
        unitId,
        metricKey,
        activeFilters,
        auth.getAuthHeaders(),
      );
      if (res.ok) {
        toast.success(`CSV ${metricKey} berhasil diunduh.`);
      } else {
        if (res.unauthorized) auth.clearSessionOnUnauthorized();
        toast.error(res.message);
      }
    } finally {
      setDownloadingCsv(false);
    }
  };

  const activeMetric =
    detail?.metric ?? catalog.find((m) => m.key === metricKey) ?? OBD_METRIC_REGISTRY[0]!;

  const suggestedCompareItems = useMemo(
    () =>
      activeMetric.suggested_compares
        .filter((k) => k !== metricKey)
        .map((k) => catalog.find((m) => m.key === k))
        .filter((m): m is DiagnosticMetricRegistryItem => Boolean(m)),
    [activeMetric.suggested_compares, catalog, metricKey],
  );

  const otherCompareItems = useMemo(() => {
    const suggestedSet = new Set(suggestedCompareItems.map((m) => m.key));
    return catalog.filter((m) => m.key !== metricKey && !suggestedSet.has(m.key));
  }, [catalog, metricKey, suggestedCompareItems]);

  const panelClass = isGcui
    ? "rounded-[2px] border border-[var(--gc-border)] bg-[var(--gc-surface)]"
    : "rounded-[2px] border border-hairline bg-card";
  const controlClass = isGcui
    ? "h-9 rounded-[2px] border border-[var(--gc-border-strong)] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--gc-focus)]"
    : "h-9 rounded-[2px] border border-input bg-background px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

  const stats = detail?.stats;
  const vDelta = stats?.voltage_delta;
  const vDeltaSign = vDelta && vDelta.avg_v > 0 ? "+" : "";
  const showZeroBanner =
    stats && (stats.status === "ZERO_OR_UNSUPPORTED" || stats.status === "ZERO_STATIONARY");

  return (
    <div className="space-y-4">
      {/* Header Navigation */}
      <div className={cn(panelClass, "p-3 flex flex-wrap items-center justify-between gap-3")}>
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className={cn(
              controlClass,
              "inline-flex shrink-0 cursor-pointer items-center gap-1.5 font-medium",
            )}
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Kembali ke Semua Parameter</span>
          </button>

          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                className={cn(
                  "text-sm font-semibold",
                  isGcui ? "text-[var(--gc-ink)]" : "font-display text-foreground",
                )}
              >
                {activeMetric.label}
              </h2>
              <span
                className={cn(
                  "rounded-[2px] border px-1.5 py-0.5 font-mono text-xs tabular-nums",
                  isGcui
                    ? "border-[var(--gc-border)] bg-[var(--gc-surface-alt)] text-[var(--gc-ink-secondary)]"
                    : "border-hairline bg-secondary/60 text-muted-foreground",
                )}
              >
                {activeMetric.pid}
              </span>
              <span
                className={cn(
                  "rounded-[2px] border px-1.5 py-0.5 text-xs",
                  isGcui
                    ? "border-[var(--gc-border)] bg-[var(--gc-surface-alt)] text-[var(--gc-ink-secondary)]"
                    : "border-hairline bg-secondary/60 text-muted-foreground",
                )}
              >
                {activeMetric.category_label}
              </span>
              <span
                className={cn(
                  "rounded-[2px] border px-2 py-0.5 text-xs font-semibold",
                  isLiveApi
                    ? isGcui
                      ? "border-[#137333]/35 bg-[#E6F4EA] text-[#137333]"
                      : "border-emerald/40 bg-emerald/15 text-emerald"
                    : isGcui
                      ? "border-[#B06000]/35 bg-[#FEF7E0] text-[#B06000]"
                      : "border-amber/40 bg-amber/15 text-amber",
                )}
              >
                {isLiveApi ? "DATA LIVE MYSQL" : "MODE SIMULATOR"}
              </span>
            </div>
            <p
              className={cn(
                "truncate text-xs",
                isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground",
              )}
            >
              {unitLabel}
            </p>
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs">
          <span
            className={cn(
              "shrink-0 font-medium",
              isGcui ? "text-[var(--gc-ink-secondary)]" : "text-muted-foreground",
            )}
          >
            Pindah Parameter Cepat
          </span>
          <select
            aria-label="Pindah Parameter Cepat"
            value={metricKey}
            onChange={(e) => {
              setPage(1);
              setSelectedLogId(null);
              onChangeMetric(e.target.value, null);
            }}
            className={cn(controlClass, "min-w-[190px] cursor-pointer")}
          >
            {OBD_METRIC_GROUP_META.map((grp) => (
              <optgroup key={grp.key} label={grp.label}>
                {catalog
                  .filter((m) => m.category === grp.key)
                  .map((m) => (
                    <option key={m.key} value={m.key}>
                      {m.label} ({m.pid})
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>
      </div>

      {/* 5 Focused Stat Cards */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
        <div className={cn(panelClass, "p-3 space-y-1")}>
          <span
            className={cn(
              "block text-xs",
              isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground",
            )}
          >
            Nilai Terakhir
          </span>
          <div className="font-mono text-lg font-semibold tabular-nums">
            {formatMetricValue(stats?.latest, activeMetric.decimals)}{" "}
            <span className="text-xs font-normal opacity-75">{activeMetric.unit}</span>
          </div>
          <span
            className={cn(
              "block truncate text-xs tabular-nums",
              isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground",
            )}
          >
            {stats?.latest_at ? `${stats.latest_at} WIB` : "-"}
          </span>
        </div>

        <div className={cn(panelClass, "p-3 space-y-1")}>
          <span
            className={cn(
              "block text-xs",
              isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground",
            )}
          >
            Minimum
          </span>
          <div className="font-mono text-lg font-semibold tabular-nums">
            {formatMetricValue(stats?.min, activeMetric.decimals)}{" "}
            <span className="text-xs font-normal opacity-75">{activeMetric.unit}</span>
          </div>
        </div>

        <div className={cn(panelClass, "p-3 space-y-1")}>
          <span
            className={cn(
              "block text-xs",
              isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground",
            )}
          >
            Rata-rata
          </span>
          <div className="font-mono text-lg font-semibold tabular-nums">
            {formatMetricValue(stats?.avg, activeMetric.decimals)}{" "}
            <span className="text-xs font-normal opacity-75">{activeMetric.unit}</span>
          </div>
        </div>

        <div className={cn(panelClass, "p-3 space-y-1")}>
          <span
            className={cn(
              "block text-xs",
              isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground",
            )}
          >
            Maksimum
          </span>
          <div className="font-mono text-lg font-semibold tabular-nums">
            {formatMetricValue(stats?.max, activeMetric.decimals)}{" "}
            <span className="text-xs font-normal opacity-75">{activeMetric.unit}</span>
          </div>
          <span
            className={cn(
              "block text-xs tabular-nums",
              isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground",
            )}
          >
            P95: {formatMetricValue(stats?.p95, activeMetric.decimals)} {activeMetric.unit}
          </span>
        </div>

        <div className={cn(panelClass, "p-3 space-y-1 col-span-2 sm:col-span-1")}>
          <span
            className={cn(
              "block text-xs",
              isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground",
            )}
          >
            Anomali / Sampel
          </span>
          <div
            className={cn(
              "font-mono text-lg font-semibold tabular-nums",
              (stats?.anomaly_count ?? 0) > 0 ? (isGcui ? "text-[#C5221F]" : "text-crimson") : "",
            )}
          >
            {stats?.anomaly_count ?? 0} / {stats?.sample_count ?? 0}
          </div>
        </div>
      </div>

      {/* Contextual Voltage Calibration Banner */}
      {vDelta?.calibration_warning && (
        <div
          role="status"
          className={cn(
            "flex items-start gap-2 rounded-[2px] border p-3 text-xs",
            isGcui
              ? "border-[#B06000]/40 bg-[#FEF7E0] text-[#7A4200]"
              : "border-amber/50 bg-amber/10 text-amber",
          )}
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="leading-relaxed">
            <strong>Peringatan Kalibrasi SOP C.1:</strong> Selisih V_bat vs ECU_v rata-rata{" "}
            <span className="font-mono font-semibold tabular-nums">
              {vDeltaSign}
              {vDelta.avg_v.toFixed(2)} V
            </span>{" "}
            (min {vDelta.min_v.toFixed(2)} V, maks {vDelta.max_v.toFixed(2)} V dari{" "}
            {vDelta.sample_count} sampel mesin hidup). Lakukan kalibrasi ulang langsung di terminal
            aki mobil.
          </p>
        </div>
      )}

      {/* Honest Zero/Unsupported Banner */}
      {showZeroBanner && (
        <div
          role="status"
          className={cn(
            "flex flex-wrap items-center justify-between gap-3 rounded-[2px] border p-3 text-xs",
            isGcui
              ? "border-[var(--gc-border-strong)] bg-[var(--gc-surface-alt)] text-[var(--gc-ink)]"
              : "border-hairline bg-secondary/40 text-foreground",
          )}
        >
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <Info className="mt-0.5 h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
            <p className="leading-relaxed">
              {activeMetric.zero_hint ?? "Parameter ini bernilai 0 pada rentang data yang dipilih."}
            </p>
          </div>
          {suggestedCompareItems.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {suggestedCompareItems.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onChangeMetric(item.key, null)}
                  className={cn(controlClass, "h-8 cursor-pointer px-2.5 font-medium")}
                >
                  Lihat {item.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Full Filter Toolbar */}
      <div className={cn(panelClass, "p-3 space-y-3")}>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1">
            <span
              className={cn(
                "block text-xs font-medium",
                isGcui ? "text-[var(--gc-ink-secondary)]" : "text-muted-foreground",
              )}
            >
              Preset Waktu
            </span>
            <select
              aria-label="Preset Waktu"
              value={preset}
              onChange={(e) => {
                setPreset(e.target.value as DiagnosticPreset);
                setPage(1);
              }}
              className={cn(controlClass, "w-full cursor-pointer")}
            >
              <option value="ALL">Semua</option>
              <option value="TODAY">Hari Ini</option>
              <option value="7D">7 Hari</option>
              <option value="30D">30 Hari</option>
              <option value="CUSTOM">Custom</option>
            </select>
          </label>

          <label className="space-y-1">
            <span
              className={cn(
                "block text-xs font-medium",
                isGcui ? "text-[var(--gc-ink-secondary)]" : "text-muted-foreground",
              )}
            >
              Fase
            </span>
            <select
              aria-label="Fase"
              value={phase}
              onChange={(e) => {
                setPhase(e.target.value as DiagnosticPhase);
                setPage(1);
              }}
              className={cn(controlClass, "w-full cursor-pointer")}
            >
              <option value="ALL">Semua</option>
              <option value="ENGINE_ON">Mesin Hidup</option>
              <option value="STANDBY">Standby</option>
              <option value="DTC_ONLY">Ada DTC</option>
            </select>
          </label>

          <label className="space-y-1">
            <span
              className={cn(
                "block text-xs font-medium",
                isGcui ? "text-[var(--gc-ink-secondary)]" : "text-muted-foreground",
              )}
            >
              Sesi Mesin Hidup
            </span>
            <select
              aria-label="Sesi Mesin Hidup"
              value={sessionId}
              onChange={(e) => {
                setSessionId(e.target.value);
                setPage(1);
              }}
              className={cn(controlClass, "w-full cursor-pointer")}
            >
              <option value="">Semua Sesi</option>
              {(detail?.sessions ?? []).map((s) => (
                <option key={s.session_id} value={s.session_id}>
                  {s.session_id} ({s.sample_count} sampel)
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span
              className={cn(
                "block text-xs font-medium",
                isGcui ? "text-[var(--gc-ink-secondary)]" : "text-muted-foreground",
              )}
            >
              + Bandingkan dengan...
            </span>
            <select
              aria-label="Bandingkan dengan"
              value={localCompare}
              onChange={(e) => handleCompareChange(e.target.value)}
              className={cn(controlClass, "w-full cursor-pointer")}
            >
              <option value="">Tanpa Pembanding</option>
              {suggestedCompareItems.length > 0 && (
                <optgroup label="Rekomendasi Pasangan">
                  {suggestedCompareItems.map((m) => (
                    <option key={m.key} value={m.key}>
                      {m.label} ({m.pid})
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="Parameter Lainnya">
                {otherCompareItems.map((m) => (
                  <option key={m.key} value={m.key}>
                    {m.label} ({m.pid})
                  </option>
                ))}
              </optgroup>
            </select>
          </label>
        </div>

        {preset === "CUSTOM" && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="block text-xs font-medium">Dari Tanggal</span>
              <input
                type="date"
                aria-label="Dari Tanggal"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setPage(1);
                }}
                className={cn(controlClass, "w-full")}
              />
            </label>
            <label className="space-y-1">
              <span className="block text-xs font-medium">Sampai Tanggal</span>
              <input
                type="date"
                aria-label="Sampai Tanggal"
                value={toDate}
                onChange={(e) => {
                  setToDate(e.target.value);
                  setPage(1);
                }}
                className={cn(controlClass, "w-full")}
              />
            </label>
          </div>
        )}

        <div className="flex flex-wrap items-end justify-between gap-2.5 border-t pt-2.5 border-current/10">
          <div className="flex flex-wrap items-end gap-2">
            <label className="space-y-1">
              <span className="block text-xs font-medium">Nilai Min</span>
              <input
                type="number"
                step="any"
                aria-label="Nilai Min"
                value={minValDraft}
                onChange={(e) => setMinValDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") applyRangeDraft();
                }}
                className={cn(controlClass, "w-[110px] font-mono tabular-nums")}
              />
            </label>
            <label className="space-y-1">
              <span className="block text-xs font-medium">Nilai Maks</span>
              <input
                type="number"
                step="any"
                aria-label="Nilai Maks"
                value={maxValDraft}
                onChange={(e) => setMaxValDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") applyRangeDraft();
                }}
                className={cn(controlClass, "w-[110px] font-mono tabular-nums")}
              />
            </label>
            <button
              type="button"
              onClick={applyRangeDraft}
              className={cn(
                "h-9 cursor-pointer rounded-[2px] border px-3 text-xs font-semibold",
                isGcui
                  ? "border-[var(--gc-primary)] bg-[var(--gc-primary)] text-white"
                  : "border-foreground bg-foreground text-background",
              )}
            >
              Terapkan Filter
            </button>

            <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-[2px] border px-2.5 text-xs font-medium border-current/20">
              <input
                type="checkbox"
                checked={anomalyOnly}
                onChange={(e) => {
                  setAnomalyOnly(e.target.checked);
                  setPage(1);
                }}
                className="h-3.5 w-3.5"
              />
              <span>Hanya Anomali</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={resetFilters}
              className={cn(controlClass, "inline-flex cursor-pointer items-center gap-1.5")}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset Filter</span>
            </button>
            <button
              type="button"
              onClick={() => setRefreshTick((t) => t + 1)}
              disabled={loading}
              className={cn(
                controlClass,
                "inline-flex cursor-pointer items-center gap-1.5 disabled:opacity-60",
              )}
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", loading && "animate-spin")}
                aria-hidden="true"
              />
              <span>Muat Ulang</span>
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadCsv()}
              disabled={downloadingCsv}
              className={cn(
                controlClass,
                "inline-flex cursor-pointer items-center gap-1.5 font-medium disabled:opacity-60",
              )}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{downloadingCsv ? "Mengunduh..." : "Unduh CSV"}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Loading / Error */}
      {loading && (
        <div className={cn(panelClass, "h-[320px] animate-pulse p-4")} aria-hidden="true" />
      )}

      {!loading && errorMsg && (
        <div
          role="alert"
          className={cn(
            "flex items-center justify-center gap-2 rounded-[2px] border p-6 text-xs font-medium",
            isGcui
              ? "border-[#C5221F]/35 bg-[#FCE8E6]/60 text-[#B31412]"
              : "border-crimson/40 bg-crimson/10 text-crimson",
          )}
        >
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Main Chart */}
      {!loading && !errorMsg && detail && (
        <>
          <ObdMetricDetailChart
            detail={detail}
            isLiveApi={isLiveApi}
            variant={variant}
            selectedLogId={selectedLogId}
            onSelectPoint={(pt) => setSelectedLogId(pt.id)}
          />

          {renderLogSection &&
            renderLogSection({
              detail,
              filters: activeFilters,
              selectedLogId,
              onSelectLogId: setSelectedLogId,
              onChangeLogQuery: handleChangeLogQuery,
            })}
        </>
      )}
    </div>
  );
}
