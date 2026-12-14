export type GcuiTimeRange = "15m" | "1h" | "6h" | "24h" | "all";

export const GCUI_TIME_RANGE_OPTIONS: ReadonlyArray<{ id: GcuiTimeRange; label: string }> = [
  { id: "15m", label: "15m" },
  { id: "1h", label: "1j" },
  { id: "6h", label: "6j" },
  { id: "24h", label: "24j" },
  { id: "all", label: "Semua" },
];

/**
 * Translates battery-analytics prediction status strings into consistent Indonesian operational copy.
 */
export function formatGcuiPredictionStatus(statusText: string): string {
  const s = (statusText || "").trim();
  if (!s) return "Memantau tegangan";
  if (/^Critical Now\b/i.test(s)) {
    return s
      .replace(/^Critical Now\b/i, "Kritis sekarang")
      .replace(/(\d+(?:\.\d+)?)h\b/g, "$1 jam");
  }
  if (/^Stable\b/i.test(s)) {
    return s
      .replace(/^Stable\b/i, "Stabil")
      .replace(/Safe\b/gi, "aman")
      .replace(/(\d+(?:\.\d+)?)h\b/g, "$1 jam");
  }
  if (/^Est\.\s*Critical in\b/i.test(s)) {
    return s
      .replace(/^Est\.\s*Critical in\b/i, "Estimasi kritis")
      .replace(/(\d+(?:\.\d+)?)h\b/g, "$1 jam");
  }
  if (/^Charging\b/i.test(s)) {
    return s.replace(/^Charging\b/i, "Mengisi").replace(/mV\/h\b/gi, "mV/jam");
  }
  if (/^Insufficient data/i.test(s)) {
    return "Data belum cukup";
  }
  return s.replace(/mV\/h\b/gi, "mV/jam").replace(/(\d+(?:\.\d+)?)h\b/g, "$1 jam");
}

/**
 * Sanitizes sentinel Wi-Fi RSSI values (e.g. -127 dBm when radio is off) into readable Indonesian labels.
 */
export function formatGcuiRssi(
  rssi: number | null | undefined,
  isOnline: boolean,
): { value: string; note: string } {
  if (typeof rssi !== "number" || !Number.isFinite(rssi) || rssi <= -120 || rssi === 0) {
    return {
      value: "-- dBm",
      note: isOnline ? "Menunggu bacaan RSSI" : "Offline / Deep Sleep",
    };
  }
  return {
    value: `${rssi} dBm`,
    note: isOnline ? "Terhubung" : "Sinyal terakhir",
  };
}

/**
 * Expands compact trip durations ("5d", "51m 26d", "1j 45m") into unambiguous Indonesian units.
 */
export function formatGcuiDuration(raw: string | null | undefined): string {
  if (!raw || raw === "--") return "--";
  return raw
    .replace(/(\d+)j\b/g, "$1 jam")
    .replace(/(\d+)m\b/g, "$1 mnt")
    .replace(/(\d+)d\b/g, "$1 dtk");
}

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

const RANGE_SECONDS: Record<Exclude<GcuiTimeRange, "all">, number> = {
  "15m": 15 * 60,
  "1h": 3600,
  "6h": 6 * 3600,
  "24h": 24 * 3600,
};

const RANGE_TAIL_COUNT: Record<Exclude<GcuiTimeRange, "all">, number> = {
  "15m": 8,
  "1h": 16,
  "6h": 32,
  "24h": 64,
};

/**
 * Filters a telemetry series by selected cloud monitoring window using real epoch timestamps when spanning >= 60s.
 */
export function filterSeriesByTimeRange<T extends { ts?: number }>(
  series: readonly T[],
  range: GcuiTimeRange,
): T[] {
  if (range === "all" || series.length <= 2) {
    return series.slice();
  }
  const withTs = series.filter(
    (pt) => typeof pt.ts === "number" && Number.isFinite(pt.ts) && pt.ts > 0,
  );
  if (withTs.length === series.length) {
    const firstTs = withTs[0]!.ts as number;
    const lastTs = withTs[withTs.length - 1]!.ts as number;
    if (lastTs - firstTs >= 60) {
      const cutoff = lastTs - RANGE_SECONDS[range];
      const sliced = series.filter((pt) => (pt.ts as number) >= cutoff);
      return sliced.length >= 2 ? sliced : series.slice(-Math.min(series.length, 4));
    }
  }
  const keepCount = RANGE_TAIL_COUNT[range];
  return series.slice(-Math.min(series.length, keepCount));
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
