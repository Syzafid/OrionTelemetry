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
  const normalizeUnits = (txt: string) =>
    txt.replace(/mV\/h\b/gi, "mV/jam").replace(/(\d+(?:\.\d+)?)h\b/g, "$1 jam");

  if (/^Critical Now\b/i.test(s)) {
    return normalizeUnits(s.replace(/^Critical Now\b/i, "Kritis sekarang"));
  }
  if (/^Stable\b/i.test(s)) {
    return normalizeUnits(s.replace(/^Stable\b/i, "Stabil").replace(/Safe\b/gi, "aman"));
  }
  if (/^Est\.\s*Critical in\b/i.test(s)) {
    return normalizeUnits(s.replace(/^Est\.\s*Critical in\b/i, "Estimasi kritis"));
  }
  if (/^Charging\b/i.test(s)) {
    return normalizeUnits(s.replace(/^Charging\b/i, "Mengisi"));
  }
  if (/^Insufficient data/i.test(s)) {
    return "Data belum cukup";
  }
  return normalizeUnits(s);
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

/**
 * Translates unit status labels to concise Indonesian operational copy.
 */
export function formatGcuiStatusLabel(
  statusLabel: string,
  vBat: number,
  critV: number,
  engineOn: boolean,
): string {
  const raw = (statusLabel || "").trim();
  if (/critical/i.test(raw)) return "Aki Kritis";
  if (/low\s*bat/i.test(raw)) return "Aki Menurun";
  if (/charg/i.test(raw)) return "Mengisi Daya";
  if (/away/i.test(raw)) return "Di Luar Gudang";
  if (/offline|sleep/i.test(raw)) return "Node Offline";
  if (/standby|ok|good|normal/i.test(raw)) return "Siaga Sehat";
  if (engineOn && vBat >= 13.2) return "Mengisi Daya";
  if (vBat < critV) return "Aki Kritis";
  if (vBat < 12.3) return "Aki Menurun";
  return raw || "Siaga Sehat";
}

export interface SparklineGeometry {
  polyline: string;
  lastX: number;
  lastY: number;
  critY: number;
  trend: "up" | "down" | "flat";
}

/**
 * Computes normalized SVG coordinates for an inline voltage sparkline including the critical line.
 */
export function buildSparklinePath(
  points: ReadonlyArray<{ v: number }>,
  width: number,
  height: number,
  critV: number,
): SparklineGeometry {
  const safeW = Math.max(16, width);
  const safeH = Math.max(12, height);
  const pad = 2.5;
  const usableH = safeH - pad * 2;
  const usableW = safeW - pad * 2;

  const valid = points.map((p) => p.v).filter((v) => Number.isFinite(v));
  const series =
    valid.length >= 2 ? valid : valid.length === 1 ? [valid[0]!, valid[0]!] : [critV, critV];

  const minV = Math.min(...series, critV) - 0.12;
  const maxV = Math.max(...series, critV) + 0.12;
  const span = Math.max(0.3, maxV - minV);

  const toY = (val: number) => {
    const ratio = (val - minV) / span;
    const rawY = pad + usableH * (1 - ratio);
    return Number(Math.min(safeH - pad, Math.max(pad, rawY)).toFixed(1));
  };

  const coords = series.map((val, idx) => {
    const x =
      series.length === 1 ? pad : Number((pad + (idx / (series.length - 1)) * usableW).toFixed(1));
    const y = toY(val);
    return { x, y };
  });

  const last = coords[coords.length - 1] ?? { x: safeW - pad, y: safeH / 2 };
  const firstVal = series[0]!;
  const lastVal = series[series.length - 1]!;
  const delta = lastVal - firstVal;
  const trend: SparklineGeometry["trend"] = delta >= 0.04 ? "up" : delta <= -0.04 ? "down" : "flat";

  return {
    polyline: coords.map((pt) => `${pt.x},${pt.y}`).join(" "),
    lastX: last.x,
    lastY: last.y,
    critY: toY(critV),
    trend,
  };
}

export interface DtcDescriptor {
  code: string;
  title: string;
  subsystem: string;
  action: string;
}

