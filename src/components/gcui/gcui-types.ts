import { EXPANDED_YARD_UNITS } from "@/data/mockTelemetry";

export type GcuiViewId =
  "overview" | "fleet" | "monitoring" | "warmup" | "diagnostics" | "dtc" | "presence" | "config";

export interface GcuiNavItem {
  id: GcuiViewId;
  label: string;
  shortLabel: string;
  description: string;
}

export interface GcuiNavGroup {
  id: "monitoring" | "operations" | "system";
  label: string;
  items: GcuiNavItem[];
}

export const GCUI_NAV_GROUPS: GcuiNavGroup[] = [
  {
    id: "monitoring",
    label: "Pemantauan",
    items: [
      {
        id: "overview",
        label: "Ringkasan",
        shortLabel: "Ringkasan",
        description: "Ringkasan kondisi armada, peringatan aktif, dan tren tegangan aki 12V",
      },
      {
        id: "fleet",
        label: "Inventaris Armada",
        shortLabel: "Armada",
        description: "Tabel sumber daya kendaraan, filter status, dan detail unit",
      },
      {
        id: "monitoring",
        label: "Monitoring & Topologi",
        shortLabel: "Monitoring",
        description: "Grafik deret waktu Cloud Monitoring dan topologi kelistrikan unit",
      },
    ],
  },
  {
    id: "operations",
    label: "Operasional",
    items: [
      {
        id: "warmup",
        label: "Antrean Pemanasan",
        shortLabel: "Pemanasan",
        description: "Prioritas pemanasan mesin dan estimasi sisa waktu aman baterai",
      },
      {
        id: "diagnostics",
        label: "Diagnostik OBD-II",
        shortLabel: "OBD-II",
        description: "Parameter mesin CAN bus ISO 15765-4 dan kode gangguan DTC",
      },
      {
        id: "dtc",
        label: "DTC Diagnostics",
        shortLabel: "DTC",
        description: "Daftar kode DTC aktif, dekoder SAE J2012, dan log riwayat penanganan",
      },
      {
        id: "presence",
        label: "Kehadiran & Log",
        shortLabel: "Kehadiran",
        description: "Riwayat keluar-masuk gerbang gudang dan log audit sistem",
      },
    ],
  },
  {
    id: "system",
    label: "Sistem",
    items: [
      {
        id: "config",
        label: "Konfigurasi & Kalibrasi",
        shortLabel: "Konfigurasi",
        description: "Parameter sleep ESP32, Piggyback ACK, kalibrasi ADC, dan koneksi API",
      },
    ],
  },
];

export const GCUI_VIEW_META: Record<
  GcuiViewId,
  { groupLabel: string; title: string; subtitle: string }
> = {
  overview: {
    groupLabel: "Pemantauan",
    title: "Ringkasan Armada",
    subtitle: "Status kesehatan aki 12V, peringatan prioritas, dan aktivitas gudang stok",
  },
  fleet: {
    groupLabel: "Pemantauan",
    title: "Inventaris Armada",
    subtitle: "Daftar seluruh node ORION terpasang lengkap dengan status koneksi dan voltase",
  },
  monitoring: {
    groupLabel: "Pemantauan",
    title: "Monitoring & Topologi",
    subtitle: "Inspeksi grafik tegangan aki, konsumsi daya ESP32, dan skema jalur kelistrikan",
  },
  warmup: {
    groupLabel: "Operasional",
    title: "Antrean Pemanasan",
    subtitle: "Urutan prioritas pemanasan mesin berdasarkan laju penurunan tegangan dan SOC 25°C",
  },
  diagnostics: {
    groupLabel: "Operasional",
    title: "Diagnostik OBD-II",
    subtitle: "Pembacaan parameter mesin Mode 01 dan daftar kode DTC Read-Only",
  },
  dtc: {
    groupLabel: "Operasional",
    title: "DTC Diagnostics",
    subtitle: "Siklus hidup kode gangguan SAE J2012, freeze-frame, dan log riwayat teknisi",
  },
  presence: {
    groupLabel: "Operasional",
    title: "Kehadiran & Log Audit",
    subtitle: "Pelacakan zona jaringan gerbang serta jejak log operasional sistem",
  },
  config: {
    groupLabel: "Sistem",
    title: "Konfigurasi & Kalibrasi",
    subtitle: "Pengaturan NVS node, kalibrasi regresi ADC SOP C.1, dan sumber data API",
  },
};

const VIEW_ALIASES: Record<string, GcuiViewId> = {
  overview: "overview",
  ringkasan: "overview",
  fleet: "fleet",
  armada: "fleet",
  monitoring: "monitoring",
  topologi: "monitoring",
  showroom: "monitoring",
  warmup: "warmup",
  pemanasan: "warmup",
  diagnostics: "diagnostics",
  obd: "diagnostics",
  dtc: "dtc",
  presence: "presence",
  kehadiran: "presence",
  logs: "presence",
  config: "config",
  konfigurasi: "config",
};

export interface GcuiSearchResolution {
  view: GcuiViewId | null;
  unitId: string | null;
  requires12Scale: boolean;
}

/**
 * Pure parser for `/gcui/dashboard?view=...&unit=...` query parameters.
 */
export function parseGcuiSearchParams(search: string): GcuiSearchResolution {
  const raw = search.startsWith("?") ? search.slice(1) : search;
  const params = new URLSearchParams(raw);
  const rawView = (params.get("view") ?? params.get("module"))?.trim().toLowerCase() ?? "";
  const rawUnit = params.get("unit")?.trim().toUpperCase() ?? "";

  const view = VIEW_ALIASES[rawView] ?? null;

  let unitId: string | null = null;
  let requires12Scale = false;
  if (rawUnit) {
    const matchedIdx = EXPANDED_YARD_UNITS.findIndex(
      (u) => u.unit_id.toUpperCase() === rawUnit || u.bay.toUpperCase() === rawUnit,
    );
    if (matchedIdx >= 0) {
      unitId = EXPANDED_YARD_UNITS[matchedIdx]!.unit_id;
      requires12Scale = matchedIdx >= 3;
    } else if (/^(?:MITSUBISHI|ORION)-[A-Z0-9_-]{2,48}$/.test(rawUnit)) {
      unitId = rawUnit;
    }
  }

  return { view, unitId, requires12Scale };
}

/**
 * Builds a shareable Google Cloud Console deep-link URL for a given unit and view.
 */
export function buildGcuiDeepLinkUrl(
  unitId: string,
  view: GcuiViewId = "monitoring",
  origin?: string,
): string {
  const base =
    origin ?? (typeof window !== "undefined" ? window.location.origin : "http://localhost:8080");
  return `${base}/gcui/dashboard?view=${encodeURIComponent(view)}&unit=${encodeURIComponent(unitId)}`;
}
