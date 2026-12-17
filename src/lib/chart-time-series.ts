export type GcuiTimeRange = "15m" | "1h" | "6h" | "24h" | "all";

export const GCUI_TIME_RANGE_OPTIONS: ReadonlyArray<{ id: GcuiTimeRange; label: string }> = [
  { id: "15m", label: "15m" },
  { id: "1h", label: "1j" },
  { id: "6h", label: "6j" },
  { id: "24h", label: "24j" },
  { id: "all", label: "Semua" },
];

export const TIME_RANGE_SECONDS: Record<Exclude<GcuiTimeRange, "all">, number> = {
  "15m": 15 * 60,
  "1h": 3600,
  "6h": 6 * 3600,
  "24h": 24 * 3600,
};

const RANGE_TAIL_COUNT: Record<Exclude<GcuiTimeRange, "all">, number> = {
  "15m": 16,
  "1h": 31,
  "6h": 45,
  "24h": 64,
};

const RANGE_HUMAN_LABEL: Record<GcuiTimeRange, string> = {
  "15m": "15 menit terakhir",
  "1h": "1 jam terakhir",
  "6h": "6 jam terakhir",
  "24h": "24 jam terakhir",
  all: "Seluruh riwayat",
};

const WIB_OFFSET_SEC = 7 * 3600;

/**
 * Formats an epoch timestamp (seconds) strictly in WIB (UTC+7) without host timezone drift.
 */
export function formatWibClock(
  epochSec: number,
  options?: { showSeconds?: boolean; showDate?: boolean },
): string {
  if (!Number.isFinite(epochSec) || epochSec <= 0) {
    return "--:--";
  }
  const showSeconds = Boolean(options?.showSeconds);
  const showDate = Boolean(options?.showDate);
  const shifted = new Date(Math.round(epochSec + WIB_OFFSET_SEC) * 1000);
  const hh = String(shifted.getUTCHours()).padStart(2, "0");
  const mm = String(shifted.getUTCMinutes()).padStart(2, "0");
  const ss = String(shifted.getUTCSeconds()).padStart(2, "0");
  const timePart = showSeconds ? `${hh}:${mm}:${ss}` : `${hh}:${mm}`;
  if (!showDate) {
    return timePart;
  }
  const dd = String(shifted.getUTCDate()).padStart(2, "0");
  const mo = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  return `${dd}/${mo} ${timePart}`;
}

function formatCompactSpan(spanSec: number): string {
  const safe = Math.max(0, Math.round(spanSec));
  if (safe < 90) return `${safe} dtk`;
  if (safe < 3600) return `${Math.round(safe / 60)} mnt`;
  const hours = safe / 3600;
  if (hours < 24) {
    return Number.isInteger(hours) ? `${hours} jam` : `${hours.toFixed(1)} jam`;
  }
  const days = Math.floor(hours / 24);
  const remHours = Math.round(hours % 24);
  return remHours > 0 ? `${days} hr ${remHours} jam` : `${days} hari`;
}

/**
 * Filters a telemetry series by selected monitoring window using strict real epoch timestamps.
 * Never silently pads 15m/1h with multi-hour-old records when timestamps are sparse.
 */
export function filterSeriesByTimeRange<T extends { ts?: number }>(
  series: readonly T[],
  range: GcuiTimeRange,
): T[] {
  if (range === "all" || series.length <= 1) {
    return series.slice();
  }
  const withTs = series.filter(
    (pt) => typeof pt.ts === "number" && Number.isFinite(pt.ts) && pt.ts > 0,
  );
  if (withTs.length === series.length) {
    const firstTs = withTs[0]!.ts as number;
    const lastTs = withTs[withTs.length - 1]!.ts as number;
    if (lastTs - firstTs >= 60) {
      const cutoff = lastTs - TIME_RANGE_SECONDS[range];
      const sliced = series.filter((pt) => (pt.ts as number) >= cutoff);
      return sliced.length >= 1 ? sliced : series.slice(-1);
    }
  }
  const keepCount = RANGE_TAIL_COUNT[range];
  return series.slice(-Math.min(series.length, keepCount));
}

