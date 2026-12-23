import { isLaravelApiUrl, resolveLaravelApiBase } from "@/lib/orion-auth";

export type DashboardUiId = "gcui" | "classic";
export type DashboardUiSource = "server" | "local" | "default";

export const PRIMARY_UI_STORAGE_KEY = "orion_primary_dashboard_ui";
export const PRIMARY_UI_META_STORAGE_KEY = "orion_primary_dashboard_ui_meta";

function resolveEnvDefaultUi(): DashboardUiId {
  try {
    const raw = (import.meta.env as Record<string, string | undefined> | undefined)?.[
      "VITE_DEFAULT_PRIMARY_UI"
    ];
    if (typeof raw === "string" && raw.trim().toLowerCase() === "classic") {
      return "classic";
    }
  } catch {
    // Ignore env read issues outside Vite runtime
  }
  return "gcui";
}

export const DEFAULT_PRIMARY_DASHBOARD_UI: DashboardUiId = resolveEnvDefaultUi();

export interface DashboardUiOptionMeta {
  id: DashboardUiId;
  label: string;
  shortLabel: string;
  route: "/gcui/dashboard" | "/classic";
  description: string;
  badgeText: string;
}

export const DASHBOARD_UI_OPTIONS: ReadonlyArray<DashboardUiOptionMeta> = [
  {
    id: "gcui",
    label: "Google Cloud Console UI",
    shortLabel: "Cloud Console",
    route: "/gcui/dashboard",
    badgeText: "Mode Terang Default · Enterprise",
    description:
      "Antarmuka konsol operasional bergaya Google Cloud dengan sidebar, tabel inventaris cepat, laci inspeksi unit, dan grafik monitoring.",
  },
  {
    id: "classic",
    label: "HMI Klasik (Taktis Otomotif)",
    shortLabel: "HMI Klasik",
    route: "/classic",
    badgeText: "Instrumen Bengkel · Peta CAD 2D",
    description:
      "Antarmuka ruang kontrol otomotif dengan header modul 01-06, peta topologi kelistrikan langsung, kartu armada 3-kolom, dan pengukur OBD-II.",
  },
];

export function parseDashboardUiId(value: unknown): DashboardUiId | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  if (normalized === "gcui" || normalized === "classic") {
    return normalized;
  }
  return null;
}

export function parseDashboardUiQueryOverride(search: string): DashboardUiId | null {
  const raw = search.startsWith("?") ? search.slice(1) : search;
  if (!raw) return null;
  const params = new URLSearchParams(raw);
  return parseDashboardUiId(params.get("ui"));
}

export function resolveUiSettingsEndpointUrl(apiUrl?: string): string {
  const trimmed = (apiUrl ?? "").trim();
  if (trimmed) {
    if (isLaravelApiUrl(trimmed)) {
      const explicitLaravelBase = resolveLaravelApiBase(trimmed);
      if (explicitLaravelBase) {
        return `${explicitLaravelBase}/ui-settings`;
      }
    }
    if (/get_(?:data|live_status)\.php(?:\?.*)?$/i.test(trimmed)) {
      return trimmed.replace(/get_(?:data|live_status)\.php(?:\?.*)?$/i, "ui_settings.php");
    }
    try {
      const parsed = new URL(trimmed);
      parsed.pathname = parsed.pathname.replace(/\/[^/]*$/, "/ui_settings.php");
      parsed.search = "";
      parsed.hash = "";
      return parsed.toString();
    } catch {
      return trimmed.replace(/\/[^/]*$/, "/ui_settings.php");
    }
  }

  const laravelBase = resolveLaravelApiBase();
  if (laravelBase) {
    return `${laravelBase}/ui-settings`;
  }

  if (typeof window !== "undefined" && /^https?:$/i.test(window.location.protocol)) {
    return `${window.location.origin}/dipo_api/ui_settings.php`;
  }

  return "/dipo_api/ui_settings.php";
}

export interface CachedPrimaryUiState {
  ui: DashboardUiId;
  source: DashboardUiSource;
  updatedAt: string | null;
}

export function readCachedPrimaryUi(): CachedPrimaryUiState {
  if (typeof window === "undefined") {
    return { ui: DEFAULT_PRIMARY_DASHBOARD_UI, source: "default", updatedAt: null };
  }
  try {
    const rawUi = window.localStorage.getItem(PRIMARY_UI_STORAGE_KEY);
    const parsedUi = parseDashboardUiId(rawUi);
    if (!parsedUi) {
      return { ui: DEFAULT_PRIMARY_DASHBOARD_UI, source: "default", updatedAt: null };
    }
    let source: DashboardUiSource = "local";
    let updatedAt: string | null = null;
    const rawMeta = window.localStorage.getItem(PRIMARY_UI_META_STORAGE_KEY);
    if (rawMeta) {
      try {
        const meta = JSON.parse(rawMeta) as { source?: unknown; updatedAt?: unknown };
        if (meta.source === "server" || meta.source === "local" || meta.source === "default") {
          source = meta.source;
        }
        if (typeof meta.updatedAt === "string") {
          updatedAt = meta.updatedAt;
        }
      } catch {
        // Ignore corrupt metadata
      }
    }
    return { ui: parsedUi, source, updatedAt };
  } catch {
    return { ui: DEFAULT_PRIMARY_DASHBOARD_UI, source: "default", updatedAt: null };
  }
}

