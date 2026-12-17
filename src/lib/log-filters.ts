import type {
  AuditLogEntry,
  AuditSeverity,
  PiggybackConfig,
  VehicleUnit,
} from "@/data/mockTelemetry";
import { filterAuditLogs } from "@/lib/config-validation";
import { matchesFleetSearch } from "@/lib/fleet-filter";
import type { ResolvedObdState } from "@/lib/obd-diagnostics";
import type { NormalizedTripRow } from "@/lib/presence-analytics";
import {
  describeDtcCode,
  type ParsedWarmupSessionRow,
  type ResolvedVoltagePoint,
} from "@/lib/telemetry-formatters";

export type DayOfWeekFilter = "ALL" | "1" | "2" | "3" | "4" | "5" | "6" | "0";
export type TimePresetFilter = "ALL" | "TODAY" | "7D" | "30D" | "THIS_MONTH" | "CUSTOM";
export type ShiftWindowFilter = "ALL" | "MORNING" | "AFTERNOON" | "NIGHT";
export type TripStatusFilter = "ALL" | "AWAY" | "RETURNED";
export type TripZoneFilter = "ALL" | "TECH_HOTSPOT" | "OFFLINE";
export type WarmupSopFilter = "ALL" | "PASS" | "STARTED" | "INCOMPLETE";

export interface TemporalFilterState {
  timePreset: TimePresetFilter;
  fromDate: string;
  toDate: string;
  dayOfWeek: DayOfWeekFilter;
  shift: ShiftWindowFilter;
}

export const DEFAULT_TEMPORAL_FILTER: TemporalFilterState = {
  timePreset: "ALL",
  fromDate: "",
  toDate: "",
  dayOfWeek: "ALL",
  shift: "ALL",
};

export const DAY_OF_WEEK_OPTIONS: ReadonlyArray<{ value: DayOfWeekFilter; label: string }> = [
  { value: "ALL", label: "Semua Hari" },
  { value: "1", label: "Senin" },
  { value: "2", label: "Selasa" },
  { value: "3", label: "Rabu" },
  { value: "4", label: "Kamis" },
  { value: "5", label: "Jumat" },
  { value: "6", label: "Sabtu" },
  { value: "0", label: "Minggu" },
];

export const TIME_PRESET_OPTIONS: ReadonlyArray<{ value: TimePresetFilter; label: string }> = [
  { value: "ALL", label: "Semua Waktu" },
  { value: "TODAY", label: "Hari Ini" },
  { value: "7D", label: "7 Hari Terakhir" },
  { value: "30D", label: "30 Hari Terakhir" },
  { value: "THIS_MONTH", label: "Bulan Ini" },
  { value: "CUSTOM", label: "Rentang Tanggal" },
];

export const SHIFT_WINDOW_OPTIONS: ReadonlyArray<{ value: ShiftWindowFilter; label: string }> = [
  { value: "ALL", label: "Semua Jam" },
  { value: "MORNING", label: "Pagi (06-12)" },
  { value: "AFTERNOON", label: "Siang (12-18)" },
  { value: "NIGHT", label: "Malam (18-06)" },
];

const DAY_NAMES_ID = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"] as const;
const SHORT_DAY_NAMES_ID = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"] as const;

export interface ParsedOrionTimestamp {
  date: Date;
  isoDate: string;
  dayOfWeek: number;
  dayNameId: string;
  shortDayId: string;
  hour: number;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** Converts a local Date into YYYY-MM-DD without UTC midnight shift. */
export function toLocalIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/**
 * Parses backend MySQL `"YYYY-MM-DD HH:MM:SS"` or ISO timestamp strings into local date components.
 */
export function parseOrionTimestamp(raw: string | null | undefined): ParsedOrionTimestamp | null {
  const s = (raw ?? "").trim();
  if (!s) return null;

  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  let date: Date;
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]) - 1;
    const day = Number(m[3]);
    const hour = m[4] !== undefined ? Number(m[4]) : 0;
    const min = m[5] !== undefined ? Number(m[5]) : 0;
    const sec = m[6] !== undefined ? Number(m[6]) : 0;
    date = new Date(year, month, day, hour, min, sec);
    if (
      Number.isNaN(date.getTime()) ||
      date.getFullYear() !== year ||
      date.getMonth() !== month ||
      date.getDate() !== day
    ) {
      return null;
    }
  } else {
    const parsed = new Date(s);
    if (Number.isNaN(parsed.getTime())) return null;
    date = parsed;
  }

  const dow = date.getDay();
  return {
    date,
    isoDate: toLocalIsoDate(date),
    dayOfWeek: dow,
    dayNameId: DAY_NAMES_ID[dow] ?? "Senin",
    shortDayId: SHORT_DAY_NAMES_ID[dow] ?? "Sen",
    hour: date.getHours(),
  };
}