const TICK_STEP_CANDIDATES_SEC = [
  60, 120, 180, 300, 600, 900, 1200, 1800, 3600, 7200, 10800, 14400, 21600, 28800, 43200, 86400,
] as const;

function buildWibAlignedTicks(startTs: number, endTs: number, maxTicks: number): number[] {
  const safeMax = Math.max(2, Math.min(8, maxTicks));
  const span = Math.max(1, endTs - startTs);
  if (span < 30) {
    return [startTs, endTs];
  }

  let step: number = TICK_STEP_CANDIDATES_SEC[TICK_STEP_CANDIDATES_SEC.length - 1] ?? 86400;
  for (const candidate of TICK_STEP_CANDIDATES_SEC) {
    if (span / candidate <= safeMax - 0.35) {
      step = candidate;
      break;
    }
  }

  const startWib = startTs + WIB_OFFSET_SEC;
  const endWib = endTs + WIB_OFFSET_SEC;
  const firstAlignedWib = Math.ceil(startWib / step) * step;
  const ticks: number[] = [];

  for (let cur = firstAlignedWib; cur <= endWib; cur += step) {
    ticks.push(cur - WIB_OFFSET_SEC);
  }

  if (ticks.length < 3) {
    const count = Math.min(safeMax, Math.max(2, span >= 120 ? 4 : 3));
    const even: number[] = [];
    for (let i = 0; i < count; i++) {
      even.push(Math.round(startTs + (span * i) / (count - 1)));
    }
    return even;
  }

  return ticks.slice(0, safeMax);
}

export type EnrichedChartPoint<T> = T & {
  tooltipTime: string;
};

export interface ChartTimeSeriesModel<T extends { t: string; v: number; ts?: number }> {
  points: EnrichedChartPoint<T>[];
  useNumericAxis: boolean;
  domain: [number, number];
  ticks: number[];
  formatTick: (value: number | string) => string;
  actualSpanSec: number;
  availableSpanSec: number;
  requestedWindowSec: number | null;
  isSparseWindow: boolean;
  isWindowWiderThanData: boolean;
  windowCaption: string;
  sparseNotice: string | null;
}

/**
 * Prepares filtered points, linear WIB time-axis domain/ticks, tooltip timestamps, and honest coverage notes.
 */
