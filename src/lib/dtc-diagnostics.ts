import type { VehicleUnit } from "@/data/mockTelemetry";
import { downloadAuthenticatedExport } from "@/lib/orion-auth";

export type DtcSystem = "P" | "C" | "B" | "U";
export type DtcSeverity = "critical" | "warning" | "info";
export type DtcStatus = "active" | "acknowledged" | "cleared";

export interface DtcDecodedInfo {
  code: string;
  system: DtcSystem;
  system_label: string;
  title_id: string;
  standard_label: string;
  severity_default: DtcSeverity;
  possible_causes: string[];
  impact: string;
  recommended_action: string;
  is_exact_match: boolean;
}

export interface DtcFreezeFrame {
  v_bat?: number;
  ecu_v?: number;
  temp_c?: number;
  rtc_temp_c?: number;
  rpm?: number;
  speed_kmh?: number;
  engine_on?: boolean;
  mil_on?: boolean;
  rssi?: number;
  can_ok?: boolean;
  dtc_cnt?: number;
  net_zone?: string;
  boot?: number;
  seq?: number;
  captured_at?: string;
}

export interface DtcEventRecord {
  id: number;
  branch_id: number | null;
  branch_code?: string | null;
  branch_name?: string | null;
  vehicle_id: string;
  unit_id: string;
  bay?: string | null;
  model?: string | null;
  code: string;
  system: DtcSystem;
  severity: DtcSeverity;
  status: DtcStatus;
  first_seen_at: string | null;
  last_seen_at: string | null;
  cleared_at: string | null;
  first_seen_wib: string | null;
  last_seen_wib: string | null;
  cleared_wib: string | null;
  duration_minutes: number;
  occurrence_count: number;
  freeze_frame: DtcFreezeFrame | null;
  acknowledged_by: number | null;
  acknowledged_by_name?: string | null;
  acknowledged_at: string | null;
  acknowledged_wib: string | null;
  resolution_note: string | null;
  ticket_id: number | null;
  ticket_code?: string | null;
  ticket_status?: string | null;
  decoded: DtcDecodedInfo;
}

export interface DtcTopCode {
  code: string;
  system: DtcSystem;
  title_id: string;
  severity_default: DtcSeverity;
  event_count: number;
  total_occurrences: number;
}

export interface DtcSummaryResponse {
  active_count: number;
  acknowledged_count: number;
  open_count: number;
  critical_count: number;
  warning_count: number;
  recurring_count: number;
  cleared_7d_count: number;
  top_codes: DtcTopCode[];
  generated_at_wib?: string;
}

export interface DtcPaginatedResponse {
  data: DtcEventRecord[];
  current_page: number;
  last_page: number;
  per_page: number;
  total: number;
}

export interface DtcDetailResponse {
  event: DtcEventRecord;
  unit_history: DtcEventRecord[];
}

export interface DtcListFilters {
  branch_id?: string;
  search?: string;
  system?: string;
  severity?: string;
  status?: string;
  from?: string;
  to?: string;
  page?: number;
  per_page?: number;
}

export const DTC_SYSTEM_LABELS: Record<DtcSystem, string> = {
  P: "Powertrain",
  C: "Chassis",
  B: "Body",
  U: "Network",
};

export const DTC_SEVERITY_LABELS: Record<DtcSeverity, string> = {
  critical: "Kritis",
  warning: "Peringatan",
  info: "Info",
};

export const DTC_STATUS_LABELS: Record<DtcStatus, string> = {
  active: "Aktif",
  acknowledged: "Ditangani",
  cleared: "Cleared",
};

const LOCAL_DTC_DICT: Record<
  string,
  Omit<DtcDecodedInfo, "code" | "system" | "system_label" | "is_exact_match">