/** Returns short Indonesian weekday prefix (`"Kam"`) when parseable, else `""`. */
export function formatShortDayLabel(raw: string | null | undefined): string {
  const parsed = parseOrionTimestamp(raw);
  return parsed ? parsed.shortDayId : "";
}

/** Returns true if any temporal dimension deviates from default. */
export function hasActiveTemporalFilter(filter: TemporalFilterState): boolean {
  return (
    filter.timePreset !== "ALL" ||
    filter.fromDate.trim() !== "" ||
    filter.toDate.trim() !== "" ||
    filter.dayOfWeek !== "ALL" ||
    filter.shift !== "ALL"
  );
}

/** Matches a raw timestamp string against time preset, date range, day-of-week, and shift window. */
export function matchesTemporalFilter(
  rawTimestamp: string | null | undefined,
  filter: TemporalFilterState,
  now: Date = new Date(),
): boolean {
  if (!hasActiveTemporalFilter(filter)) {
    return true;
  }

  const parsed = parseOrionTimestamp(rawTimestamp);
  if (!parsed) {
    return false;
  }

  if (filter.dayOfWeek !== "ALL" && String(parsed.dayOfWeek) !== filter.dayOfWeek) {
    return false;
  }

  if (filter.shift !== "ALL") {
    const h = parsed.hour;
    if (filter.shift === "MORNING" && (h < 6 || h >= 12)) return false;
    if (filter.shift === "AFTERNOON" && (h < 12 || h >= 18)) return false;
    if (filter.shift === "NIGHT" && h >= 6 && h < 18) return false;
  }

  const fromTrim = filter.fromDate.trim();
  const toTrim = filter.toDate.trim();
  if (fromTrim && parsed.isoDate < fromTrim) {
    return false;
  }
  if (toTrim && parsed.isoDate > toTrim) {
    return false;
  }

  if (filter.timePreset !== "ALL" && filter.timePreset !== "CUSTOM") {
    const todayIso = toLocalIsoDate(now);
    if (filter.timePreset === "TODAY") {
      if (parsed.isoDate !== todayIso) return false;
    } else if (filter.timePreset === "7D") {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
      if (parsed.isoDate < toLocalIsoDate(start) || parsed.isoDate > todayIso) return false;
    } else if (filter.timePreset === "30D") {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29);
      if (parsed.isoDate < toLocalIsoDate(start) || parsed.isoDate > todayIso) return false;
    } else if (filter.timePreset === "THIS_MONTH") {
      if (parsed.isoDate.slice(0, 7) !== todayIso.slice(0, 7)) return false;
    }
  }

  return true;
}