const KNOWN_DTC_MAP: Record<string, Omit<DtcDescriptor, "code">> = {
  P0102: {
    title: "Tegangan Sinyal Sensor Aliran Udara (MAF) Terlalu Rendah",
    subsystem: "Intake Udara & Sensor MAF",
    action: "Periksa soket sensor MAF, kabel harness, dan kebocoran selang intake",
  },
  P0107: {
    title: "Tekanan Absolut Manifold (MAP) Di Bawah Ambang",
    subsystem: "Intake Manifold (3A92 Speed-Density)",
    action: "Cek sensor MAP, selang vakum manifold, dan koneksi kabel ke ECU",
  },
  P0113: {
    title: "Sinyal Sensor Suhu Udara Masuk (IAT) Terlalu Tinggi",
    subsystem: "Sensor Suhu Intake (IAT)",
    action: "Periksa apakah soket sensor IAT terlepas atau kabel terputus",
  },
  P0115: {
    title: "Gangguan Sirkuit Sensor Suhu Cairan Pendingin (ECT)",
    subsystem: "Sistem Pendingin Mesin",
    action: "Ukur resistansi sensor ECT dan cek soket radiator terhadap korosi",
  },
  P0122: {
    title: "Tegangan Sensor Posisi Throttle (TPS) Rendah",
    subsystem: "Throttle Body Elektronik",
    action: "Periksa konektor throttle body dan kalibrasi ulang pembukaan pedal",
  },
  P0300: {
    title: "Terdeteksi Misfire Acak pada Silinder Mesin",
    subsystem: "Sistem Pengapian & Injeksi",
    action: "Inspeksi koil pengapian, busi, serta kualitas bahan bakar unit stok",
  },
  P0420: {
    title: "Efisiensi Konverter Katalitik Di Bawah Ambang",
    subsystem: "Sistem Emisi Gas Buang",
    action: "Lakukan pemanasan hingga suhu kerja normal dan periksa sensor O2",
  },
  P0505: {
    title: "Gangguan Sistem Kontrol Putaran Idle (ISC)",
    subsystem: "Katup Idle & Throttle",
    action: "Bersihkan area throttle body dan pastikan tidak ada udara bocor",
  },
  P0562: {
    title: "Tegangan Sistem Kelistrikan ECU Terlalu Rendah",
    subsystem: "Aki 12V & Pengisian Alternator",
    action: "Segera lakukan pengisian aki atau pemanasan mesin sebelum starter",
  },
  U0100: {
    title: "Kehilangan Komunikasi Bus CAN dengan ECU / PCM",
    subsystem: "Jaringan CAN Bus ISO 15765-4",
    action: "Cek konektor OBD-II J1962, sekering ECU, dan terminasi transceiver CAN",
  },
};

/**
 * Returns localized Indonesian diagnostics metadata and recommended technician action for an OBD-II DTC code.
 */
export function describeDtcCode(rawCode: string): DtcDescriptor {
  const code = (rawCode || "").trim().toUpperCase();
  const known = KNOWN_DTC_MAP[code];
  if (known) {
    return { code, ...known };
  }
  const prefix = code.charAt(0);
  if (prefix === "U") {
    return {
      code,
      title: `Gangguan Komunikasi Jaringan (${code})`,
      subsystem: "Jaringan CAN / ETACS",
      action: "Periksa soket OBD-II, kabel CAN-H/CAN-L, dan tegangan suplai modul",
    };
  }
  if (prefix === "B") {
    return {
      code,
      title: `Gangguan Kelistrikan Bodi & Kabin (${code})`,
      subsystem: "Modul Bodi (ETACS / BCM)",
      action: "Cek sekering kabin dan kondisi tegangan aki saat kontak ON",
    };
  }
  if (prefix === "C") {
    return {
      code,
      title: `Gangguan Sensor Sasis / ABS (${code})`,
      subsystem: "Sistem Sasis & Pengereman",
      action: "Lakukan inspeksi sensor roda dan konektor modul ABS di servis resmi",
    };
  }
  return {
    code: code || "UNKNOWN",
    title: `Gangguan Sistem Powertrain (${code || "N/A"})`,
    subsystem: "ECU Mesin & Sensor Powertrain",
    action: "Lakukan pemeriksaan kelistrikan sensor terkait oleh teknisi servis resmi",
  };
}
