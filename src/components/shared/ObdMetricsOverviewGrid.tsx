import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, ChevronRight, Database, RefreshCw, Search } from "lucide-react";
import type { VehicleUnit } from "@/data/mockTelemetry";
import { useAuth } from "@/context/auth-store";
import {
  OBD_METRIC_GROUP_META,
  buildSimulatorDiagnosticsOverview,
  fetchDiagnosticsOverview,
  formatMetricValue,
  type DiagnosticMetricGroup,
  type DiagnosticMetricSummary,
  type DiagnosticOverviewFilters,
  type DiagnosticPhase,
  type DiagnosticPreset,
  type DiagnosticsOverviewResponse,
} from "@/lib/obd-metrics";
import { cn } from "@/lib/utils";

export interface ObdMetricsOverviewGridProps {
  unitId: string;
  unitLabel: string;
  dataSource: "LIVE_API" | "SIMULATOR";
  apiBase?: string | null | undefined;
  simulatorUnit?: VehicleUnit | undefined;
  initialFilters?: DiagnosticOverviewFilters | undefined;
  variant?: "gcui" | "classic" | undefined;
  onSelectMetric: (metricKey: string) => void;
  onSelectMetricWithCompare?: (metricKey: string, compareKey: string) => void;
}

function MiniSparkline({ values, colorClass }: { values: number[]; colorClass: string }) {
  if (values.length < 2) {
    return (
      <div className="h-7 w-full flex items-center" aria-hidden="true">
        <div className="h-px w-full bg-current opacity-20" />
      </div>
    );
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min;
  const pts = values
    .map((v, idx) => {
      const x = (idx / (values.length - 1)) * 100;
      const y = span < 1e-6 ? 12 : 22 - ((v - min) / span) * 20;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <svg
      viewBox="0 0 100 24"
      preserveAspectRatio="none"
      className={cn("h-7 w-full overflow-visible", colorClass)}
      aria-hidden="true"
    >
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        vectorEffect="non-scaling-stroke"
        points={pts}
      />
    </svg>
  );
}

function statusBadgeMeta(
  metric: DiagnosticMetricSummary,
  isGcui: boolean,
): { label: string; className: string; sparkClass: string } {
  if (metric.status === "ANOMALY") {
    return {
      label: `Anomali (${metric.anomaly_count})`,
      className: isGcui
        ? "border-[#C5221F]/40 bg-[#FCE8E6] text-[#B31412]"
        : "border-crimson/50 bg-crimson/15 text-crimson",
      sparkClass: isGcui ? "text-[#C5221F]" : "text-crimson",
    };
  }
  if (metric.status === "ACTIVE") {
    return {
      label: "Aktif",
      className: isGcui
        ? "border-[#137333]/35 bg-[#E6F4EA] text-[#137333]"
        : "border-emerald/40 bg-emerald/15 text-emerald",
      sparkClass: isGcui ? "text-[#1A73E8]" : "text-foreground",
    };
  }
  if (metric.status === "ZERO_STATIONARY") {
    return {
      label: "0 Stasioner",
      className: isGcui
        ? "border-[var(--gc-border)] bg-[var(--gc-surface-alt)] text-[var(--gc-ink-muted)]"
        : "border-hairline bg-secondary/60 text-muted-foreground",
      sparkClass: isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground",
    };
  }
  return {
    label: "Non-Aktif",
    className: isGcui
      ? "border-[var(--gc-border)] bg-[var(--gc-surface-alt)] text-[var(--gc-ink-muted)]"
      : "border-hairline bg-secondary/60 text-muted-foreground",
    sparkClass: isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground",
  };
}

export function ObdMetricsOverviewGrid({
  unitId,
  unitLabel,
  dataSource,
  apiBase,
  simulatorUnit,
  initialFilters,
  variant = "gcui",
  onSelectMetric,
  onSelectMetricWithCompare,
}: ObdMetricsOverviewGridProps) {
  const isGcui = variant === "gcui";
  const isLiveApi = dataSource === "LIVE_API";
  const auth = useAuth();

  const [preset, setPreset] = useState<DiagnosticPreset>(initialFilters?.preset ?? "ALL");
  const [phase, setPhase] = useState<DiagnosticPhase>(initialFilters?.phase ?? "ALL");
  const [sessionId, setSessionId] = useState<string>(initialFilters?.session_id ?? "");
  const [groupFilter, setGroupFilter] = useState<DiagnosticMetricGroup | "ALL">("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [refreshTick, setRefreshTick] = useState(0);

  const [overview, setOverview] = useState<DiagnosticsOverviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const effectiveApiBase = apiBase || auth.apiBase;

  const loadOverview = useCallback(
    async (signal?: AbortSignal) => {
      if (!isLiveApi) {
        if (!simulatorUnit) {
          setOverview(null);
          setErrorMsg("Data unit simulator tidak tersedia.");
          return;
        }
        setLoading(false);
        setErrorMsg(null);
        setOverview(
          buildSimulatorDiagnosticsOverview(simulatorUnit, {
            preset,
            phase,
            session_id: sessionId || null,
          }),
        );
        return;
      }

      if (!effectiveApiBase) {
        setOverview(null);
        setErrorMsg("Endpoint API Laravel belum dikonfigurasi.");
        return;
      }

      setLoading(true);
      setErrorMsg(null);
      const res = await fetchDiagnosticsOverview(
        effectiveApiBase,
        unitId,
        { preset, phase, session_id: sessionId || null },
        auth.getAuthHeaders(),
        signal,
      );

      if (signal?.aborted) return;
      setLoading(false);

      if (!res.ok) {
        if (res.unauthorized) {
          auth.clearSessionOnUnauthorized();
        }
        setOverview(null);
        setErrorMsg(res.message);
        return;
      }

      setOverview(res.data);
    },
    [auth, effectiveApiBase, isLiveApi, phase, preset, sessionId, simulatorUnit, unitId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadOverview(controller.signal);
    return () => controller.abort();
  }, [loadOverview, refreshTick]);

  const filteredGroups = useMemo(() => {
    const allMetrics = overview?.metrics ?? [];
    const q = searchQuery.trim().toLowerCase();

    return OBD_METRIC_GROUP_META.filter((g) => groupFilter === "ALL" || g.key === groupFilter)
      .map((g) => ({
        ...g,
        items: allMetrics.filter((m) => {
          if (m.category !== g.key) return false;
          if (!q) return true;
          return `${m.label} ${m.key} ${m.pid}`.toLowerCase().includes(q);
        }),
      }))
      .filter((g) => g.items.length > 0);
  }, [groupFilter, overview, searchQuery]);

  const totalVisibleCards = filteredGroups.reduce((acc, g) => acc + g.items.length, 0);

  const panelClass = isGcui
    ? "rounded-[2px] border border-[var(--gc-border)] bg-[var(--gc-surface)]"
    : "rounded-[2px] border border-hairline bg-card";
  const controlClass = isGcui
    ? "h-9 rounded-[2px] border border-[var(--gc-border-strong)] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--gc-focus)]"
    : "h-9 rounded-[2px] border border-input bg-background px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

  const vDelta = overview?.voltage_delta;
  const vDeltaSign = vDelta && vDelta.avg_v > 0 ? "+" : "";

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className={cn(panelClass, "p-3 space-y-3")}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span
              className={cn(
                "inline-flex items-center rounded-[2px] border px-2 py-0.5 text-xs font-semibold tracking-[0.04em]",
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
            <span
              className={cn(
                "truncate text-xs font-medium",
                isGcui ? "text-[var(--gc-ink-secondary)]" : "text-muted-foreground",
              )}
            >
              {unitLabel}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setRefreshTick((t) => t + 1)}
            disabled={loading}
            className={cn(
              controlClass,
              "inline-flex cursor-pointer items-center gap-1.5 font-medium disabled:opacity-60",
            )}
          >
            <RefreshCw
              className={cn("h-3.5 w-3.5", loading && "animate-spin")}
              aria-hidden="true"
            />
            <span>Muat Ulang</span>
          </button>
        </div>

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
              onChange={(e) => setPreset(e.target.value as DiagnosticPreset)}
              className={cn(controlClass, "w-full cursor-pointer")}
            >
              <option value="ALL">Semua</option>
              <option value="TODAY">Hari Ini</option>
              <option value="7D">7 Hari</option>
              <option value="30D">30 Hari</option>
            </select>
          </label>

          <label className="space-y-1">
            <span
              className={cn(
                "block text-xs font-medium",
                isGcui ? "text-[var(--gc-ink-secondary)]" : "text-muted-foreground",
              )}
            >
              Fase Mesin
            </span>
            <select
              aria-label="Fase Mesin"
              value={phase}
              onChange={(e) => setPhase(e.target.value as DiagnosticPhase)}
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
              onChange={(e) => setSessionId(e.target.value)}
              className={cn(controlClass, "w-full cursor-pointer")}
            >
              <option value="">Semua Sesi</option>
              {(overview?.sessions ?? []).map((s) => (
                <option key={s.session_id} value={s.session_id}>
                  {s.session_id} ({s.sample_count} sampel, puncak {s.peak_rpm} RPM)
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
              Cari Parameter
            </span>
            <div className="relative">
              <Search
                className={cn(
                  "pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2",
                  isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground",
                )}
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Cari Parameter"
                placeholder="Coolant, 0x05, MAF..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className={cn(controlClass, "w-full pl-8")}
              />
            </div>
          </label>
        </div>

        {/* Category filter chips */}
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Filter Kategori Parameter"
        >
          {(
            [
              { key: "ALL" as const, label: "Semua" },
              ...OBD_METRIC_GROUP_META.map((g) => ({ key: g.key, label: g.label })),
            ] as Array<{ key: DiagnosticMetricGroup | "ALL"; label: string }>
          ).map((chip) => {
            const active = groupFilter === chip.key;
            return (
              <button
                key={chip.key}
                type="button"
                aria-pressed={active}
                onClick={() => setGroupFilter(chip.key)}
                className={cn(
                  "min-h-[32px] cursor-pointer rounded-[2px] border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2",
                  active
                    ? isGcui
                      ? "border-[var(--gc-primary)] bg-[var(--gc-primary)] text-white focus-visible:ring-[var(--gc-focus)]"
                      : "border-foreground bg-foreground text-background focus-visible:ring-ring"
                    : isGcui
                      ? "border-[var(--gc-border-strong)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-surface-alt)] focus-visible:ring-[var(--gc-focus)]"
                      : "border-hairline bg-secondary/40 text-muted-foreground hover:text-foreground focus-visible:ring-ring",
                )}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Calibration warning banner */}
      {vDelta?.calibration_warning && (
        <div
          role="status"
          className={cn(
            "flex flex-wrap items-center justify-between gap-3 rounded-[2px] border p-3 text-xs",
            isGcui
              ? "border-[#B06000]/40 bg-[#FEF7E0] text-[#7A4200]"
              : "border-amber/50 bg-amber/10 text-amber",
          )}
        >
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p className="leading-relaxed">
              <strong>Peringatan Kalibrasi SOP C.1:</strong> Delta V_bat vs ECU_v rata-rata{" "}
              <span className="font-mono font-semibold tabular-nums">
                {vDeltaSign}
                {vDelta.avg_v.toFixed(2)} V
              </span>{" "}
              (rentang {vDelta.min_v.toFixed(2)} V s/d {vDelta.max_v.toFixed(2)} V dari{" "}
              {vDelta.sample_count} sampel mesin hidup). Lakukan kalibrasi ulang di terminal aki.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (onSelectMetricWithCompare) {
                onSelectMetricWithCompare("v_bat", "ecu_v");
              } else {
                onSelectMetric("v_bat");
              }
            }}
            className={cn(
              "min-h-[34px] shrink-0 cursor-pointer rounded-[2px] border px-3 py-1 text-xs font-semibold",
              isGcui
                ? "border-[#7A4200]/40 bg-white text-[#7A4200] hover:bg-[#FFF9EB]"
                : "border-amber/60 bg-background text-foreground hover:bg-secondary",
            )}
          >
            Periksa V_bat vs ECU_v
          </button>
        </div>
      )}

      {/* Auto-window notice */}
      {overview?.meta.auto_windowed && (
        <div
          className={cn(
            "rounded-[2px] border px-3 py-2 text-xs",
            isGcui
              ? "border-[var(--gc-border)] bg-[var(--gc-surface-alt)] text-[var(--gc-ink-secondary)]"
              : "border-hairline bg-secondary/40 text-muted-foreground",
          )}
        >
          Dataset unit ini besar (&gt; 5.000 baris). Tampilan otomatis dibatasi ke 7 hari terakhir
          dari rekaman terbaru agar pemuatan tetap cepat.
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div
              key={idx}
              className={cn(panelClass, "h-[138px] animate-pulse p-3")}
              aria-hidden="true"
            />
          ))}
        </div>
      )}

      {/* Error / Empty states */}
      {!loading && errorMsg && (
        <div
          role="alert"
          className={cn(
            "flex flex-col items-center justify-center gap-2 rounded-[2px] border p-6 text-center",
            isGcui
              ? "border-[#C5221F]/35 bg-[#FCE8E6]/60 text-[#B31412]"
              : "border-crimson/40 bg-crimson/10 text-crimson",
          )}
        >
          <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          <p className="text-xs font-medium">{errorMsg}</p>
        </div>
      )}

      {!loading && !errorMsg && (!overview || totalVisibleCards === 0) && (
        <div
          className={cn(
            "flex min-h-[180px] flex-col items-center justify-center gap-2 rounded-[2px] border p-6 text-center",
            isGcui
              ? "border-[var(--gc-border)] bg-[var(--gc-surface-alt)] text-[var(--gc-ink-secondary)]"
              : "border-hairline bg-card text-muted-foreground",
          )}
        >
          <Database className="h-5 w-5 opacity-60" aria-hidden="true" />
          <p className="text-xs font-medium">
            {isLiveApi
              ? "Tidak ada parameter yang cocok dengan filter atau belum ada data diagnostik live."
              : "Tidak ada parameter simulator yang cocok dengan pencarian Anda."}
          </p>
        </div>
      )}

      {/* Grouped 22-Metric Grid */}
      {!loading && !errorMsg && overview && totalVisibleCards > 0 && (
        <div className="space-y-5">
          {filteredGroups.map((group) => (
            <section key={group.key} className="space-y-2.5" aria-label={group.label}>
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b pb-1.5 border-current/10">
                <h3
                  className={cn(
                    "text-xs font-semibold uppercase tracking-[0.06em]",
                    isGcui ? "text-[var(--gc-ink)]" : "font-display text-foreground",
                  )}
                >
                  {group.label} ({group.items.length})
                </h3>
                <p
                  className={cn(
                    "text-xs",
                    isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground",
                  )}
                >
                  {group.description}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {group.items.map((metric) => {
                  const badge = statusBadgeMeta(metric, isGcui);
                  return (
                    <button
                      key={metric.key}
                      type="button"
                      data-testid="obd-metric-card"
                      data-metric-key={metric.key}
                      onClick={() => onSelectMetric(metric.key)}
                      className={cn(
                        panelClass,
                        "orion-interactive-card group flex w-full cursor-pointer flex-col justify-between gap-2.5 p-3 text-left focus-visible:outline-none focus-visible:ring-2",
                        isGcui
                          ? "hover:border-[var(--gc-primary)] hover:bg-[var(--gc-surface-alt)] focus-visible:ring-[var(--gc-focus)]"
                          : "hover:border-foreground/60 hover:bg-secondary/30 focus-visible:ring-ring",
                      )}
                    >
                      <div className="flex w-full items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1">
                          <span
                            className={cn(
                              "block truncate text-xs font-semibold",
                              isGcui ? "text-[var(--gc-ink)]" : "text-foreground",
                            )}
                          >
                            {metric.label}
                          </span>
                          <span
                            className={cn(
                              "inline-block rounded-[2px] border px-1.5 py-0.5 font-mono text-xs tabular-nums",
                              isGcui
                                ? "border-[var(--gc-border)] bg-[var(--gc-surface-alt)] text-[var(--gc-ink-secondary)]"
                                : "border-hairline bg-secondary/50 text-muted-foreground",
                            )}
                          >
                            {metric.pid}
                          </span>
                        </div>
                        <span
                          className={cn(
                            "shrink-0 rounded-[2px] border px-1.5 py-0.5 text-xs font-medium",
                            badge.className,
                          )}
                        >
                          {badge.label}
                        </span>
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-baseline gap-1.5 tabular-nums">
                          <span
                            className={cn(
                              "font-mono text-xl font-semibold leading-none",
                              isGcui ? "text-[var(--gc-ink)]" : "text-foreground",
                            )}
                          >
                            {formatMetricValue(metric.latest_value, metric.decimals)}
                          </span>
                          <span
                            className={cn(
                              "text-xs",
                              isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground",
                            )}
                          >
                            {metric.unit}
                          </span>
                        </div>
                        <div
                          className={cn(
                            "flex items-center justify-between text-xs tabular-nums",
                            isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground",
                          )}
                        >
                          <span>Min {formatMetricValue(metric.min, metric.decimals)}</span>
                          <span>Maks {formatMetricValue(metric.max, metric.decimals)}</span>
                        </div>
                      </div>

                      <MiniSparkline values={metric.sparkline} colorClass={badge.sparkClass} />

                      <div
                        className={cn(
                          "flex items-center justify-between border-t pt-2 text-xs font-medium border-current/10",
                          isGcui ? "text-[var(--gc-primary)]" : "text-foreground",
                        )}
                      >
                        <span>Lihat Detail &amp; Log</span>
                        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
