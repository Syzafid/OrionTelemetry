/**
 * Shared pure telemetry presenters and mini-geometry helpers used across
 * Classic HMI (`/dashboard`) and Google Cloud Console UI (`/gcui/dashboard`).
 */

/** Translates battery-analytics prediction status strings into consistent Indonesian copy. */
export function formatPredictionStatusId(statusText: string): string {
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

/** Sanitizes sentinel Wi-Fi RSSI values (e.g. -127 dBm when radio is off) into readable Indonesian labels. */
export function formatRssiSafe(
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

/** Computes rounded average RSSI strictly across units with valid non-sentinel RSSI values. */
export function computeAvgValidRssi(
  units: ReadonlyArray<{ telemetry?: { rssi?: number | null } | null }>,
): number | null {
  const valid = units
    .map((u) => u.telemetry?.rssi)
    .filter((r): r is number => typeof r === "number" && Number.isFinite(r) && r > -120 && r !== 0);
  if (valid.length === 0) return null;
  return Math.round(valid.reduce((acc, r) => acc + r, 0) / valid.length);
}

/** Expands compact trip durations ("5d", "51m 26d", "1j 45m") into unambiguous Indonesian units. */
export function formatDurationId(raw: string | null | undefined): string {
  if (!raw || raw === "--") return "--";
  return raw
    .replace(/(\d+)j\b/g, "$1 jam")
    .replace(/(\d+)m\b/g, "$1 mnt")
    .replace(/(\d+)d\b/g, "$1 dtk");
}

/** Translates unit status labels to concise Indonesian operational copy. */
export function formatUnitStatusLabel(
  statusLabel: string,
  vBat: number,
  critV: number,
  engineOn: boolean,
): string {
  const raw = (statusLabel || "").trim();
  if (/critical/i.test(raw)) return "Aki Kritis";
  if (/low\s*bat/i.test(raw)) return "Aki Menurun";
  if (/engine\s*warm-?up/i.test(raw) || /warm-?up.*active/i.test(raw)) {
    return "Pemanasan Mesin Aktif";
  }
  if (/charg/i.test(raw)) return "Mengisi Daya";
  if (/out\s*of\s*yard|away/i.test(raw)) return "Di Luar Gudang";
  if (/standby|ok|good|normal/i.test(raw)) return "Siaga Sehat";
  if (/offline|sleep/i.test(raw)) return "Node Offline";
  if (engineOn && vBat >= 13.2) return "Mengisi Daya";
  if (vBat < critV) return "Aki Kritis";
  if (vBat < 12.3) return "Aki Menurun";
  return raw || "Siaga Sehat";
}

/**
 * Automatic hardware warmup detection unified across backend state machine,
 * GCUI, and Classic HMI (triggered by ignition ON, RPM > 0, or alternator >= 13.50V).
 */
export function isUnitWarmingUp(
  unit: {
    state?: string | null;
    telemetry: { engine_on: boolean; rpm: number; v_bat: number };
  },
  altVerifyV = 13.5,
): boolean {
  return Boolean(
    unit.telemetry.engine_on ||
    unit.telemetry.rpm > 0 ||
    unit.telemetry.v_bat >= altVerifyV ||
    unit.state === "WARMUP",
  );
}

/** Formats seconds cleanly as MM:SS for warmup countdown & session duration tables. */
export function formatWarmupMmSs(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export interface ParsedWarmupSessionRow {
  id: string;
  unit_id: string;
  bay: string;
  model: string;
  timestamp: string;
  rawTimestamp?: string;
  durationSec: number | null;
  peakV: number | null;
  sopStatus: "PASS" | "INCOMPLETE" | "STARTED";
  note?: string;
}

/**
 * Parses automatic server `WARMUP_STARTED` and `WARMUP_COMPLETED` events from `system_events`
 * into structured session rows without fabricated dummy data.
 */
export function parseWarmupAuditEvent(
  ev: {
    id: number | string;
    unit_id: string;
    event_type: string;
    message: string;
    created_at: string;
  },
  unit?: { bay?: string; model?: string } | null,
): ParsedWarmupSessionRow | null {
  const etype = (ev.event_type || "").toUpperCase();
  if (etype !== "WARMUP_COMPLETED" && etype !== "WARMUP_STARTED") {
    return null;
  }

  const timeText = /^\d{4}-\d{2}-\d{2}/.test(ev.created_at)
    ? `${ev.created_at.slice(11, 16)} WIB`
    : ev.created_at;
  const bay = unit?.bay ?? "-";
  const model = unit?.model ?? ev.unit_id;

  if (etype === "WARMUP_STARTED") {
    const vMatch = ev.message.match(/(\d+(?:\.\d+)?)\s*V/i);
    const peakV = vMatch?.[1] ? Number(vMatch[1]) : null;
    return {
      id: `AUD-${ev.id}`,
      unit_id: ev.unit_id,
      bay,
      model,
      timestamp: timeText,
      rawTimestamp: ev.created_at,
      durationSec: null,
      peakV: peakV !== null && Number.isFinite(peakV) ? peakV : null,
      sopStatus: "STARTED",
      note: ev.message,
    };
  }

  let durationSec: number | null = null;
  const secMatch = ev.message.match(/\((\d+)s\)/i);
  if (secMatch?.[1]) {
    durationSec = Number(secMatch[1]);
  } else {
    const mmSsMatch = ev.message.match(/Durasi\s+(\d{1,3}):(\d{2})/i);
    if (mmSsMatch?.[1] && mmSsMatch?.[2]) {
      durationSec = Number(mmSsMatch[1]) * 60 + Number(mmSsMatch[2]);
    }
  }

  const peakMatch =
    ev.message.match(/Puncak\s+(\d+(?:\.\d+)?)\s*V/i) ?? ev.message.match(/(\d+(?:\.\d+)?)\s*V/i);
  const peakV = peakMatch?.[1] ? Number(peakMatch[1]) : null;
  const isPass =
    /SOP_PASS|SOP Alternator Lolos/i.test(ev.message) ||
    (durationSec !== null && durationSec >= 600 && peakV !== null && peakV >= 13.5);

  return {
    id: `AUD-${ev.id}`,
    unit_id: ev.unit_id,
    bay,
    model,
    timestamp: timeText,
    rawTimestamp: ev.created_at,
    durationSec: durationSec !== null && Number.isFinite(durationSec) ? durationSec : null,
    peakV: peakV !== null && Number.isFinite(peakV) ? peakV : null,
    sopStatus: isPass ? "PASS" : "INCOMPLETE",
    note: ev.message,
  };
}

export interface ResolvedVoltagePoint {
  t: string;
  v: number;
  ts?: number;
  rpm?: number;
  temp_c?: number;
  rtc_temp_c?: number;
  engine_on?: boolean;
}

export interface ResolvedVoltageSeries {
  points: ResolvedVoltagePoint[];
  isSynthetic: boolean;
  isSinglePointLive: boolean;
}

function extractTimeLabel(rawTimestamp: string | null | undefined): string {
  const s = (rawTimestamp ?? "").trim();
  if (!s) return "Terkini";
  const timeMatch = s.match(/(\d{2}:\d{2}(?::\d{2})?)/);
  if (timeMatch?.[1]) return timeMatch[1];
  return s.slice(0, 12);
}

/**
 * Resolves a unit's chart voltage series while strictly preventing synthetic simulator
 * curves from masking missing history in LIVE_API mode.
 */
export function resolveUnitVoltageSeries(
  unit: {
    telemetry: { v_bat: number; engine_on: boolean; rtc_temp_c?: number | undefined };
    last_seen?: string | null | undefined;
  },
  historyPoints: ReadonlyArray<ResolvedVoltagePoint> | undefined,
  dataSource: "SIMULATOR" | "LIVE_API",
  buildSimSeries: (vBat: number, engineOn: boolean) => ResolvedVoltagePoint[],
): ResolvedVoltageSeries {
  if (dataSource === "LIVE_API") {
    if (historyPoints && historyPoints.length > 0) {
      return {
        points: historyPoints.map((pt) => ({ ...pt })),
        isSynthetic: false,
        isSinglePointLive: historyPoints.length < 2,
      };
    }
    return {
      points: [
        {
          t: extractTimeLabel(unit.last_seen),
          v: unit.telemetry.v_bat,
          ...(typeof unit.telemetry.rtc_temp_c === "number"
            ? { temp_c: unit.telemetry.rtc_temp_c }
            : {}),
        },
      ],
      isSynthetic: false,
      isSinglePointLive: true,
    };
  }

  if (historyPoints && historyPoints.length >= 2) {
    return {
      points: historyPoints.map((pt) => ({ ...pt })),
      isSynthetic: false,
      isSinglePointLive: false,
    };
  }

  return {
    points: buildSimSeries(unit.telemetry.v_bat, unit.telemetry.engine_on),
    isSynthetic: true,
    isSinglePointLive: false,
  };
}

export interface SparklineGeometry {
  polyline: string;
  lastX: number;
  lastY: number;
  critY: number;
  trend: "up" | "down" | "flat";
}

/** Computes normalized SVG coordinates for an inline voltage sparkline including the critical line. */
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

/** Returns localized Indonesian diagnostics metadata and recommended action for an OBD-II DTC code. */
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