> = {
  P0300: {
    title_id: "Misfire acak terdeteksi pada beberapa silinder",
    standard_label: "Random/Multiple Cylinder Misfire Detected",
    severity_default: "critical",
    possible_causes: [
      "Busi aus atau koil pengapian lemah",
      "Kebocoran vakum atau tekanan BBM rendah",
      "Kualitas bahan bakar menurun pada unit stok lama",
    ],
    impact: "Mesin bergetar keras, tenaga turun, dan berpotensi merusak catalytic converter.",
    recommended_action:
      "Hindari akselerasi tinggi, cek koil/busi, dan jadwalkan servis di workshop.",
  },
  P0562: {
    title_id: "Tegangan sistem kelistrikan terlalu rendah",
    standard_label: "System Voltage Low",
    severity_default: "critical",
    possible_causes: [
      "Aki 12V lemah/soak di stock yard",
      "Alternator tidak mengisi normal",
      "Terminal aki kendur atau terkorosi",
    ],
    impact: "Risiko gagal starter dan munculnya kode DTC berantai pada modul elektronik.",
    recommended_action: "Ukur tegangan terminal aki lalu lakukan pengisian atau uji beban aki.",
  },
  P0133: {
    title_id: "Respons sensor oksigen (O2) Bank 1 Sensor 1 lambat",
    standard_label: "O2 Sensor Circuit Slow Response (Bank 1 Sensor 1)",
    severity_default: "warning",
    possible_causes: [
      "Sensor O2 mulai aus/terkontaminasi",
      "Kebocoran pada manifold knalpot",
      "Konektor kabel O2 teroksidasi",
    ],
    impact: "Koreksi bahan bakar closed-loop melambat dan konsumsi BBM dapat meningkat.",
    recommended_action:
      "Periksa kebocoran knalpot, kabel O2, dan grafik tegangan sensor saat panas.",
  },
  U0100: {
    title_id: "Kehilangan komunikasi dengan ECU mesin (ECM/PCM)",
    standard_label: "Lost Communication With ECM/PCM A",
    severity_default: "critical",
    possible_causes: [
      "Tegangan aki terlalu rendah",
      "Sekring/relay utama ECU bermasalah",
      "Kabel bus CAN antar modul terganggu",
    ],
    impact: "Kendaraan gagal distarter atau panel instrumen kehilangan data mesin.",
    recommended_action: "Periksa tegangan aki, sekring utama, dan kontinuitas jaringan CAN.",
  },
  PENDING: {
    title_id: "Kode DTC pending terdeteksi pada ECU (Mode 0x03/0x07/0x0A kosong)",
    standard_label: "Pending / Silent Diagnostic Trouble Code",
    severity_default: "warning",
    possible_causes: [
      "Gangguan transien tercatat di Mode 0x07 atau permanen di Mode 0x0A",
      "Kode spesifik pabrikan memerlukan pemindaian UDS",
      "Tegangan aki sempat turun saat starter",
    ],
    impact: "Berpotensi menjadi DTC aktif permanen bila gangguan berulang.",
    recommended_action: "Periksa ulang menggunakan scanner dealer MUT-III saat masuk bay PDI.",
  },
};

export function decodeDtcClient(rawCode: string): DtcDecodedInfo {
  const code = rawCode.trim().toUpperCase() || "PENDING";
  const char = code[0];
  const system: DtcSystem = char === "C" || char === "B" || char === "U" ? char : "P";
  const systemLabelMap: Record<DtcSystem, string> = {
    P: "Powertrain (Mesin & Transmisi)",
    C: "Chassis (ABS, Rem & Kemudi)",
    B: "Body (Kabin, Airbag & Kelistrikan Bodi)",
    U: "Network (Komunikasi Bus CAN)",
  };

  const exact = LOCAL_DTC_DICT[code];
  if (exact) {
    return {
      code,
      system,
      system_label: systemLabelMap[system],
      ...exact,
      is_exact_match: true,
    };
  }

  const defaultSeverity: DtcSeverity =
    system === "B" ? "info" : system === "P" ? "warning" : "critical";

  return {
    code,
    system,
    system_label: systemLabelMap[system],
    title_id: `Kode gangguan sistem ${DTC_SYSTEM_LABELS[system]} (${code})`,
    standard_label: `SAE J2012 ${DTC_SYSTEM_LABELS[system]} Code ${code}`,
    severity_default: defaultSeverity,
    possible_causes: [
      "Konektor sensor atau aktuator terkait kotor/longgar",
      "Tegangan suplai aki tidak stabil",
      "Pembacaan modul di luar ambang batas ECU",
    ],
    impact: "Perlu verifikasi teknisi sebelum unit diserahkan ke pelanggan.",
    recommended_action: "Cek data freeze-frame lalu lakukan pemindaian lanjutan di bay workshop.",
    is_exact_match: false,
  };
}