/** Filters movement trip rows by unit, status, zone, text query, and temporal controls. */
export function filterMovementTrips(
  rows: ReadonlyArray<NormalizedTripRow>,
  units: ReadonlyArray<VehicleUnit>,
  opts: {
    unitId: string;
    status: TripStatusFilter;
    zone: TripZoneFilter;
    query: string;
    temporal: TemporalFilterState;
  },
  now: Date = new Date(),
): NormalizedTripRow[] {
  const unitMap = new Map(units.map((u) => [u.unit_id, u]));
  const q = opts.query.trim().toLowerCase();

  return rows.filter((row) => {
    if (opts.unitId !== "ALL" && row.unit_id !== opts.unitId) return false;
    if (opts.status === "AWAY" && !row.isStillAway) return false;
    if (opts.status === "RETURNED" && row.isStillAway) return false;
    if (opts.zone !== "ALL" && !row.zoneRoute.toUpperCase().includes(opts.zone)) return false;
    if (!matchesTemporalFilter(row.exitTime, opts.temporal, now)) return false;

    if (q) {
      const unit = unitMap.get(row.unit_id);
      const matchesMeta =
        row.id.toLowerCase().includes(q) ||
        row.unit_id.toLowerCase().includes(q) ||
        row.zoneRoute.toLowerCase().includes(q) ||
        (row.tag !== null && row.tag.toLowerCase().includes(q)) ||
        (unit ? matchesFleetSearch(unit, q) : false);
      if (!matchesMeta) return false;
    }

    return true;
  });
}

export interface MovementTripSummary {
  totalTrips: number;
  activeAwayCount: number;
  returnedCount: number;
  uniqueUnitsCount: number;
  avgDurationSec: number | null;
  totalDurationSec: number;
}

/** Computes operational summary metrics for the currently visible/filtered trips. */
export function summarizeMovementTrips(
  rows: ReadonlyArray<NormalizedTripRow>,
): MovementTripSummary {
  let activeAwayCount = 0;
  let returnedCount = 0;
  let durationSum = 0;
  let durationCount = 0;
  const uniqueUnits = new Set<string>();

  for (const r of rows) {
    uniqueUnits.add(r.unit_id);
    if (r.isStillAway) {
      activeAwayCount++;
    } else {
      returnedCount++;
    }
    if (typeof r.durationSec === "number" && Number.isFinite(r.durationSec) && r.durationSec >= 0) {
      durationSum += r.durationSec;
      durationCount++;
    }
  }

  return {
    totalTrips: rows.length,
    activeAwayCount,
    returnedCount,
    uniqueUnitsCount: uniqueUnits.size,
    avgDurationSec: durationCount > 0 ? Math.round(durationSum / durationCount) : null,
    totalDurationSec: durationSum,
  };
}

/** Filters audit logs by query, severity, specific unit_id, event_type, and temporal filter. */
export function filterAuditLogsAdvanced(
  logs: ReadonlyArray<AuditLogEntry>,
  opts: {
    query: string;
    severity: AuditSeverity | "ALL";
    unitId: string;
    eventType: string;
    temporal: TemporalFilterState;
  },
  now: Date = new Date(),
): AuditLogEntry[] {
  const base = filterAuditLogs([...logs], opts.query, opts.severity);
  return base.filter((ev) => {
    if (opts.unitId !== "ALL" && ev.unit_id !== opts.unitId) return false;
    if (opts.eventType !== "ALL" && ev.event_type !== opts.eventType) return false;
    return matchesTemporalFilter(ev.created_at, opts.temporal, now);
  });
}

/** Filters automatic warmup session history by unit, SOP status, and temporal filter. */
export function filterWarmupSessions<T extends ParsedWarmupSessionRow>(
  rows: ReadonlyArray<T>,
  opts: {
    unitId: string;
    sopStatus: WarmupSopFilter;
    temporal: TemporalFilterState;
  },
  now: Date = new Date(),
): T[] {
  return rows.filter((row) => {
    if (opts.unitId !== "ALL" && row.unit_id !== opts.unitId) return false;
    if (opts.sopStatus !== "ALL" && row.sopStatus !== opts.sopStatus) return false;
    const tsSource = row.rawTimestamp ?? row.timestamp;
    if (!hasActiveTemporalFilter(opts.temporal)) return true;
    return matchesTemporalFilter(tsSource, opts.temporal, now);
  });
}