export function writeCachedPrimaryUi(
  ui: DashboardUiId,
  source: DashboardUiSource,
  updatedAt?: string | null,
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PRIMARY_UI_STORAGE_KEY, ui);
    window.localStorage.setItem(
      PRIMARY_UI_META_STORAGE_KEY,
      JSON.stringify({ source, updatedAt: updatedAt ?? null }),
    );
  } catch {
    // Ignore storage write errors in restricted browsing modes
  }
}

export function getDashboardUiMeta(ui: DashboardUiId): DashboardUiOptionMeta {
  return DASHBOARD_UI_OPTIONS.find((item) => item.id === ui) ?? DASHBOARD_UI_OPTIONS[0]!;
}

export type CrossUiModuleId = "01" | "02" | "03" | "04" | "05" | "06" | "07";
export type CrossUiGcuiViewId =
  "overview" | "fleet" | "monitoring" | "warmup" | "diagnostics" | "dtc" | "presence" | "config";
export type CrossUiDataSource = "SIMULATOR" | "LIVE_API";
export type CrossUiFleetScale = 3 | 12;

const MODULE_TO_GCUI_VIEW: Record<CrossUiModuleId, CrossUiGcuiViewId> = {
  "01": "monitoring",
  "02": "fleet",
  "03": "warmup",
  "04": "diagnostics",
  "05": "presence",
  "06": "config",
  "07": "dtc",
};

const GCUI_VIEW_TO_MODULE: Record<CrossUiGcuiViewId, CrossUiModuleId> = {
  overview: "01",
  monitoring: "01",
  fleet: "02",
  warmup: "03",
  diagnostics: "04",
  dtc: "07",
  presence: "05",
  config: "06",
};

const GCUI_VIEW_CONTEXT_LABELS: Record<CrossUiGcuiViewId, string> = {
  overview: "Ringkasan Armada",
  fleet: "Inventaris Armada",
  monitoring: "Monitoring & Topologi",
  warmup: "Antrean Pemanasan",
  diagnostics: "Diagnostik OBD-II",
  dtc: "DTC Diagnostics",
  presence: "Kehadiran & Log",
  config: "Konfigurasi & Kalibrasi",
};

const CLASSIC_MODULE_CONTEXT_LABELS: Record<CrossUiModuleId, string> = {
  "01": "Menu 01 · Topologi",
  "02": "Menu 02 · Armada",
  "03": "Menu 03 · Pemanasan",
  "04": "Menu 04 · Diagnostik",
  "05": "Menu 05 · Presensi",
  "06": "Menu 06 · Konfigurasi",
  "07": "Menu 07 · DTC Diagnostics",
};

export function mapModuleToGcuiView(moduleId: CrossUiModuleId): CrossUiGcuiViewId {
  return MODULE_TO_GCUI_VIEW[moduleId];
}

export function mapGcuiViewToModule(view: CrossUiGcuiViewId): CrossUiModuleId {
  return GCUI_VIEW_TO_MODULE[view];
}

export function getCrossUiContextLabel(
  targetUi: DashboardUiId,
  opts?: {
    moduleId?: CrossUiModuleId | undefined;
    gcuiView?: CrossUiGcuiViewId | undefined;
  },
): string {
  if (targetUi === "gcui") {
    const view =
      opts?.gcuiView ?? (opts?.moduleId ? mapModuleToGcuiView(opts.moduleId) : "overview");
    return GCUI_VIEW_CONTEXT_LABELS[view];
  }
  const moduleId = opts?.moduleId ?? (opts?.gcuiView ? mapGcuiViewToModule(opts.gcuiView) : "01");
  return CLASSIC_MODULE_CONTEXT_LABELS[moduleId];
}

export function buildCrossUiSwitchPath(
  targetUi: DashboardUiId,
  opts?: {
    unitId?: string | undefined;
    moduleId?: CrossUiModuleId | undefined;
    gcuiView?: CrossUiGcuiViewId | undefined;
    dataSource?: CrossUiDataSource | undefined;
    fleetScale?: CrossUiFleetScale | undefined;
  },
): string {
  const base = targetUi === "gcui" ? "/gcui/dashboard" : "/classic";
  const params = new URLSearchParams();

  if (targetUi === "gcui") {
    const view =
      opts?.gcuiView ?? (opts?.moduleId ? mapModuleToGcuiView(opts.moduleId) : undefined);
    if (view) {
      params.set("view", view);
    }
  } else {
    const mod = opts?.moduleId ?? (opts?.gcuiView ? mapGcuiViewToModule(opts.gcuiView) : undefined);
    if (mod) {
      params.set("module", mod);
    }
  }

  const trimmedUnit = opts?.unitId?.trim();
  if (trimmedUnit) {
    params.set("unit", trimmedUnit);
  }

  if (opts?.dataSource) {
    params.set("source", opts.dataSource === "LIVE_API" ? "live" : "sim");
    if (opts.dataSource === "SIMULATOR" && opts.fleetScale) {
      params.set("scale", String(opts.fleetScale));
    }
  }

  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}
