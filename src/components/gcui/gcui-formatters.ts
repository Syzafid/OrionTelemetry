export {
  buildSparklinePath,
  describeDtcCode,
  formatDurationId as formatGcuiDuration,
  formatPredictionStatusId as formatGcuiPredictionStatus,
  formatRssiSafe as formatGcuiRssi,
  formatUnitStatusLabel as formatGcuiStatusLabel,
  resolveUnitVoltageSeries,
  type DtcDescriptor,
  type ResolvedVoltagePoint,
  type ResolvedVoltageSeries,
  type SparklineGeometry,
} from "@/lib/telemetry-formatters";

export {
  filterSeriesByTimeRange,
  GCUI_TIME_RANGE_OPTIONS,
  prepareChartTimeSeries,
  type ChartTimeSeriesModel,
  type EnrichedChartPoint,
  type GcuiTimeRange,
} from "@/lib/chart-time-series";

/**
 * Computes Y-axis bounds guaranteeing the critical threshold (e.g. 11.80V) always stays inside the plot.
 */
export function computeVoltageChartDomain(
  series: ReadonlyArray<{ v: number }>,
  critV: number = 11.8,
): [number, number] {
  const safeCrit = Number.isFinite(critV) ? critV : 11.8;
  const values = series.map((p) => p.v).filter((v) => Number.isFinite(v));
  const minVal = values.length > 0 ? Math.min(...values, safeCrit) : safeCrit;
  const maxVal = values.length > 0 ? Math.max(...values, safeCrit) : safeCrit;
  const low = Number((minVal - 0.25).toFixed(1));
  const high = Number((maxVal + 0.25).toFixed(1));
  if (high - low < 0.6) {
    return [Number((low - 0.2).toFixed(1)), Number((high + 0.2).toFixed(1))];
  }
  return [low, high];
}

/**
 * Formats a concise human-readable age label since the latest telemetry sync timestamp.
 */
export function formatSyncRelativeLabel(
  lastSyncTime: string | null,
  lastSyncUpdatedMs: number | null,
  nowMs: number,
): string {
  if (lastSyncUpdatedMs !== null && Number.isFinite(lastSyncUpdatedMs)) {
    const diffSec = Math.max(0, Math.floor((nowMs - lastSyncUpdatedMs) / 1000));
    if (diffSec < 4) return "Baru saja";
    if (diffSec < 60) return `${diffSec} dtk lalu`;
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `${mins} mnt lalu`;
  }
  return lastSyncTime ?? "Siaga";
}