export function formatDtcDuration(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  if (safe < 60) return `${safe} mnt`;
  const hours = Math.floor(safe / 60);
  const remMin = safe % 60;
  if (hours < 24) return remMin > 0 ? `${hours} jam ${remMin} mnt` : `${hours} jam`;
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days} hari ${remHours} jam` : `${days} hari`;
}

export function formatWibTimestamp(isoOrRaw?: string | null): string {
  if (!isoOrRaw) return "-";
  if (isoOrRaw.endsWith("WIB")) return isoOrRaw;
  const date = new Date(isoOrRaw);
  if (Number.isNaN(date.getTime())) return isoOrRaw;
  const formatted = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);
  return `${formatted.replace(/\./g, ":")} WIB`;
}

function buildFilterQuery(filters?: DtcListFilters): string {
  const params = new URLSearchParams();
  if (!filters) return "";
  if (filters.branch_id && filters.branch_id !== "ALL") params.set("branch_id", filters.branch_id);
  if (filters.search?.trim()) params.set("search", filters.search.trim());
  if (filters.system && filters.system !== "ALL") params.set("system", filters.system);
  if (filters.severity && filters.severity !== "ALL") params.set("severity", filters.severity);
  if (filters.status && filters.status !== "ALL") params.set("status", filters.status);
  if (filters.from?.trim()) params.set("from", filters.from.trim());
  if (filters.to?.trim()) params.set("to", filters.to.trim());
  if (filters.page && filters.page > 0) params.set("page", String(filters.page));
  if (filters.per_page && filters.per_page > 0) params.set("per_page", String(filters.per_page));
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export async function fetchDtcSummary(
  apiBase: string,
  headers: Record<string, string>,
  branchId?: string,
): Promise<
  { ok: true; data: DtcSummaryResponse } | { ok: false; status: number; message: string }
> {
  const qs = branchId && branchId !== "ALL" ? `?branch_id=${encodeURIComponent(branchId)}` : "";
  try {
    const res = await fetch(`${apiBase.replace(/\/+$/, "")}/dtc/summary${qs}`, {
      method: "GET",
      headers: { Accept: "application/json", ...headers },
      cache: "no-store",
    });
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        message: `Gagal memuat ringkasan DTC (HTTP ${res.status}).`,
      };
    }
    return { ok: true, data: (await res.json()) as DtcSummaryResponse };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      message: err instanceof Error ? err.message : "Gagal menghubungi server DTC.",
    };
  }
}

export async function fetchDtcActive(
  apiBase: string,
  headers: Record<string, string>,
  filters?: DtcListFilters,
): Promise<
  { ok: true; data: DtcPaginatedResponse } | { ok: false; status: number; message: string }
> {
  try {
    const res = await fetch(
      `${apiBase.replace(/\/+$/, "")}/dtc/active${buildFilterQuery(filters)}`,
      {
        method: "GET",
        headers: { Accept: "application/json", ...headers },
        cache: "no-store",
      },
    );
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        message: `Gagal memuat DTC aktif (HTTP ${res.status}).`,
      };
    }
    return { ok: true, data: (await res.json()) as DtcPaginatedResponse };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      message: err instanceof Error ? err.message : "Gagal menghubungi server DTC.",
    };
  }
}

export async function fetchDtcLogs(
  apiBase: string,
  headers: Record<string, string>,
  filters?: DtcListFilters,
): Promise<
  { ok: true; data: DtcPaginatedResponse } | { ok: false; status: number; message: string }
> {
  try {
    const res = await fetch(`${apiBase.replace(/\/+$/, "")}/dtc/logs${buildFilterQuery(filters)}`, {
      method: "GET",
      headers: { Accept: "application/json", ...headers },
      cache: "no-store",
    });
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        message: `Gagal memuat log riwayat DTC (HTTP ${res.status}).`,
      };
    }
    return { ok: true, data: (await res.json()) as DtcPaginatedResponse };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      message: err instanceof Error ? err.message : "Gagal menghubungi server DTC.",
    };
  }
}

export async function fetchDtcDetail(
  apiBase: string,
  headers: Record<string, string>,
  id: number,
): Promise<{ ok: true; data: DtcDetailResponse } | { ok: false; status: number; message: string }> {
  try {
    const res = await fetch(`${apiBase.replace(/\/+$/, "")}/dtc/${id}`, {
      method: "GET",
      headers: { Accept: "application/json", ...headers },
      cache: "no-store",
    });
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        message: `Gagal memuat detail DTC (HTTP ${res.status}).`,
      };
    }
    return { ok: true, data: (await res.json()) as DtcDetailResponse };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      message: err instanceof Error ? err.message : "Gagal memuat detail DTC.",
    };
  }
}

export async function acknowledgeDtcEvent(
  apiBase: string,
  headers: Record<string, string>,
  id: number,
  resolutionNote: string,
): Promise<{ ok: true; event: DtcEventRecord } | { ok: false; message: string }> {
  try {
    const res = await fetch(`${apiBase.replace(/\/+$/, "")}/dtc/${id}/acknowledge`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...headers,
      },
      body: JSON.stringify({ resolution_note: resolutionNote }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      event?: DtcEventRecord;
      message?: string;
    };
    if (!res.ok || !body.event) {
      return {
        ok: false,
        message: body.message ?? `Gagal menandai DTC (HTTP ${res.status}).`,
      };
    }
    return { ok: true, event: body.event };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "Gagal menghubungi server.",
    };
  }
}

export async function createDtcTicket(
  apiBase: string,
  headers: Record<string, string>,
  id: number,
  payload?: { assigned_to?: string; handover_note?: string },
): Promise<
  { ok: true; event: DtcEventRecord; ticketCode: string } | { ok: false; message: string }
> {
  try {
    const res = await fetch(`${apiBase.replace(/\/+$/, "")}/dtc/${id}/ticket`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...headers,
      },
      body: JSON.stringify(payload ?? {}),
    });
    const body = (await res.json().catch(() => ({}))) as {
      event?: DtcEventRecord;
      ticket?: { ticket_code?: string };
      message?: string;
    };
    if (!res.ok || !body.event) {
      return {
        ok: false,
        message: body.message ?? `Gagal membuat tiket servis (HTTP ${res.status}).`,
      };
    }
    return {
      ok: true,
      event: body.event,
      ticketCode: body.ticket?.ticket_code ?? body.event.ticket_code ?? "TKT-DTC",
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "Gagal membuat tiket servis.",
    };
  }
}

export async function downloadDtcLogsCsv(
  apiBase: string,
  headers: Record<string, string>,
  filters?: DtcListFilters,
): Promise<{ ok: boolean; status: number; message?: string }> {
  const url = `${apiBase.replace(/\/+$/, "")}/dtc/logs/export${buildFilterQuery(filters)}`;
  return downloadAuthenticatedExport(url, headers, "orion_dtc_logs.csv");
}

/**
 * Membangun dataset demo lokal untuk mode SIMULATOR (tidak pernah dipakai di LIVE_API).
 */
export function buildSimulatorDtcDataset(units: VehicleUnit[]): DtcEventRecord[] {
  const items: DtcEventRecord[] = [];
  let idSeq = 1;

  for (const unit of units) {
    const dtcCnt = unit.telemetry.dtc_cnt ?? 0;
    const rawCode = (unit.telemetry.dtc ?? "").trim().toUpperCase();
    if (dtcCnt > 0 || (rawCode && rawCode !== "NONE")) {
      const code =
        rawCode && rawCode !== "NONE" ? (rawCode.split(/[,\s;]+/)[0] ?? "PENDING") : "PENDING";
      const decoded = decodeDtcClient(code);
      items.push({
        id: idSeq++,
        branch_id: 1,
        branch_code: "SIM-YARD",
        branch_name: "Mode Simulator Lokal",
        vehicle_id: unit.unit_id,
        unit_id: unit.unit_id,
        bay: unit.bay,
        model: unit.model,
        code: decoded.code,
        system: decoded.system,
        severity: decoded.severity_default,
        status: "active",
        first_seen_at: new Date(Date.now() - 85 * 60_000).toISOString(),
        last_seen_at: new Date(Date.now() - 2 * 60_000).toISOString(),
        cleared_at: null,
        first_seen_wib: formatWibTimestamp(new Date(Date.now() - 85 * 60_000).toISOString()),
        last_seen_wib: formatWibTimestamp(new Date(Date.now() - 2 * 60_000).toISOString()),
        cleared_wib: null,
        duration_minutes: 83,
        occurrence_count: Math.max(2, dtcCnt),
        freeze_frame: {
          v_bat: unit.telemetry.v_bat,
          ecu_v: unit.telemetry.ecu_v ?? 0,
          temp_c: unit.telemetry.temp_c,
          rtc_temp_c: unit.telemetry.rtc_temp_c,
          rpm: unit.telemetry.rpm,
          speed_kmh: unit.telemetry.speed_kmh ?? 0,
          engine_on: unit.telemetry.engine_on,
          mil_on: Boolean(unit.telemetry.mil_on),
          rssi: unit.telemetry.rssi,
          can_ok: Boolean(unit.telemetry.can_ok),
          dtc_cnt: dtcCnt,
          net_zone: unit.telemetry.net_zone ?? "YARD",
          boot: unit.telemetry.boot,
          seq: unit.telemetry.seq ?? 0,
        },
        acknowledged_by: null,
        acknowledged_by_name: null,
        acknowledged_at: null,
        acknowledged_wib: null,
        resolution_note: null,
        ticket_id: null,
        ticket_code: null,
        ticket_status: null,
        decoded,
      });
    }
  }

  return items;
}
