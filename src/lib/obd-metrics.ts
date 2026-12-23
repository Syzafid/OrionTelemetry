import type { VehicleUnit } from "@/data/mockTelemetry";
import {
  downloadAuthenticatedExport,
  readStoredActiveBranchId,
  readStoredAuthToken,
} from "@/lib/orion-auth";

export interface DiagnosticSession {
  session_id: string;
  boot: number;
  start_at: string;
  end_at: string;
  duration_sec: number;
  sample_count: number;
  peak_rpm: number;
  peak_v_bat: number;
  min_coolant_c: number;
  max_coolant_c: number;
  has_dtc: boolean;
  run_time_start_s: number;
  run_time_end_s: number;
  restarted_from_prev: boolean;
}

interface SimulatorFrame {
  id: number;
  unit_id: string;
  seq: number;
  boot: number;
  ts_epoch: number;
  created_at: string;
  label_time: string;
  engine_on: boolean;
  can_ok: boolean;
  crit_alert: boolean;
  net_zone: string;
  sync_ssid: string;
  rssi: number;
  buffer_used: number;
  active_ms: number;
  v_bat: number;
  adc_raw_mv: number;
  ecu_v: number;
  rtc_temp_c: number;
  rpm: number;
  temp_c: number;
  speed_kmh: number;
  iat_c: number;
  map_kpa: number;
  load_pct: number;
  tps_pct: number;
  ign_deg: number;
  maf_gs: number;
  fuel_pct: number;
  fuel_rate_lh: number;
  o2_v: number;
  stft_pct: number;
  run_time_s: number;
  dist_clr_km: number;
  mil_on: boolean;
  dtc_cnt: number;
  dtc: string;
}