function escapeCsvCell(val: string | number | boolean | null | undefined): string {
  const s = val === null || val === undefined ? "" : String(val);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function buildCsvDocument(
  headers: ReadonlyArray<string>,
  rows: ReadonlyArray<ReadonlyArray<string | number | boolean | null | undefined>>,
): string {
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((r) => r.map(escapeCsvCell).join(",")),
  ];
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

/** Builds CSV export for filtered gate movement logs. */
export function buildGateMovementCsv(
  rows: ReadonlyArray<NormalizedTripRow>,
  units: ReadonlyArray<VehicleUnit>,
): string {
  const unitMap = new Map(units.map((u) => [u.unit_id, u]));
  return buildCsvDocument(
    [
      "ID Sesi",
      "Unit ID",
      "Bay",
      "Model",
      "Transisi Zona",
      "Hari Keluar",
      "Waktu Keluar",
      "Waktu Kembali",
      "Status",
      "Durasi",
      "Durasi (Detik)",
      "Debounce",
    ],
    rows.map((row) => {
      const u = unitMap.get(row.unit_id);
      const parsed = parseOrionTimestamp(row.exitTime);
      return [
        row.id,
        row.unit_id,
        u?.bay ?? "--",
        u ? `${u.model} ${u.trim}` : row.unit_id,
        row.zoneRoute,
        parsed?.dayNameId ?? "--",
        row.exitTime,
        row.returnTime ?? (row.isStillAway ? "Masih di luar" : "Selesai"),
        row.isStillAway ? "MASIH DI LUAR" : "KEMBALI",
        row.durationLabel,
        row.durationSec ?? "",
        row.debounceText,
      ];
    }),
  );
}

/** Builds CSV export for filtered audit system events. */
export function buildAuditLogsCsv(logs: ReadonlyArray<AuditLogEntry>): string {
  return buildCsvDocument(
    ["ID", "Hari", "Waktu", "Level", "Unit ID", "Tipe Event", "Pesan Kejadian"],
    logs.map((log) => {
      const parsed = parseOrionTimestamp(log.created_at);
      return [
        log.id,
        parsed?.dayNameId ?? "--",
        log.created_at,
        log.severity,
        log.unit_id,
        log.event_type,
        log.message,
      ];
    }),
  );
}

/** Builds CSV export for filtered automatic engine warmup sessions. */
export function buildWarmupHistoryCsv(rows: ReadonlyArray<ParsedWarmupSessionRow>): string {
  return buildCsvDocument(
    [
      "ID",
      "Unit ID",
      "Bay",
      "Model",
      "Hari",
      "Waktu",
      "Durasi (Detik)",
      "Puncak Tegangan (V)",
      "Status SOP",
      "Catatan",
    ],
    rows.map((r) => {
      const parsed = parseOrionTimestamp(r.rawTimestamp ?? r.timestamp);
      return [
        r.id,
        r.unit_id,
        r.bay,
        r.model,
        parsed?.dayNameId ?? "--",
        r.rawTimestamp ?? r.timestamp,
        r.durationSec ?? "",
        r.peakV !== null ? r.peakV.toFixed(2) : "",
        r.sopStatus,
        r.note ?? "",
      ];
    }),
  );
}

/** Builds CSV export for filtered battery voltage chart points in Monitoring. */
export function buildVoltageSeriesCsv(
  unit: Pick<VehicleUnit, "unit_id" | "bay" | "model" | "trim">,
  series: ReadonlyArray<ResolvedVoltagePoint>,
): string {
  return buildCsvDocument(
    [
      "Unit ID",
      "Bay",
      "Model",
      "Waktu",
      "Epoch (s)",
      "Tegangan Aki (V)",
      "RPM",
      "Suhu (C)",
      "Mesin Nyala",
    ],
    series.map((pt) => [
      unit.unit_id,
      unit.bay,
      `${unit.model} ${unit.trim}`,
      pt.t,
      pt.ts ?? "",
      pt.v.toFixed(2),
      pt.rpm ?? "",
      pt.temp_c ?? "",
      pt.engine_on ? "YA" : "TIDAK",
    ]),
  );
}

/** Triggers a safe client-side CSV download cleanly and revokes object URLs. */
export function downloadCsvFile(csvContent: string, filename: string): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface FleetDtcUnitEntry {
  unit_id: string;
  bay: string;
  model: string;
  dtcCodes: string[];
  milOn: boolean;
  isLastKnown: boolean;
}

export interface FleetDtcSummary {
  unitsWithDtc: FleetDtcUnitEntry[];
  totalDtcCodes: number;
}

function parseDtcCodeList(raw: string | null | undefined): string[] {
  const cleaned = (raw ?? "").trim();
  if (!cleaned || cleaned.toUpperCase() === "NONE") return [];
  return cleaned
    .split(",")
    .map((c) => c.trim().toUpperCase())
    .filter((c) => c.length > 0 && c !== "NONE");
}

/** Summarizes all fleet units carrying active or last-known OBD-II Mode 03 DTC codes. */
export function buildFleetDtcSummary(units: ReadonlyArray<VehicleUnit>): FleetDtcSummary {
  const unitsWithDtc: FleetDtcUnitEntry[] = [];
  let totalDtcCodes = 0;

  for (const u of units) {
    const t = u.telemetry;
    const snap = u.last_obd_snapshot;
    const activeCodes = parseDtcCodeList(t.dtc);
    const snapCodes = !t.engine_on && snap ? parseDtcCodeList(snap.dtc) : [];
    const dtcCodes = activeCodes.length > 0 ? activeCodes : snapCodes;
    const isLastKnown = activeCodes.length === 0 && snapCodes.length > 0;
    const effectiveCnt = t.dtc_cnt > 0 ? t.dtc_cnt : !t.engine_on && snap ? (snap.dtc_cnt ?? 0) : 0;
    const milOn =
      Boolean(t.mil_on) || (!t.engine_on && Boolean(snap?.mil_on)) || dtcCodes.length > 0;

    if (dtcCodes.length > 0 || effectiveCnt > 0) {
      unitsWithDtc.push({
        unit_id: u.unit_id,
        bay: u.bay,
        model: u.model,
        dtcCodes,
        milOn,
        isLastKnown,
      });
      totalDtcCodes += Math.max(dtcCodes.length, effectiveCnt);
    }
  }

  return { unitsWithDtc, totalDtcCodes };
}

export interface ConfigAckSummary {
  pendingUnits: Array<{ unit_id: string; bay: string; model: string }>;
  syncedCount: number;
  totalCount: number;
}

/** Summarizes Piggyback ACK synchronization status across all registered fleet units. */
export function buildConfigAckSummary(
  units: ReadonlyArray<VehicleUnit>,
  configs: Record<string, PiggybackConfig>,
): ConfigAckSummary {
  const pendingUnits: Array<{ unit_id: string; bay: string; model: string }> = [];
  let syncedCount = 0;

  for (const u of units) {
    if (configs[u.unit_id]?.pending_ack) {
      pendingUnits.push({ unit_id: u.unit_id, bay: u.bay, model: u.model });
    } else {
      syncedCount++;
    }
  }

  return {
    pendingUnits,
    syncedCount,
    totalCount: units.length,
  };
}

/** Builds structured UTF-8 BOM CSV diagnostics report (24/7 PCB, OBD-II Mode 01, DTC Mode 03). */
export function buildDiagnosticsReportCsv(
  unit: VehicleUnit,
  obd: ResolvedObdState,
  dtcCodes: ReadonlyArray<string>,
): string {
  const t = unit.telemetry;
  const v = obd.values;
  const obdTag =
    obd.mode === "LIVE"
      ? "LIVE ECU"
      : obd.mode === "LAST_KNOWN"
        ? `TERAKHIR (${obd.recordedAtLabel})`
        : "MESIN MATI (EMPTY)";

  const rows: Array<Array<string | number>> = [
    [
      "Identitas Unit",
      "Unit ID / Bay / Model",
      `${unit.unit_id} (Bay ${unit.bay}) - ${unit.model} ${unit.trim}`,
      unit.vin,
      unit.last_seen ?? "",
    ],
    ["Sensor PCB 24/7", "V_BAT Terminal Aki", t.v_bat.toFixed(2), "V", "REALTIME 24/7"],
    ["Sensor PCB 24/7", "ADC Mentah GPIO34", t.adc_raw_mv, "mV", "REALTIME 24/7"],
    ["Sensor PCB 24/7", "Suhu RTC DS3231", t.rtc_temp_c.toFixed(1), "C", "REALTIME 24/7"],
    ["Sensor PCB 24/7", "Arus Siaga Shunt R5", t.shunt_sleep_ua, "uA", "REALTIME 24/7"],
    ["Sensor PCB 24/7", "Sinyal Wi-Fi RSSI", t.rssi, "dBm", "REALTIME 24/7"],
    ["OBD-II Mode 01", "Putaran Mesin (RPM)", v ? v.rpm : "--", "rpm", obdTag],
    ["OBD-II Mode 01", "Suhu Coolant", v ? v.temp_c : "--", "C", obdTag],
    ["OBD-II Mode 01", "Tekanan Intake (MAP)", v ? v.map_kpa : "--", "kPa", obdTag],
    ["OBD-II Mode 01", "Suhu Udara Masuk (IAT)", v ? v.iat_c : "--", "C", obdTag],
    ["OBD-II Mode 01", "Beban Mesin", v ? v.load_pct.toFixed(1) : "--", "%", obdTag],
    ["OBD-II Mode 01", "Posisi Throttle (TPS)", v ? v.tps_pct.toFixed(1) : "--", "%", obdTag],
    ["OBD-II Mode 01", "Level Tangki BBM", v ? v.fuel_pct.toFixed(1) : "--", "%", obdTag],
    [
      "OBD-II Mode 01",
      "Laju BBM (Estimasi)",
      v ? v.fuel_rate_lh.toFixed(2) : "--",
      "L/jam",
      obdTag,
    ],
    ["OBD-II Mode 01", "Tegangan ECU (PID 42)", v ? v.ecu_v.toFixed(2) : "--", "V", obdTag],
    ["OBD-II Mode 01", "Sudut Pengapian", v ? v.ign_deg.toFixed(1) : "--", "deg", obdTag],
    ["OBD-II Mode 01", "Kecepatan Kendaraan", v ? v.speed_kmh : "--", "km/jam", obdTag],
    ["OBD-II Mode 01", "Durasi Mesin Hidup", v ? v.run_time_s : "--", "s", obdTag],
  ];

  if (dtcCodes.length === 0) {
    rows.push(["DTC Mode 03", "Status DTC", "NONE", "Tidak ada gangguan aktif", obdTag]);
  } else {
    for (const code of dtcCodes) {
      const desc = describeDtcCode(code);
      rows.push([
        "DTC Mode 03",
        desc.code,
        desc.title,
        `${desc.subsystem} | ${desc.action}`,
        obdTag,
      ]);
    }
  }

  return buildCsvDocument(
    ["Kategori", "Parameter / Kode", "Nilai / Deskripsi", "Satuan / Detail", "Mode & Waktu"],
    rows,
  );
}

/** Copies plain text to clipboard safely with a fallback textarea element. */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  if (typeof document === "undefined") return false;
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/** Suggests the next unused `MITSUBISHI-STOCK-NN` ID and bay slot for unit onboarding. */
export function suggestNextUnitSlot(units: ReadonlyArray<VehicleUnit>): {
  unitId: string;
  bay: string;
} {
  const existingIds = new Set(units.map((u) => u.unit_id.trim().toUpperCase()));
  const existingBays = new Set(units.map((u) => u.bay.trim().toUpperCase()));

  let seq = Math.max(1, units.length + 1);
  let unitId = `MITSUBISHI-STOCK-${String(seq).padStart(2, "0")}`;
  for (let n = 1; n <= units.length + 50; n++) {
    const candidate = `MITSUBISHI-STOCK-${String(n).padStart(2, "0")}`;
    if (!existingIds.has(candidate)) {
      unitId = candidate;
      seq = n;
      break;
    }
  }

  let bay = `A-${String(seq).padStart(2, "0")}`;
  const zones = ["A", "B", "C", "D"];
  outer: for (const z of zones) {
    for (let slot = 1; slot <= 12; slot++) {
      const candidateBay = `${z}-${String(slot).padStart(2, "0")}`;
      if (!existingBays.has(candidateBay)) {
        bay = candidateBay;
        break outer;
      }
    }
  }

  return { unitId, bay };
}