export function prepareChartTimeSeries<T extends { t: string; v: number; ts?: number }>(
  series: readonly T[],
  range: GcuiTimeRange,
  options?: { maxTicks?: number; compact?: boolean },
): ChartTimeSeriesModel<T> {
  const maxTicks = options?.maxTicks ?? (options?.compact ? 4 : 6);
  const filtered = filterSeriesByTimeRange(series, range);
  const hasAllTs =
    filtered.length > 0 &&
    series.length > 0 &&
    series.every((pt) => typeof pt.ts === "number" && Number.isFinite(pt.ts) && pt.ts > 0);

  if (!hasAllTs) {
    const points: EnrichedChartPoint<T>[] = filtered.map((pt) => ({
      ...pt,
      tooltipTime: pt.t,
    }));
    const pointCount = points.length;
    return {
      points,
      useNumericAxis: false,
      domain: [0, Math.max(1, pointCount - 1)],
      ticks: [],
      formatTick: (val: number | string) => formatCompactCategoryTick(String(val), pointCount),
      actualSpanSec: 0,
      availableSpanSec: 0,
      requestedWindowSec: range === "all" ? null : TIME_RANGE_SECONDS[range],
      isSparseWindow: false,
      isWindowWiderThanData: false,
      windowCaption: `${RANGE_HUMAN_LABEL[range]} (${pointCount} titik)`,
      sparseNotice: null,
    };
  }

  const allFirstTs = series[0]!.ts as number;
  const allLastTs = series[series.length - 1]!.ts as number;
  const availableSpanSec = Math.max(0, allLastTs - allFirstTs);

  const firstPtTs = filtered[0]!.ts as number;
  const lastPtTs = filtered[filtered.length - 1]!.ts as number;
  const actualSpanSec = Math.max(0, lastPtTs - firstPtTs);
  const requestedWindowSec = range === "all" ? null : TIME_RANGE_SECONDS[range];

  let domainStart = firstPtTs;
  let domainEnd = lastPtTs;

  if (requestedWindowSec !== null) {
    const windowFloor = allLastTs - requestedWindowSec;
    if (availableSpanSec >= requestedWindowSec) {
      domainStart = Math.min(firstPtTs, windowFloor);
      domainEnd = allLastTs;
    } else if (filtered.length < 2) {
      domainStart = windowFloor;
      domainEnd = allLastTs;
    }
  }

  if (domainEnd <= domainStart) {
    domainStart = domainEnd - (requestedWindowSec ?? 300);
  }

  const domainSpanSec = domainEnd - domainStart;
  const avgIntervalSec =
    filtered.length > 1 ? actualSpanSec / Math.max(1, filtered.length - 1) : domainSpanSec;
  const showSecondsOnAxis = domainSpanSec <= 900 && avgIntervalSec < 45;
  const showDateOnAxis = domainSpanSec > 86400;
  const showSecondsTooltip = avgIntervalSec < 60 || domainSpanSec <= 3600;
  const showDateTooltip = availableSpanSec > 86400 || range === "all";

  const points: EnrichedChartPoint<T>[] = filtered.map((pt) => {
    const ptTs = pt.ts as number;
    return {
      ...pt,
      tooltipTime: `${formatWibClock(ptTs, {
        showSeconds: showSecondsTooltip,
        showDate: showDateTooltip,
      })} WIB`,
    };
  });

  const ticks = buildWibAlignedTicks(domainStart, domainEnd, maxTicks);

  const formatTick = (value: number | string): string => {
    const numeric = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(numeric)) {
      return String(value);
    }
    return formatWibClock(numeric, {
      showSeconds: showSecondsOnAxis,
      showDate: showDateOnAxis,
    });
  };

  const isSparseWindow = range !== "all" && filtered.length < 2 && series.length >= 2;
  const isWindowWiderThanData =
    range !== "all" &&
    series.length >= 2 &&
    requestedWindowSec !== null &&
    availableSpanSec > 0 &&
    availableSpanSec < requestedWindowSec * 0.7;

  const startLabel = formatWibClock(domainStart, {
    showSeconds: showSecondsOnAxis,
    showDate: showDateOnAxis,
  });
  const endLabel = formatWibClock(domainEnd, {
    showSeconds: showSecondsOnAxis,
    showDate: showDateOnAxis,
  });

  const windowCaption =
    range === "all"
      ? `Riwayat tersimpan ${formatCompactSpan(availableSpanSec)} (${startLabel} - ${endLabel} WIB, ${filtered.length} titik)`
      : `${RANGE_HUMAN_LABEL[range]} (${startLabel} - ${endLabel} WIB, ${filtered.length} titik)`;

  let sparseNotice: string | null = null;
  if (isSparseWindow) {
    sparseNotice = `Hanya ${filtered.length} sampel tercatat pada ${RANGE_HUMAN_LABEL[range]} (interval kirim node lebih panjang). Pilih 6j, 24j, atau Semua untuk melihat tren penuh.`;
  } else if (isWindowWiderThanData) {
    sparseNotice = `Riwayat tersimpan baru mencakup ${formatCompactSpan(availableSpanSec)} (${filtered.length} titik), lebih singkat dari rentang ${RANGE_HUMAN_LABEL[range]}.`;
  }

  return {
    points,
    useNumericAxis: true,
    domain: [domainStart, domainEnd],
    ticks,
    formatTick,
    actualSpanSec,
    availableSpanSec,
    requestedWindowSec,
    isSparseWindow,
    isWindowWiderThanData,
    windowCaption,
    sparseNotice,
  };
}

/**
 * Compacts categorical HH:MM:SS axis labels to HH:MM when dense so ticks never overlap.
 */
export function formatCompactCategoryTick(raw: string, pointCount: number): string {
  const trimmed = raw.trim();
  if (pointCount > 10) {
    const hms = trimmed.match(/^(\d{2}:\d{2}):\d{2}$/);
    if (hms?.[1]) {
      return hms[1];
    }
  }
  return trimmed;
}