function buildSimulatorDataset(
  unit: VehicleUnit,
  filters?: { phase?: DiagnosticPhase | undefined; session_id?: string | null | undefined },
): {
  unit: DiagnosticUnitInfo;
  sessions: DiagnosticSession[];
  voltage_delta: DiagnosticVoltageDelta;
  meta: {
    engine_on_count: number;
    standby_count: number;
    dtc_count: number;
    can_ok_count: number;
    date_min: string | null;
    date_max: string | null;
  };
  frames: SimulatorFrame[];
} {
  const baseEpoch = Math.floor(Date.now() / 1000) - 24 * 5;
  const frames: SimulatorFrame[] = [];

  for (let i = 0; i < 24; i++) {
    const isStandby = i < 4 || i === 14 || i === 15;
    const isRestart = i >= 16;
    const epoch = baseEpoch + i * 5;
    const d = new Date(epoch * 1000);
    const pad = (n: number) => String(n).padStart(2, "0");
    const labelTime = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    const createdAt = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${labelTime}`;

    const rpm = isStandby ? 0 : i === 6 ? 1120 : isRestart ? 750 + (i % 2) * 8 : 820 - (i - 4) * 6;
    const tempC = isStandby ? 0 : Math.min(84, 62 + i * 1);
    const ecuV = isStandby ? 0 : Number((13.75 + Math.sin(i * 0.4) * 0.1).toFixed(2));
    const vBat = isStandby ? 12.56 : Number((ecuV + 0.78).toFixed(2));

    frames.push({
      id: 9000 + i,
      unit_id: unit.unit_id,
      seq: 100 + i,
      boot: 1,
      ts_epoch: epoch,
      created_at: createdAt,
      label_time: labelTime,
      engine_on: !isStandby,
      can_ok: true,
      crit_alert: false,
      net_zone: "YARD",
      sync_ssid: "SIM-YARD-AP",
      rssi: -46,
      buffer_used: 0,
      active_ms: isStandby ? 205 : 218,
      v_bat: vBat,
      adc_raw_mv: Math.round(vBat * 204),
      ecu_v: ecuV,
      rtc_temp_c: Number((27.5 + i * 0.1).toFixed(1)),
      rpm,
      temp_c: tempC,
      speed_kmh: 0,
      iat_c: isStandby ? 0 : 34 + Math.floor(i / 4),
      map_kpa: isStandby ? 0 : 31,
      load_pct: isStandby ? 0 : 31.8,
      tps_pct: isStandby ? 0 : i === 6 ? 16.5 : 13.3,
      ign_deg: isStandby ? 0 : i === 6 ? 28 : 11,
      maf_gs: 0,
      fuel_pct: 0,
      fuel_rate_lh: isStandby ? 0 : i === 6 ? 1.08 : 0.71,
      o2_v: isStandby ? 0 : i % 2 === 0 ? 0.14 : 0.78,
      stft_pct: isStandby ? 0 : Number((((i % 5) - 2) * 0.8).toFixed(1)),
      run_time_s: isStandby ? 0 : isRestart ? (i - 15) * 5 : 240 + (i - 4) * 5,
      dist_clr_km: 0,
      mil_on: false,
      dtc_cnt: 0,
      dtc: "NONE",
    });
  }

  const phase = filters?.phase ?? "ALL";
  const filtered = frames.filter((f) => {
    if (filters?.session_id === "S-1-1") return f.id >= 9004 && f.id <= 9013;
    if (filters?.session_id === "S-1-2") return f.id >= 9016;
    if (phase === "ENGINE_ON") return f.engine_on;
    if (phase === "STANDBY") return !f.engine_on;
    if (phase === "DTC_ONLY") return f.dtc_cnt > 0 || f.mil_on;
    return true;
  });

  const deltas = filtered.filter((f) => f.engine_on && f.ecu_v > 0).map((f) => f.v_bat - f.ecu_v);
  const avgDelta = deltas.length > 0 ? deltas.reduce((a, b) => a + b, 0) / deltas.length : 0;

  return {
    unit: {
      unit_id: unit.unit_id,
      bay: unit.bay,
      model: unit.model,
      trim: unit.trim,
      vin: unit.vin,
      branch_id: null,
      crit_v: 11.8,
      cal_slope: 0.0047037,
      cal_offset: 0.16,
    },
    meta: {
      engine_on_count: filtered.filter((f) => f.engine_on).length,
      standby_count: filtered.filter((f) => !f.engine_on).length,
      dtc_count: 0,
      can_ok_count: filtered.length,
      date_min: filtered[0]?.created_at ?? null,
      date_max: filtered[filtered.length - 1]?.created_at ?? null,
    },
    sessions: [
      {
        session_id: "S-1-1",
        boot: 1,
        start_at: frames[4]!.created_at,
        end_at: frames[13]!.created_at,
        duration_sec: 45,
        sample_count: 10,
        peak_rpm: 1120,
        peak_v_bat: 14.63,
        min_coolant_c: 66,
        max_coolant_c: 75,
        has_dtc: false,
        run_time_start_s: 240,
        run_time_end_s: 285,
        restarted_from_prev: false,
      },
      {
        session_id: "S-1-2",
        boot: 1,
        start_at: frames[16]!.created_at,
        end_at: frames[23]!.created_at,
        duration_sec: 35,
        sample_count: 8,
        peak_rpm: 758,
        peak_v_bat: 14.61,
        min_coolant_c: 78,
        max_coolant_c: 84,
        has_dtc: false,
        run_time_start_s: 5,
        run_time_end_s: 40,
        restarted_from_prev: true,
      },
    ],
    voltage_delta: {
      sample_count: deltas.length,
      min_v: deltas.length ? Number(Math.min(...deltas).toFixed(2)) : 0,
      avg_v: Number(avgDelta.toFixed(2)),
      max_v: deltas.length ? Number(Math.max(...deltas).toFixed(2)) : 0,
      calibration_warning: Math.abs(avgDelta) > 0.35,
    },
    frames: filtered,
  };
}

export type DiagnosticMetricGroup =
  "powertrain" | "thermal_air" | "fuel_ignition" | "electrical_system";

export type DiagnosticMetricStatus =
  "ANOMALY" | "ACTIVE" | "ZERO_STATIONARY" | "ZERO_OR_UNSUPPORTED";

export type DiagnosticPreset = "ALL" | "TODAY" | "7D" | "30D" | "CUSTOM";
export type DiagnosticPhase = "ALL" | "ENGINE_ON" | "STANDBY" | "DTC_ONLY";

export interface DiagnosticOverviewFilters {
  preset?: DiagnosticPreset | undefined;
  from?: string | undefined;
  to?: string | undefined;
  phase?: DiagnosticPhase | undefined;
  session_id?: string | null | undefined;
}

export interface DiagnosticMetricDetailFilters extends DiagnosticOverviewFilters {
  boot?: number | null | undefined;
  min_val?: number | null | undefined;
  max_val?: number | null | undefined;
  anomaly_only?: boolean | undefined;
  compare?: string | null | undefined;
  search?: string | undefined;
  sort?: "asc" | "desc" | undefined;
  page?: number | undefined;
  per_page?: 25 | 50 | 100 | undefined;
  max_points?: number | undefined;
}

export interface DiagnosticUnitInfo {
  unit_id: string;
  bay: string;
  model: string;
  trim: string;
  vin: string;
  branch_id: number | null;
  crit_v: number;
  cal_slope: number;
  cal_offset: number;
}

export interface DiagnosticVoltageDelta {
  sample_count: number;
  min_v: number;
  avg_v: number;
  max_v: number;
  calibration_warning: boolean;
}

export interface DiagnosticMetricThresholds {
  normal_min: number | null;
  normal_max: number | null;
  warn_low: number | null;
  warn_high: number | null;
  crit_low: number | null;
  crit_high: number | null;
}

export interface DiagnosticMetricRegistryItem {
  key: string;
  category: DiagnosticMetricGroup;
  category_label: string;
  pid: string;
  label: string;
  unit: string;
  decimals: number;
  normal_min: number | null;
  normal_max: number | null;
  warn_low: number | null;
  warn_high: number | null;
  crit_low: number | null;
  crit_high: number | null;
  dynamic_crit_low_from_config: boolean;
  engine_only_anomaly: boolean;
  sentinel_rule: string | null;
  zero_kind: "STATIONARY" | "UNSUPPORTED" | null;
  zero_hint: string | null;
  suggested_compares: string[];
  thresholds: DiagnosticMetricThresholds;
}

export interface DiagnosticMetricSummary extends DiagnosticMetricRegistryItem {
  latest_value: number | null;
  latest_at: string | null;
  min: number;
  avg: number;
  max: number;
  sample_count: number;
  non_zero_count: number;
  anomaly_count: number;
  status: DiagnosticMetricStatus;
  sparkline: number[];
}

export interface DiagnosticsOverviewResponse {
  unit: DiagnosticUnitInfo;
  filters_applied: {
    preset: DiagnosticPreset;
    from: string | null;
    to: string | null;
    phase: DiagnosticPhase;
    session_id: string | null;
  };
  meta: {
    total_matched: number;
    engine_on_count: number;
    standby_count: number;
    dtc_count: number;
    can_ok_count: number;
    date_min: string | null;
    date_max: string | null;
    auto_windowed: boolean;
    isSimulator?: boolean;
  };
  sessions: DiagnosticSession[];
  voltage_delta: DiagnosticVoltageDelta;
  metrics: DiagnosticMetricSummary[];
}

export interface DiagnosticMetricChartPoint {
  id: number;
  created_at: string;
  label_time: string;
  ts_epoch: number;
  boot: number;
  seq: number;
  engine_on: boolean;
  value: number;
  delta: number | null;
  compare_value: number | null;
  is_anomaly: boolean;
  has_dtc: boolean;
}

export interface DiagnosticMetricLogRow {
  id: number;
  created_at: string;
  label_time: string;
  ts_epoch: number;
  boot: number;
  seq: number;
  engine_on: boolean;
  can_ok: boolean;
  value: number;
  delta: number | null;
  compare_value: number | null;
  is_anomaly: boolean;
  mil_on: boolean;
  dtc_cnt: number;
  dtc: string;
  net_zone: string;
  buffer_used: number;
}

export interface DiagnosticMetricLogsPage {
  data: DiagnosticMetricLogRow[];
  current_page: number;
  per_page: number;
  total: number;
  last_page: number;
}

export interface DiagnosticMetricDetailResponse {
  unit: DiagnosticUnitInfo;
  metric: DiagnosticMetricRegistryItem;
  compare_metric: DiagnosticMetricRegistryItem | null;
  filters_applied: {
    preset: DiagnosticPreset;
    from: string | null;
    to: string | null;
    phase: DiagnosticPhase;
    session_id: string | null;
    boot: number | null;
    min_val: number | null;
    max_val: number | null;
    anomaly_only: boolean;
    compare: string | null;
    search: string | null;
    sort: "asc" | "desc";
    page: number;
    per_page: number;
    max_points: number;
  };
  sessions: DiagnosticSession[];
  meta: {
    total_in_window: number;
    total_matched: number;
    chart_points: number;
    downsampled: boolean;
    date_min: string | null;
    date_max: string | null;
    auto_windowed: boolean;
    isSimulator?: boolean;
  };
  stats: {
    sample_count: number;
    non_zero_count: number;
    anomaly_count: number;
    latest: number | null;
    latest_at: string | null;
    min: number;
    avg: number;
    max: number;
    p95: number;
    status: DiagnosticMetricStatus;
    voltage_delta: DiagnosticVoltageDelta | null;
  };
  chart_series: DiagnosticMetricChartPoint[];
  logs: DiagnosticMetricLogsPage;
}

export interface ObdMetricGroupMeta {
  key: DiagnosticMetricGroup;
  label: string;
  description: string;
}

export const OBD_METRIC_GROUP_META: readonly ObdMetricGroupMeta[] = [
  {
    key: "powertrain",
    label: "Powertrain",
    description: "Putaran mesin, kecepatan, beban, bukaan throttle, dan durasi hidup.",
  },
  {
    key: "thermal_air",
    label: "Termal & Udara",
    description: "Suhu coolant, udara masuk, tekanan manifold, MAF, dan suhu RTC kabin.",
  },
  {
    key: "fuel_ignition",
    label: "Pembakaran & BBM",
    description: "Konsumsi BBM, sudut pengapian, sensor O2, STFT, tangki, dan jarak DTC.",
  },
  {
    key: "electrical_system",
    label: "Kelistrikan & Sistem",
    description: "Tegangan aki ORION, ECU, ADC mentah, sinyal Wi-Fi, siklus aktif, dan buffer.",
  },
];

export const OBD_METRIC_GROUP_LABELS: Record<DiagnosticMetricGroup, string> = {
  powertrain: "Powertrain",
  thermal_air: "Termal & Udara",
  fuel_ignition: "Pembakaran & BBM",
  electrical_system: "Kelistrikan & Sistem",
};

const RAW_REGISTRY_DEFS: Array<Omit<DiagnosticMetricRegistryItem, "thresholds">> = [
  {
    key: "rpm",
    category: "powertrain",
    category_label: "Powertrain",
    pid: "0x0C",
    label: "Putaran Mesin",
    unit: "RPM",
    decimals: 0,
    normal_min: 600,
    normal_max: 3500,
    warn_low: null,
    warn_high: 4500,
    crit_low: null,
    crit_high: 5500,
    dynamic_crit_low_from_config: false,
    engine_only_anomaly: true,
    sentinel_rule: "lt_zero_to_zero",
    zero_kind: null,
    zero_hint: null,
    suggested_compares: ["tps_pct", "load_pct", "fuel_rate_lh"],
  },
  {
    key: "speed_kmh",
    category: "powertrain",
    category_label: "Powertrain",
    pid: "0x0D",
    label: "Kecepatan Kendaraan",
    unit: "km/h",
    decimals: 0,
    normal_min: 0,
    normal_max: 120,
    warn_low: null,
    warn_high: 120,
    crit_low: null,
    crit_high: null,
    dynamic_crit_low_from_config: false,
    engine_only_anomaly: true,
    sentinel_rule: null,
    zero_kind: "STATIONARY",
    zero_hint: "Nilai 0 wajar saat pengujian stasioner atau transmisi di posisi Netral/Park.",
    suggested_compares: ["rpm", "tps_pct"],
  },
  {
    key: "load_pct",
    category: "powertrain",
    category_label: "Powertrain",
    pid: "0x04",
    label: "Beban Mesin",
    unit: "%",
    decimals: 1,
    normal_min: 10,
    normal_max: 85,
    warn_low: null,
    warn_high: 85,
    crit_low: null,
    crit_high: 95,
    dynamic_crit_low_from_config: false,
    engine_only_anomaly: true,
    sentinel_rule: null,
    zero_kind: null,
    zero_hint: null,
    suggested_compares: ["rpm", "map_kpa", "tps_pct"],
  },
  {
    key: "tps_pct",
    category: "powertrain",
    category_label: "Powertrain",
    pid: "0x11",
    label: "Posisi Throttle (TPS)",
    unit: "%",
    decimals: 1,
    normal_min: 5,
    normal_max: 90,
    warn_low: null,
    warn_high: null,
    crit_low: null,
    crit_high: null,
    dynamic_crit_low_from_config: false,
    engine_only_anomaly: true,
    sentinel_rule: null,
    zero_kind: null,
    zero_hint: null,
    suggested_compares: ["rpm", "load_pct", "fuel_rate_lh"],
  },
  {
    key: "run_time_s",
    category: "powertrain",
    category_label: "Powertrain",
    pid: "0x1F",
    label: "Durasi Mesin Hidup",
    unit: "dtk",
    decimals: 0,
    normal_min: 0,
    normal_max: 86400,
    warn_low: null,
    warn_high: null,
    crit_low: null,
    crit_high: null,
    dynamic_crit_low_from_config: false,
    engine_only_anomaly: true,
    sentinel_rule: null,
    zero_kind: null,
    zero_hint: null,
    suggested_compares: ["temp_c", "v_bat"],
  },
  {
    key: "temp_c",
    category: "thermal_air",
    category_label: "Termal & Udara",
    pid: "0x05",
    label: "Suhu Coolant",
    unit: "C",
    decimals: 0,
    normal_min: 60,
    normal_max: 98,
    warn_low: null,
    warn_high: 100,
    crit_low: null,
    crit_high: 105,
    dynamic_crit_low_from_config: false,
    engine_only_anomaly: true,
    sentinel_rule: "lte_neg40_to_zero",
    zero_kind: null,
    zero_hint: null,
    suggested_compares: ["iat_c", "rpm", "run_time_s"],
  },
  {
    key: "iat_c",
    category: "thermal_air",
    category_label: "Termal & Udara",
    pid: "0x0F",
    label: "Suhu Udara Masuk (IAT)",
    unit: "C",
    decimals: 0,
    normal_min: 20,
    normal_max: 60,
    warn_low: null,
    warn_high: 65,
    crit_low: null,
    crit_high: 75,
    dynamic_crit_low_from_config: false,
    engine_only_anomaly: true,
    sentinel_rule: null,
    zero_kind: null,
    zero_hint: null,
    suggested_compares: ["temp_c", "map_kpa"],
  },
  {
    key: "map_kpa",
    category: "thermal_air",
    category_label: "Termal & Udara",
    pid: "0x0B",
    label: "Tekanan Manifold (MAP)",
    unit: "kPa",
    decimals: 0,
    normal_min: 20,
    normal_max: 105,
    warn_low: null,
    warn_high: 105,
    crit_low: null,
    crit_high: null,
    dynamic_crit_low_from_config: false,
    engine_only_anomaly: true,
    sentinel_rule: null,
    zero_kind: null,
    zero_hint: null,
    suggested_compares: ["fuel_rate_lh", "rpm", "load_pct"],
  },
  {
    key: "maf_gs",
    category: "thermal_air",
    category_label: "Termal & Udara",
    pid: "0x10",
    label: "Aliran Udara (MAF)",
    unit: "g/s",
    decimals: 2,
    normal_min: 0,
    normal_max: 150,
    warn_low: null,
    warn_high: null,
    crit_low: null,
    crit_high: null,
    dynamic_crit_low_from_config: false,
    engine_only_anomaly: true,
    sentinel_rule: null,
    zero_kind: "UNSUPPORTED",
    zero_hint:
      "Nilai 0 wajar pada ECU non-MAF (seperti Mitsubishi Xpander) yang memakai sensor MAP / Speed-Density.",
    suggested_compares: ["map_kpa", "fuel_rate_lh"],
  },
  {
    key: "rtc_temp_c",
    category: "thermal_air",
    category_label: "Termal & Udara",
    pid: "RTC",
    label: "Suhu Kabin / Modul RTC",
    unit: "C",
    decimals: 2,
    normal_min: 15,
    normal_max: 55,
    warn_low: null,
    warn_high: 55,
    crit_low: null,
    crit_high: 65,
    dynamic_crit_low_from_config: false,
    engine_only_anomaly: false,
    sentinel_rule: null,
    zero_kind: null,
    zero_hint: null,
    suggested_compares: ["v_bat", "temp_c"],
  },
  {
    key: "fuel_rate_lh",
    category: "fuel_ignition",
    category_label: "Pembakaran & BBM",
    pid: "SD",
    label: "Laju Konsumsi BBM",
    unit: "L/h",
    decimals: 2,
    normal_min: 0.3,
    normal_max: 15,
    warn_low: null,
    warn_high: 15,
    crit_low: null,
    crit_high: null,
    dynamic_crit_low_from_config: false,
    engine_only_anomaly: true,
    sentinel_rule: null,
    zero_kind: null,
    zero_hint: null,
    suggested_compares: ["rpm", "map_kpa", "tps_pct"],
  },
  {
    key: "ign_deg",
    category: "fuel_ignition",
    category_label: "Pembakaran & BBM",
    pid: "0x0E",
    label: "Sudut Pengapian",
    unit: "deg",
    decimals: 1,
    normal_min: -5,
    normal_max: 45,
    warn_low: -10,
    warn_high: 45,
    crit_low: null,
    crit_high: null,
    dynamic_crit_low_from_config: false,
    engine_only_anomaly: true,
    sentinel_rule: null,
    zero_kind: null,
    zero_hint: null,
    suggested_compares: ["rpm", "load_pct"],
  },
  {
    key: "o2_v",
    category: "fuel_ignition",
    category_label: "Pembakaran & BBM",
    pid: "0x14",
    label: "Sensor Oksigen (O2)",
    unit: "V",
    decimals: 2,
    normal_min: 0.05,
    normal_max: 0.95,
    warn_low: null,
    warn_high: null,
    crit_low: null,
    crit_high: null,
    dynamic_crit_low_from_config: false,
    engine_only_anomaly: true,
    sentinel_rule: null,
    zero_kind: null,
    zero_hint: null,
    suggested_compares: ["stft_pct", "fuel_rate_lh"],
  },
  {
    key: "stft_pct",
    category: "fuel_ignition",
    category_label: "Pembakaran & BBM",
    pid: "0x06",
    label: "Koreksi BBM (STFT)",
    unit: "%",
    decimals: 1,
    normal_min: -10,
    normal_max: 10,
    warn_low: -15,
    warn_high: 15,
    crit_low: -25,
    crit_high: 25,
    dynamic_crit_low_from_config: false,
    engine_only_anomaly: true,
    sentinel_rule: null,
    zero_kind: null,
    zero_hint: null,
    suggested_compares: ["o2_v", "fuel_rate_lh"],
  },
  {
    key: "fuel_pct",
    category: "fuel_ignition",
    category_label: "Pembakaran & BBM",
    pid: "0x2F",
    label: "Level Bahan Bakar",
    unit: "%",
    decimals: 1,
    normal_min: 15,
    normal_max: 100,
    warn_low: 15,
    warn_high: null,
    crit_low: null,
    crit_high: null,
    dynamic_crit_low_from_config: false,
    engine_only_anomaly: true,
    sentinel_rule: null,
    zero_kind: "UNSUPPORTED",
    zero_hint:
      "Nilai 0 menandakan PID 0x2F tidak didukung atau tidak dikirim oleh ECU kendaraan ini.",
    suggested_compares: ["fuel_rate_lh", "run_time_s"],
  },
  {
    key: "dist_clr_km",
    category: "fuel_ignition",
    category_label: "Pembakaran & BBM",
    pid: "0x31",
    label: "Jarak Sejak Reset DTC",
    unit: "km",
    decimals: 0,
    normal_min: 0,
    normal_max: 100000,
    warn_low: null,
    warn_high: null,
    crit_low: null,
    crit_high: null,
    dynamic_crit_low_from_config: false,
    engine_only_anomaly: true,
    sentinel_rule: null,
    zero_kind: "UNSUPPORTED",
    zero_hint:
      "Nilai 0 menandakan unit belum berpindah sejak reset DTC atau PID 0x31 tidak didukung ECU.",
    suggested_compares: ["run_time_s", "speed_kmh"],
  },
  {
    key: "v_bat",
    category: "electrical_system",
    category_label: "Kelistrikan & Sistem",
    pid: "ADC",
    label: "Tegangan Aki (Sensor ORION)",
    unit: "V",
    decimals: 2,
    normal_min: 12.2,
    normal_max: 14.8,
    warn_low: 12.2,
    warn_high: 14.8,
    crit_low: null,
    crit_high: 15.2,
    dynamic_crit_low_from_config: true,
    engine_only_anomaly: false,
    sentinel_rule: null,
    zero_kind: null,
    zero_hint: null,
    suggested_compares: ["ecu_v", "rtc_temp_c", "rpm"],
  },
  {
    key: "ecu_v",
    category: "electrical_system",
    category_label: "Kelistrikan & Sistem",
    pid: "0x42",
    label: "Tegangan Modul ECU",
    unit: "V",
    decimals: 2,
    normal_min: 12.0,
    normal_max: 14.6,
    warn_low: 12.0,
    warn_high: 14.8,
    crit_low: null,
    crit_high: 15.2,
    dynamic_crit_low_from_config: false,
    engine_only_anomaly: true,
    sentinel_rule: null,
    zero_kind: null,
    zero_hint: null,
    suggested_compares: ["v_bat", "rpm"],
  },
  {
    key: "adc_raw_mv",
    category: "electrical_system",
    category_label: "Kelistrikan & Sistem",
    pid: "RAW",
    label: "Tegangan Mentah ADC",
    unit: "mV",
    decimals: 0,
    normal_min: 2000,
    normal_max: 3200,
    warn_low: null,
    warn_high: 3250,
    crit_low: null,
    crit_high: null,
    dynamic_crit_low_from_config: false,
    engine_only_anomaly: false,
    sentinel_rule: null,
    zero_kind: null,
    zero_hint: null,
    suggested_compares: ["v_bat", "ecu_v"],
  },
  {
    key: "rssi",
    category: "electrical_system",
    category_label: "Kelistrikan & Sistem",
    pid: "NET",
    label: "Kekuatan Sinyal Wi-Fi",
    unit: "dBm",
    decimals: 0,
    normal_min: -80,
    normal_max: -10,
    warn_low: -85,
    warn_high: null,
    crit_low: -92,
    crit_high: null,
    dynamic_crit_low_from_config: false,
    engine_only_anomaly: false,
    sentinel_rule: null,
    zero_kind: null,
    zero_hint: null,
    suggested_compares: ["buffer_used", "active_ms"],
  },
  {
    key: "active_ms",
    category: "electrical_system",
    category_label: "Kelistrikan & Sistem",
    pid: "SYS",
    label: "Durasi Siklus Aktif Node",
    unit: "ms",
    decimals: 0,
    normal_min: 100,
    normal_max: 2500,
    warn_low: null,
    warn_high: 3000,
    crit_low: null,
    crit_high: 5000,
    dynamic_crit_low_from_config: false,
    engine_only_anomaly: false,
    sentinel_rule: null,
    zero_kind: null,
    zero_hint: null,
    suggested_compares: ["rssi", "buffer_used"],
  },
  {
    key: "buffer_used",
    category: "electrical_system",
    category_label: "Kelistrikan & Sistem",
    pid: "BUF",
    label: "Antrean Buffer Offline",
    unit: "rec",
    decimals: 0,
    normal_min: 0,
    normal_max: 20,
    warn_low: null,
    warn_high: 1,
    crit_low: null,
    crit_high: 20,
    dynamic_crit_low_from_config: false,
    engine_only_anomaly: false,
    sentinel_rule: null,
    zero_kind: null,
    zero_hint: null,
    suggested_compares: ["rssi", "active_ms"],
  },
];

export const OBD_METRIC_REGISTRY: DiagnosticMetricRegistryItem[] = RAW_REGISTRY_DEFS.map((d) => ({
  ...d,
  thresholds: {
    normal_min: d.normal_min,
    normal_max: d.normal_max,
    warn_low: d.warn_low,
    warn_high: d.warn_high,
    crit_low: d.dynamic_crit_low_from_config ? 11.8 : d.crit_low,
    crit_high: d.crit_high,
  },
}));

export function findMetricRegistryItem(key: string): DiagnosticMetricRegistryItem | null {
  const norm = key.trim().toLowerCase();
  return OBD_METRIC_REGISTRY.find((item) => item.key === norm) ?? null;
}

export function formatMetricValue(val: number | null | undefined, decimals = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "-";
  const safeDec = Math.max(0, Math.min(4, Math.floor(decimals)));
  return val.toFixed(safeDec);
}

export function formatMetricDelta(delta: number | null | undefined, decimals = 2): string {
  if (delta === null || delta === undefined || !Number.isFinite(delta)) return "-";
  const safeDec = Math.max(0, Math.min(4, Math.floor(decimals)));
  if (Math.abs(delta) < 1e-9) return (0).toFixed(safeDec);
  const sign = delta > 0 ? "+" : "";
  return `${sign}${delta.toFixed(safeDec)}`;
}

function resolveHeaders(extra?: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = { Accept: "application/json" };
  if (extra) {
    return { ...out, ...extra };
  }
  const token = readStoredAuthToken();
  if (token) {
    out["Authorization"] = `Bearer ${token}`;
  }
  const branchId = readStoredActiveBranchId();
  if (branchId !== null && branchId > 0) {
    out["X-Branch-Id"] = String(Math.floor(branchId));
  }
  return out;
}

export function buildDiagnosticsOverviewQuery(filters?: DiagnosticOverviewFilters): string {
  const params = new URLSearchParams();
  if (filters?.preset) params.set("preset", filters.preset);
  if (filters?.from) params.set("from", filters.from);
  if (filters?.to) params.set("to", filters.to);
  if (filters?.phase && filters.phase !== "ALL") params.set("phase", filters.phase);
  if (filters?.session_id) params.set("session_id", filters.session_id);
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export function buildDiagnosticMetricDetailQuery(
  filters?: DiagnosticMetricDetailFilters,
  includePagination = true,
): string {
  const params = new URLSearchParams();
  if (filters?.preset) params.set("preset", filters.preset);
  if (filters?.from) params.set("from", filters.from);
  if (filters?.to) params.set("to", filters.to);
  if (filters?.phase && filters.phase !== "ALL") params.set("phase", filters.phase);
  if (filters?.session_id) params.set("session_id", filters.session_id);
  if (typeof filters?.boot === "number" && Number.isFinite(filters.boot)) {
    params.set("boot", String(Math.floor(filters.boot)));
  }
  if (typeof filters?.min_val === "number" && Number.isFinite(filters.min_val)) {
    params.set("min_val", String(filters.min_val));
  }
  if (typeof filters?.max_val === "number" && Number.isFinite(filters.max_val)) {
    params.set("max_val", String(filters.max_val));
  }
  if (filters?.anomaly_only) params.set("anomaly_only", "true");
  if (filters?.compare) params.set("compare", filters.compare);
  if (filters?.search && filters.search.trim()) params.set("search", filters.search.trim());
  if (filters?.sort) params.set("sort", filters.sort);
  if (includePagination) {
    if (typeof filters?.page === "number" && Number.isFinite(filters.page)) {
      params.set("page", String(Math.max(1, Math.floor(filters.page))));
    }
    if (typeof filters?.per_page === "number" && [25, 50, 100].includes(filters.per_page)) {
      params.set("per_page", String(filters.per_page));
    }
    if (typeof filters?.max_points === "number" && Number.isFinite(filters.max_points)) {
      params.set("max_points", String(Math.max(60, Math.min(600, Math.floor(filters.max_points)))));
    }
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export async function fetchDiagnosticsOverview(
  apiBase: string,
  unitId: string,
  filters?: DiagnosticOverviewFilters,
  headers?: Record<string, string>,
  signal?: AbortSignal,
): Promise<
  | { ok: true; data: DiagnosticsOverviewResponse }
  | { ok: false; status: number; unauthorized: boolean; message: string }
> {
  const cleanBase = apiBase.replace(/\/+$/, "");
  const url = `${cleanBase}/units/${encodeURIComponent(unitId)}/diagnostics/overview${buildDiagnosticsOverviewQuery(filters)}`;

  try {
    const res = await fetch(url, {
      method: "GET",
      headers: resolveHeaders(headers),
      cache: "no-store",
      ...(signal ? { signal } : {}),
    });

    if (!res.ok) {
      let message = `Gagal memuat ringkasan diagnostik (HTTP ${res.status}).`;
      try {
        const body = (await res.json()) as { message?: string };
        if (body.message) message = body.message;
      } catch {
        // Use HTTP status fallback
      }
      return { ok: false, status: res.status, unauthorized: res.status === 401, message };
    }

    const data = (await res.json()) as DiagnosticsOverviewResponse;
    return { ok: true, data };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      return { ok: false, status: 0, unauthorized: false, message: "Permintaan dibatalkan." };
    }
    return {
      ok: false,
      status: 0,
      unauthorized: false,
      message: "Tidak dapat menghubungi server diagnostik.",
    };
  }
}

export async function fetchDiagnosticMetricDetail(
  apiBase: string,
  unitId: string,
  metricKey: string,
  filters?: DiagnosticMetricDetailFilters,
  headers?: Record<string, string>,
  signal?: AbortSignal,
): Promise<
  | { ok: true; data: DiagnosticMetricDetailResponse }
  | { ok: false; status: number; unauthorized: boolean; message: string }
> {
  const cleanBase = apiBase.replace(/\/+$/, "");
  const url = `${cleanBase}/units/${encodeURIComponent(unitId)}/diagnostics/metrics/${encodeURIComponent(metricKey)}${buildDiagnosticMetricDetailQuery(filters, true)}`;

  try {
    const res = await fetch(url, {
      method: "GET",
      headers: resolveHeaders(headers),
      cache: "no-store",
      ...(signal ? { signal } : {}),
    });

    if (!res.ok) {
      let message = `Gagal memuat detail parameter ${metricKey} (HTTP ${res.status}).`;
      try {
        const body = (await res.json()) as { message?: string };
        if (body.message) message = body.message;
      } catch {
        // Use HTTP status fallback
      }
      return { ok: false, status: res.status, unauthorized: res.status === 401, message };
    }

    const data = (await res.json()) as DiagnosticMetricDetailResponse;
    return { ok: true, data };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      return { ok: false, status: 0, unauthorized: false, message: "Permintaan dibatalkan." };
    }
    return {
      ok: false,
      status: 0,
      unauthorized: false,
      message: "Tidak dapat menghubungi server diagnostik.",
    };
  }
}

export async function downloadDiagnosticMetricCsv(
  apiBase: string,
  unitId: string,
  metricKey: string,
  filters?: DiagnosticMetricDetailFilters,
  headers?: Record<string, string>,
): Promise<{ ok: true } | { ok: false; unauthorized: boolean; message: string }> {
  const cleanBase = apiBase.replace(/\/+$/, "");
  const url = `${cleanBase}/units/${encodeURIComponent(unitId)}/diagnostics/metrics/${encodeURIComponent(metricKey)}/csv${buildDiagnosticMetricDetailQuery(filters, false)}`;
  const safeUnit = unitId.replace(/[^A-Za-z0-9_-]/g, "_");
  const safeMetric = metricKey.replace(/[^A-Za-z0-9_-]/g, "_");
  const finalHeaders = resolveHeaders(headers);
  delete finalHeaders["Accept"];
  const res = await downloadAuthenticatedExport(
    url,
    finalHeaders,
    `orion_${safeUnit}_${safeMetric}.csv`,
  );
  if (res.ok) {
    return { ok: true };
  }
  return {
    ok: false,
    unauthorized: res.status === 401,
    message: res.message ?? `Gagal mengunduh CSV (HTTP ${res.status}).`,
  };
}

function isSimAnomaly(
  meta: DiagnosticMetricRegistryItem,
  value: number,
  engineOn: boolean,
  unitCritV: number,
): boolean {
  if (meta.engine_only_anomaly && !engineOn) return false;
  if (meta.zero_kind !== null && Math.abs(value) < 1e-6) return false;
  const critLow = meta.dynamic_crit_low_from_config ? unitCritV : meta.thresholds.crit_low;
  const lowBound = critLow ?? meta.thresholds.warn_low;
  if (lowBound !== null && value < lowBound) return true;
  const highBound = meta.thresholds.crit_high ?? meta.thresholds.warn_high;
  if (highBound !== null && value > highBound) return true;
  return false;
}

function computePercentile(values: number[], p: number, decimals: number): number {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const pos = (sorted.length - 1) * p;
  const low = Math.floor(pos);
  const high = Math.ceil(pos);
  const raw =
    low === high ? sorted[low]! : sorted[low]! + (sorted[high]! - sorted[low]!) * (pos - low);
  return Number(raw.toFixed(decimals));
}

function sampleSparkline(values: number[], maxCount = 20): number[] {
  if (values.length <= maxCount) return values.slice();
  const out: number[] = [];
  const step = (values.length - 1) / (maxCount - 1);
  for (let i = 0; i < maxCount; i++) {
    const idx = Math.round(i * step);
    out.push(values[Math.min(values.length - 1, Math.max(0, idx))]!);
  }
  return out;
}

function readSimFrameValue(
  frame: Record<string, unknown>,
  meta: DiagnosticMetricRegistryItem,
): number {
  const raw = frame[meta.key];
  let num = typeof raw === "number" && Number.isFinite(raw) ? raw : 0;
  if (meta.sentinel_rule === "lt_zero_to_zero" && num < 0) num = 0;
  if (meta.sentinel_rule === "lte_neg40_to_zero" && num <= -40) num = 0;
  return Number(num.toFixed(meta.decimals));
}

/** Deterministic simulator overview strictly for `SIMULATOR` mode. */
export function buildSimulatorDiagnosticsOverview(
  unit: VehicleUnit,
  filters?: DiagnosticOverviewFilters,
): DiagnosticsOverviewResponse {
  const sim = buildSimulatorDataset(unit, {
    ...(filters?.phase ? { phase: filters.phase } : {}),
    ...(filters?.session_id ? { session_id: filters.session_id } : {}),
  });

  const frames = sim.frames;

  const unitCritV = sim.unit.crit_v;
  const metrics: DiagnosticMetricSummary[] = OBD_METRIC_REGISTRY.map((meta) => {
    const values: number[] = [];
    let nonZeroCount = 0;
    let anomalyCount = 0;
    let sum = 0;
    let min = Infinity;
    let max = -Infinity;
    let latestValue: number | null = null;
    let latestAt: string | null = null;

    for (const f of frames) {
      const val = readSimFrameValue(f as unknown as Record<string, unknown>, meta);
      values.push(val);
      sum += val;
      if (val < min) min = val;
      if (val > max) max = val;
      if (Math.abs(val) > 1e-6) nonZeroCount++;
      if (isSimAnomaly(meta, val, f.engine_on, unitCritV)) anomalyCount++;
      latestValue = val;
      latestAt = f.created_at;
    }

    const status: DiagnosticMetricStatus =
      anomalyCount > 0
        ? "ANOMALY"
        : nonZeroCount > 0
          ? "ACTIVE"
          : meta.zero_kind === "STATIONARY"
            ? "ZERO_STATIONARY"
            : "ZERO_OR_UNSUPPORTED";

    return {
      ...meta,
      thresholds: {
        ...meta.thresholds,
        crit_low: meta.dynamic_crit_low_from_config ? unitCritV : meta.thresholds.crit_low,
      },
      latest_value: latestValue,
      latest_at: latestAt,
      min: values.length > 0 ? Number(min.toFixed(meta.decimals)) : 0,
      avg: values.length > 0 ? Number((sum / values.length).toFixed(meta.decimals)) : 0,
      max: values.length > 0 ? Number(max.toFixed(meta.decimals)) : 0,
      sample_count: values.length,
      non_zero_count: nonZeroCount,
      anomaly_count: anomalyCount,
      status,
      sparkline: sampleSparkline(values, 20),
    };
  });

  return {
    unit: sim.unit,
    filters_applied: {
      preset: filters?.preset ?? "ALL",
      from: filters?.from ?? null,
      to: filters?.to ?? null,
      phase: filters?.phase ?? "ALL",
      session_id: filters?.session_id ?? null,
    },
    meta: {
      total_matched: frames.length,
      engine_on_count: sim.meta.engine_on_count,
      standby_count: sim.meta.standby_count,
      dtc_count: sim.meta.dtc_count,
      can_ok_count: sim.meta.can_ok_count,
      date_min: sim.meta.date_min,
      date_max: sim.meta.date_max,
      auto_windowed: false,
      isSimulator: true,
    },
    sessions: sim.sessions,
    voltage_delta: sim.voltage_delta,
    metrics,
  };
}

/** Deterministic simulator detail strictly for `SIMULATOR` mode. */
export function buildSimulatorMetricDetail(
  unit: VehicleUnit,
  metricKey: string,
  filters?: DiagnosticMetricDetailFilters,
): DiagnosticMetricDetailResponse {
  const metricMeta = findMetricRegistryItem(metricKey) ?? OBD_METRIC_REGISTRY[0]!;
  const compareMeta =
    filters?.compare && filters.compare !== metricMeta.key
      ? findMetricRegistryItem(filters.compare)
      : null;

  const sim = buildSimulatorDataset(unit, {
    ...(filters?.phase ? { phase: filters.phase } : {}),
    ...(filters?.session_id ? { session_id: filters.session_id } : {}),
  });

  const frames = sim.frames;

  const unitCritV = sim.unit.crit_v;
  let prevVal: number | null = null;
  const enriched = frames.map((f) => {
    const val = readSimFrameValue(f as unknown as Record<string, unknown>, metricMeta);
    const delta = prevVal !== null ? Number((val - prevVal).toFixed(metricMeta.decimals)) : null;
    prevVal = val;
    const compareVal = compareMeta
      ? readSimFrameValue(f as unknown as Record<string, unknown>, compareMeta)
      : null;
    const isAnomaly = isSimAnomaly(metricMeta, val, f.engine_on, unitCritV);
    const hasDtc = f.dtc_cnt > 0 || f.mil_on || (f.dtc !== "" && f.dtc !== "NONE");
    return {
      ...f,
      value: val,
      delta,
      compare_value: compareVal,
      is_anomaly: isAnomaly,
      has_dtc: hasDtc,
    };
  });

  const minVal = typeof filters?.min_val === "number" ? filters.min_val : null;
  const maxVal = typeof filters?.max_val === "number" ? filters.max_val : null;
  const anomalyOnly = Boolean(filters?.anomaly_only);
  const searchLower = (filters?.search ?? "").trim().toLowerCase();

  const matched = enriched.filter((row) => {
    if (minVal !== null && row.value < minVal) return false;
    if (maxVal !== null && row.value > maxVal) return false;
    if (anomalyOnly && !row.is_anomaly) return false;
    if (searchLower) {
      const hay = `${row.seq} ${row.boot} ${row.dtc} ${row.created_at}`.toLowerCase();
      if (!hay.includes(searchLower)) return false;
    }
    return true;
  });

  const values = matched.map((r) => r.value);
  const nonZeroCount = values.filter((v) => Math.abs(v) > 1e-6).length;
  const anomalyCount = matched.filter((r) => r.is_anomaly).length;
  const min = values.length > 0 ? Math.min(...values) : 0;
  const max = values.length > 0 ? Math.max(...values) : 0;
  const avg = values.length > 0 ? values.reduce((a, b) => a + b, 0) / values.length : 0;
  const latestRow = matched.length > 0 ? matched[matched.length - 1]! : null;

  const status: DiagnosticMetricStatus =
    anomalyCount > 0
      ? "ANOMALY"
      : nonZeroCount > 0
        ? "ACTIVE"
        : metricMeta.zero_kind === "STATIONARY"
          ? "ZERO_STATIONARY"
          : "ZERO_OR_UNSUPPORTED";

  const includeVDelta =
    metricMeta.key === "v_bat" ||
    metricMeta.key === "ecu_v" ||
    compareMeta?.key === "v_bat" ||
    compareMeta?.key === "ecu_v";

  let voltageDelta: DiagnosticVoltageDelta | null = null;
  if (includeVDelta) {
    const deltas = matched.filter((r) => r.engine_on && r.ecu_v > 0).map((r) => r.v_bat - r.ecu_v);
    if (deltas.length > 0) {
      const dAvg = deltas.reduce((a, b) => a + b, 0) / deltas.length;
      voltageDelta = {
        sample_count: deltas.length,
        min_v: Number(Math.min(...deltas).toFixed(2)),
        avg_v: Number(dAvg.toFixed(2)),
        max_v: Number(Math.max(...deltas).toFixed(2)),
        calibration_warning: Math.abs(dAvg) > 0.35,
      };
    } else {
      voltageDelta = {
        sample_count: 0,
        min_v: 0,
        avg_v: 0,
        max_v: 0,
        calibration_warning: false,
      };
    }
  }

  const sortDir = filters?.sort === "asc" ? "asc" : "desc";
  const sorted = sortDir === "desc" ? matched.slice().reverse() : matched.slice();
  const perPage = filters?.per_page ?? 25;
  const lastPage = Math.max(1, Math.ceil(sorted.length / perPage));
  const currentPage = Math.min(Math.max(1, filters?.page ?? 1), lastPage);
  const startIdx = (currentPage - 1) * perPage;

  const pageRows: DiagnosticMetricLogRow[] = sorted
    .slice(startIdx, startIdx + perPage)
    .map((r) => ({
      id: r.id,
      created_at: r.created_at,
      label_time: r.label_time,
      ts_epoch: r.ts_epoch,
      boot: r.boot,
      seq: r.seq,
      engine_on: r.engine_on,
      can_ok: r.can_ok,
      value: r.value,
      delta: r.delta,
      compare_value: r.compare_value,
      is_anomaly: r.is_anomaly,
      mil_on: r.mil_on,
      dtc_cnt: r.dtc_cnt,
      dtc: r.dtc,
      net_zone: r.net_zone,
      buffer_used: r.buffer_used,
    }));

  const chartSeries: DiagnosticMetricChartPoint[] = matched.map((r) => ({
    id: r.id,
    created_at: r.created_at,
    label_time: r.label_time,
    ts_epoch: r.ts_epoch,
    boot: r.boot,
    seq: r.seq,
    engine_on: r.engine_on,
    value: r.value,
    delta: r.delta,
    compare_value: r.compare_value,
    is_anomaly: r.is_anomaly,
    has_dtc: r.has_dtc,
  }));

  return {
    unit: sim.unit,
    metric: {
      ...metricMeta,
      thresholds: {
        ...metricMeta.thresholds,
        crit_low: metricMeta.dynamic_crit_low_from_config
          ? unitCritV
          : metricMeta.thresholds.crit_low,
      },
    },
    compare_metric: compareMeta,
    filters_applied: {
      preset: filters?.preset ?? "ALL",
      from: filters?.from ?? null,
      to: filters?.to ?? null,
      phase: filters?.phase ?? "ALL",
      session_id: filters?.session_id ?? null,
      boot: filters?.boot ?? null,
      min_val: minVal,
      max_val: maxVal,
      anomaly_only: anomalyOnly,
      compare: compareMeta ? compareMeta.key : null,
      search: searchLower || null,
      sort: sortDir,
      page: currentPage,
      per_page: perPage,
      max_points: filters?.max_points ?? 400,
    },
    sessions: sim.sessions,
    meta: {
      total_in_window: frames.length,
      total_matched: matched.length,
      chart_points: chartSeries.length,
      downsampled: false,
      date_min: matched[0]?.created_at ?? null,
      date_max: matched[matched.length - 1]?.created_at ?? null,
      auto_windowed: false,
      isSimulator: true,
    },
    stats: {
      sample_count: matched.length,
      non_zero_count: nonZeroCount,
      anomaly_count: anomalyCount,
      latest: latestRow ? latestRow.value : null,
      latest_at: latestRow ? latestRow.created_at : null,
      min: Number(min.toFixed(metricMeta.decimals)),
      avg: Number(avg.toFixed(metricMeta.decimals)),
      max: Number(max.toFixed(metricMeta.decimals)),
      p95: computePercentile(values, 0.95, metricMeta.decimals),
      status,
      voltage_delta: voltageDelta,
    },
    chart_series: chartSeries,
    logs: {
      data: pageRows,
      current_page: currentPage,
      per_page: perPage,
      total: matched.length,
      last_page: lastPage,
    },
  };
}
