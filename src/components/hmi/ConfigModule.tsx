import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import * as m from "motion/react-m";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  History,
  Link2,
  Link2Off,
  Monitor,
  RefreshCw,
  RotateCcw,
  Search,
  Sliders,
  WifiOff,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-store";
import { useDashboardUi } from "@/context/dashboard-ui-store";
import { useTelemetry } from "@/context/TelemetryContext";
import { useSafeNavigate } from "@/hooks/useSafeNavigate";
import { buildCrossUiSwitchPath, DASHBOARD_UI_OPTIONS } from "@/lib/dashboard-ui-preference";
import { getUnitConnectionState, type AuditSeverity } from "@/data/mockTelemetry";
import { GUIDE_SUBTAB_EVENT } from "@/data/webGuideSteps";
import { olsCalibration } from "@/lib/calibration";
import {
  PCB_ADC_PRESETS,
  SLEEP_CFG_OPTIONS,
  buildWirePiggybackAck,
  validateNvsConfigDraft,
  validateOlsCalibrationFit,
  type CalibrationPointInput,
  type PcbVersionKey,
} from "@/lib/config-validation";
import { matchesFleetSearch } from "@/lib/fleet-filter";
import {
  buildAuditLogsCsv,
  buildConfigAckSummary,
  copyTextToClipboard,
  DAY_OF_WEEK_OPTIONS,
  DEFAULT_TEMPORAL_FILTER,
  downloadCsvFile,
  filterAuditLogsAdvanced,
  formatShortDayLabel,
  hasActiveTemporalFilter,
  TIME_PRESET_OPTIONS,
  toLocalIsoDate,
  type TemporalFilterState,
} from "@/lib/log-filters";
import { MITSUBISHI_MODEL_CATALOG } from "@/lib/vehicle-topology";
import { computeDirection, EASE_SMOOTH, SPRING_TAB } from "@/lib/motion-tokens";
import { decodeVinClient } from "@/lib/vin-decoder";
import { paginateSlice } from "@/lib/pagination";
import { cn } from "@/lib/utils";
import { NotificationSettingsPanel } from "@/components/shared/NotificationSettingsPanel";
import { DeviceCredentialsPanel } from "@/components/shared/DeviceCredentialsPanel";
import { PaginationBar } from "./PaginationBar";
import { Led, Panel, fmtV } from "./primitives";

type ConfigSubTab = "ONBOARDING" | "CALIBRATION" | "AUDIT" | "NOTIFICATIONS";

const SUB_TABS: Array<{ id: ConfigSubTab; label: string }> = [
  { id: "ONBOARDING", label: "01. Pendaftaran & Pairing Perangkat" },
  { id: "CALIBRATION", label: "02. Pengaturan & Kalibrasi Tegangan" },
  { id: "AUDIT", label: "03. Log Kejadian & Audit Sistem" },
  { id: "NOTIFICATIONS", label: "04. Notifikasi & Penerima" },
];

const SEVERITY_BADGE: Record<AuditSeverity, string> = {
  INFO: "border-hairline bg-secondary/60 text-muted-foreground",
  WARN: "border-amber/40 bg-amber/10 text-amber",
  CRITICAL: "border-crimson/50 bg-crimson/15 text-crimson",
};

const SEVERITY_LABEL: Record<AuditSeverity, string> = {
  INFO: "INFO",
  WARN: "PERINGATAN",
  CRITICAL: "KRITIS",
};

const BAY_OPTIONS = [
  "A-01",
  "A-02",
  "A-03",
  "A-04",
  "B-01",
  "B-02",
  "B-03",
  "B-04",
  "C-01",
  "C-02",
  "C-03",
  "C-04",
];

const COLOR_OPTIONS = [
  "White Diamond",
  "Jet Black Mica",
  "Graphite Grey",
  "Red Metallic",
  "Silver Metallic",
];

function formatEventTypeLabel(rawType: string): string {
  return rawType.replace(/_/g, " ");
}

export function ConfigModule() {
  const {
    units,
    selected,
    selectUnit,
    configs,
    updateConfig,
    unpaired,
    unpairUnit,
    pairUnit,
    registerUnit,
    auditLogs,
    dataSource,
    apiUrl,
    apiStatus,
    isOfflineSnapshot,
    lastSyncTime,
    pollNow,
    setActiveModule,
    fleetScale,
  } = useTelemetry();

  const { createLinkClickHandler } = useSafeNavigate();

  const {
    primaryUi,
    source: uiSource,
    updatedAt: uiUpdatedAt,
    isSaving: isSavingUi,
    setPrimaryUi,
  } = useDashboardUi();
  const { hasPermission } = useAuth();
  const canManageNodeConfig = hasPermission("node.config.manage");
  const canManageGlobalUi = hasPermission("ui.global.manage");
  const [uiSwitchFeedback, setUiSwitchFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const isLiveApi = dataSource === "LIVE_API";
  const [activeSubTab, setActiveSubTab] = useState<ConfigSubTab>("ONBOARDING");
  const [tabDir, setTabDir] = useState<1 | -1>(1);
  const prevTabRef = useRef<ConfigSubTab>("ONBOARDING");
  const selectSubTab = (nextTab: ConfigSubTab) => {
    const prev = prevTabRef.current;
    if (prev !== nextTab) {
      const prevIdx = SUB_TABS.findIndex((item) => item.id === prev);
      const nextIdx = SUB_TABS.findIndex((item) => item.id === nextTab);
      setTabDir(computeDirection(prevIdx, nextIdx));
      prevTabRef.current = nextTab;
    }
    setActiveSubTab(nextTab);
  };
  const tabRefs = useRef<Partial<Record<ConfigSubTab, HTMLButtonElement | null>>>({});

  useEffect(() => {
    const onGuideSubTab = (e: Event) => {
      const detail = (e as CustomEvent<{ moduleId?: string; subTab?: string }>).detail;
      if (detail?.moduleId !== "06") return;
      if (
        detail.subTab === "ONBOARDING" ||
        detail.subTab === "CALIBRATION" ||
        detail.subTab === "AUDIT"
      ) {
        selectSubTab(detail.subTab);
      } else if (detail.subTab === "TICKETS") {
        selectSubTab("AUDIT");
      }
    };
    window.addEventListener(GUIDE_SUBTAB_EVENT, onGuideSubTab);
    return () => window.removeEventListener(GUIDE_SUBTAB_EVENT, onGuideSubTab);
  }, []);

  const cfg = useMemo(
    () =>
      configs[selected.unit_id] ?? {
        unit_id: selected.unit_id,
        crit_v: 11.8,
        sleep_cfg: 300,
        deep_sleep_enabled: false,
        fast_poll_s: 10,
        debounce_cnt: 3,
        cal_slope: 0.005412,
        cal_offset: 0.069,
        pending_ack: false,
      },
    [configs, selected.unit_id],
  );
  const conn = getUnitConnectionState(selected, isLiveApi);
  const t = selected.telemetry;

  // Sub-Tab 01 State: Onboarding & Directory Search / Re-Pair
  const [nodeFilter, setNodeFilter] = useState("");
  const [nodeIdInput, setNodeIdInput] = useState("");
  const [pcbVersion, setPcbVersion] = useState<PcbVersionKey>("1");
  const [vinInput, setVinInput] = useState("");
  const [modelInput, setModelInput] = useState("");
  const [trimInput, setTrimInput] = useState("");
  const [colorInput, setColorInput] = useState("White Diamond");
  const decodedOnboardVin = decodeVinClient(vinInput);
  const [bayInput, setBayInput] = useState("A-01");
  const [critVOnboardInput, setCritVOnboardInput] = useState("11.80");
  const [sleepCfgOnboardInput, setSleepCfgOnboardInput] = useState("300");
  const [isSubmittingOnboard, setIsSubmittingOnboard] = useState(false);
  const [onboardStatus, setOnboardStatus] = useState<{ ok: boolean; text: string } | null>(null);

  // Re-Pair inline form state for unpaired units
  const [repairUnitId, setRepairUnitId] = useState<string | null>(null);
  const [repairVin, setRepairVin] = useState("");
  const [repairModel, setRepairModel] = useState("");
  const [repairBay, setRepairBay] = useState("A-01");
  const [repairColor, setRepairColor] = useState("White Diamond");
  const [directoryFeedback, setDirectoryFeedback] = useState<{ ok: boolean; text: string } | null>(
    null,
  );

  // Sub-Tab 02 State: NVS Config Draft & 4-Point OLS Calibration
  const [critVDraft, setCritVDraft] = useState(cfg.crit_v.toFixed(2));
  const [sleepCfgDraft, setSleepCfgDraft] = useState(String(cfg.sleep_cfg));
  const [deepSleepDraft, setDeepSleepDraft] = useState(Boolean(cfg.deep_sleep_enabled ?? false));
  const [debounceDraft, setDebounceDraft] = useState(cfg.debounce_cnt);
  const [fastPollDraft, setFastPollDraft] = useState(String(cfg.fast_poll_s));
  const [isSavingNvs, setIsSavingNvs] = useState(false);
  const [nvsFeedback, setNvsFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [cal, setCal] = useState<CalibrationPointInput[]>(() =>
    PCB_ADC_PRESETS["1"].points.map((pt) => ({ ...pt })),
  );
  const [isSavingCal, setIsSavingCal] = useState(false);
  const [calFeedback, setCalFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Synchronize draft inputs when selected unit or remote config changes
  useEffect(() => {
    setCritVDraft(cfg.crit_v.toFixed(2));
    setSleepCfgDraft(String(cfg.sleep_cfg));
    setDeepSleepDraft(Boolean(cfg.deep_sleep_enabled ?? false));
    setDebounceDraft(cfg.debounce_cnt);
    setFastPollDraft(String(cfg.fast_poll_s));
  }, [
    selected.unit_id,
    cfg.crit_v,
    cfg.sleep_cfg,
    cfg.deep_sleep_enabled,
    cfg.debounce_cnt,
    cfg.fast_poll_s,
  ]);

  // Sub-Tab 03 State: Audit Log Filtering
  const [auditQuery, setAuditQuery] = useState("");
  const [auditSeverity, setAuditSeverity] = useState<AuditSeverity | "ALL">("ALL");
  const [auditSelectedUnitOnly, setAuditSelectedUnitOnly] = useState(false);
  const [auditUnitId, setAuditUnitId] = useState<string>("ALL");
  const [auditEventType, setAuditEventType] = useState<string>("ALL");
  const [auditTemporal, setAuditTemporal] = useState<TemporalFilterState>(DEFAULT_TEMPORAL_FILTER);
  const [auditPage, setAuditPage] = useState(0);
  const [auditPageSize, setAuditPageSize] = useState(10);

  useEffect(() => {
    setAuditPage(0);
  }, [
    auditQuery,
    auditSeverity,
    auditSelectedUnitOnly,
    auditUnitId,
    auditEventType,
    auditTemporal,
  ]);

  // Derived Computations
  const filteredUnits = useMemo(
    () => units.filter((u) => matchesFleetSearch(u, nodeFilter)),
    [units, nodeFilter],
  );

  const ackSummary = useMemo(() => buildConfigAckSummary(units, configs), [units, configs]);

  const auditEventTypes = useMemo(() => {
    const set = new Set<string>();
    for (const ev of auditLogs) {
      if (ev.event_type) set.add(ev.event_type);
    }
    return Array.from(set).sort();
  }, [auditLogs]);

  const effectiveAuditUnitId = auditSelectedUnitOnly ? selected.unit_id : auditUnitId;

  const filteredAuditLogs = useMemo(
    () =>
      filterAuditLogsAdvanced(auditLogs, {
        query: auditQuery,
        severity: auditSeverity,
        unitId: effectiveAuditUnitId,
        eventType: auditEventType,
        temporal: auditTemporal,
      }),
    [auditLogs, auditQuery, auditSeverity, effectiveAuditUnitId, auditEventType, auditTemporal],
  );

  const hasActiveAuditFilter =
    Boolean(auditQuery) ||
    auditSeverity !== "ALL" ||
    auditSelectedUnitOnly ||
    auditUnitId !== "ALL" ||
    auditEventType !== "ALL" ||
    hasActiveTemporalFilter(auditTemporal);

  const resetAllAuditFilters = () => {
    setAuditQuery("");
    setAuditSeverity("ALL");
    setAuditSelectedUnitOnly(false);
    setAuditUnitId("ALL");
    setAuditEventType("ALL");
    setAuditTemporal(DEFAULT_TEMPORAL_FILTER);
  };

  const auditPagination = useMemo(
    () => paginateSlice(filteredAuditLogs, auditPage, auditPageSize),
    [filteredAuditLogs, auditPage, auditPageSize],
  );

  const parsedCritV = Number.parseFloat(critVDraft);
  const parsedSleepCfg = Number.parseInt(sleepCfgDraft, 10);
  const parsedFastPoll = Number.parseInt(fastPollDraft, 10);

  const nvsValidation = useMemo(
    () =>
      validateNvsConfigDraft({
        crit_v: parsedCritV,
        sleep_cfg: parsedSleepCfg,
        debounce_cnt: debounceDraft,
        fast_poll_s: parsedFastPoll,
      }),
    [parsedCritV, parsedSleepCfg, debounceDraft, parsedFastPoll],
  );

  const wireAckPreview = useMemo(() => buildWirePiggybackAck(cfg, 1), [cfg]);

  const numericCalPoints = useMemo(
    () =>
      cal.map((pt) => ({
        dmm: Number.parseFloat(pt.dmm),
        mv: Number.parseFloat(pt.mv),
      })),
    [cal],
  );
  const validCalCount = useMemo(
    () =>
      numericCalPoints.filter(
        (pt) => Number.isFinite(pt.dmm) && Number.isFinite(pt.mv) && pt.dmm > 0 && pt.mv > 0,
      ).length,
    [numericCalPoints],
  );
  const fit = useMemo(() => olsCalibration(numericCalPoints), [numericCalPoints]);
  const olsValidation = useMemo(
    () => validateOlsCalibrationFit(fit, validCalCount),
    [fit, validCalCount],
  );
  const residualAudit = useMemo(() => {
    const items = cal.map((row, idx) => {
      const dmm = Number.parseFloat(row.dmm);
      const mv = Number.parseFloat(row.mv);
      if (!Number.isFinite(dmm) || !Number.isFinite(mv) || dmm <= 0 || mv <= 0) {
        return { label: `#${idx + 1}`, residualMv: null as number | null };
      }
      const predicted = fit.slope * mv + fit.offset;
      return {
        label: `#${idx + 1}`,
        residualMv: Math.round((predicted - dmm) * 1000),
      };
    });
    const absValues = items
      .map((item) => item.residualMv)
      .filter((v): v is number => v !== null)
      .map((v) => Math.abs(v));
    const maxAbsMv = absValues.length > 0 ? Math.max(...absValues) : null;
    return {
      items,
      maxAbsMv,
      sopPass: maxAbsMv !== null && maxAbsMv <= 15,
    };
  }, [cal, fit]);

  const activePreset = PCB_ADC_PRESETS[pcbVersion];

  // Event Handlers
  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx = -1;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % SUB_TABS.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + SUB_TABS.length) % SUB_TABS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = SUB_TABS.length - 1;
    if (nextIdx >= 0) {
      e.preventDefault();
      const targetTab = SUB_TABS[nextIdx]!;
      selectSubTab(targetTab.id);
      tabRefs.current[targetTab.id]?.focus();
    }
  };

  const handleLoadSandboxExample = () => {
    if (isLiveApi) return;
    const nextNum = units.length + 1;
    setNodeIdInput(`MITSUBISHI-STOCK-${String(nextNum).padStart(2, "0")}`);
    setPcbVersion("2");
    setVinInput("MMBXFUJ40SH000877");
    setModelInput("XFORCE");
    setTrimInput("ULTIMATE CVT");
    setBayInput("B-02");
    setColorInput("White Diamond");
    setCritVOnboardInput("11.80");
    setSleepCfgOnboardInput("300");
    setOnboardStatus(null);
  };

  const handleExecuteOnboard = async (e: FormEvent) => {
    e.preventDefault();
    const cleanId = nodeIdInput.trim().toUpperCase();
    const cleanVin = vinInput.trim().toUpperCase();
    const cleanModel = modelInput.trim().toUpperCase();
    const cleanBay = bayInput.trim().toUpperCase();
    const parsedOnboardCrit = Number.parseFloat(critVOnboardInput);
    const parsedOnboardSleep = Number.parseInt(sleepCfgOnboardInput, 10) || 300;

    if (!cleanId || !cleanVin || !cleanModel) {
      setOnboardStatus({
        ok: false,
        text: "Unit Node ID, VIN (17 karakter), dan Model Kendaraan wajib diisi.",
      });
      return;
    }
    if (
      !Number.isFinite(parsedOnboardCrit) ||
      parsedOnboardCrit <= 5.0 ||
      parsedOnboardCrit >= 16.0
    ) {
      setOnboardStatus({
        ok: false,
        text: "Ambang Voltase Kritis awal harus berada pada rentang > 5.0V s.d. < 16.0V.",
      });
      return;
    }

    setIsSubmittingOnboard(true);
    setOnboardStatus(null);
    const result = await registerUnit({
      unit_id: cleanId,
      vin: cleanVin,
      model: cleanModel,
      trim: trimInput.trim().toUpperCase() || "STANDARD",
      color: colorInput.trim() || "White Diamond",
      bay: cleanBay,
      crit_v: parsedOnboardCrit,
      sleep_cfg: parsedOnboardSleep,
      pcb_version: pcbVersion,
      cal_slope: activePreset.slope,
      cal_offset: activePreset.offset,
    });
    setIsSubmittingOnboard(false);

    if (result.ok) {
      setOnboardStatus({
        ok: true,
        text: `Node ${cleanId} (${activePreset.label}) terdaftar untuk ${cleanModel} di Bay ${cleanBay}. Parameter NVS awal diantrekan (pending_ack=1).`,
      });
      setNodeIdInput("");
      setVinInput("");
      setModelInput("");
      setTrimInput("");
    } else {
      setOnboardStatus({
        ok: false,
        text: `Gagal mendaftarkan node ${cleanId}: ${result.error ?? "Galat jaringan server"}.`,
      });
    }
  };

  const handleConfirmRepair = async (e: FormEvent, unitId: string) => {
    e.preventDefault();
    const cleanVin = repairVin.trim().toUpperCase();
    const cleanModel = repairModel.trim().toUpperCase();
    const cleanBay = repairBay.trim().toUpperCase();
    if (!cleanVin || !cleanModel) {
      setDirectoryFeedback({
        ok: false,
        text: "VIN dan Model Kendaraan wajib diisi untuk menautkan ulang node.",
      });
      return;
    }
    const res = await pairUnit(unitId, {
      vin: cleanVin,
      model: cleanModel,
      bay: cleanBay,
      color: repairColor,
    });
    if (res.ok) {
      setRepairUnitId(null);
      setDirectoryFeedback({
        ok: true,
        text: `Node ${unitId} berhasil ditautkan ulang ke ${cleanModel} (VIN ${cleanVin}, Bay ${cleanBay}).`,
      });
    } else {
      setDirectoryFeedback({
        ok: false,
        text: `Gagal menautkan ulang ${unitId}: ${res.error ?? "Galat server"}.`,
      });
    }
  };

  const handleSaveNvsParams = async (e: FormEvent) => {
    e.preventDefault();
    if (!nvsValidation.valid) return;
    setIsSavingNvs(true);
    setNvsFeedback(null);
    const res = await updateConfig(selected.unit_id, {
      crit_v: Number(parsedCritV.toFixed(2)),
      sleep_cfg: parsedSleepCfg,
      deep_sleep_enabled: deepSleepDraft,
      debounce_cnt: debounceDraft,
      fast_poll_s: parsedFastPoll,
    });
    setIsSavingNvs(false);
    if (res.ok) {
      setNvsFeedback({
        ok: true,
        text: `Konfigurasi ${selected.unit_id} tersimpan dan diantrekan untuk Piggyback ACK berikutnya (pending_ack=1).`,
      });
    } else {
      setNvsFeedback({
        ok: false,
        text: `Gagal menyimpan konfigurasi ke server: ${res.error ?? "Coba lagi nanti"}.`,
      });
    }
  };

  const handleLoadCalPreset = (ver: PcbVersionKey) => {
    const preset = PCB_ADC_PRESETS[ver];
    setCal(preset.points.map((pt) => ({ ...pt })));
    setCalFeedback(null);
  };

  const handleSaveCalibration = async () => {
    if (!olsValidation.valid) return;
    setIsSavingCal(true);
    setCalFeedback(null);
    const slopeFixed = Number(fit.slope.toFixed(7));
    const offsetFixed = Number(fit.offset.toFixed(4));
    const res = await updateConfig(selected.unit_id, {
      cal_slope: slopeFixed,
      cal_offset: offsetFixed,
    });
    setIsSavingCal(false);
    if (res.ok) {
      setCalFeedback({
        ok: true,
        text: `Kalibrasi ADC (m=${slopeFixed.toFixed(7)}, c=${offsetFixed.toFixed(4)}V) diantrekan ke NVS ${selected.unit_id} (pending_ack=1).`,
      });
    } else {
      setCalFeedback({
        ok: false,
        text: `Gagal menyimpan kalibrasi ke server: ${res.error ?? "Periksa koneksi endpoint"}.`,
      });
    }
  };

  return (
    <div className="module-config flex h-full min-h-0 flex-1 flex-col gap-3">
      {/* Sticky/Non-shrinking Header Wrapper (:first-child in .module-config) */}
      <div className="flex shrink-0 flex-col gap-2">
        <h1 className="sr-only">Konfigurasi Node IoT, Kalibrasi OLS &amp; Audit Sistem</h1>
        {(apiStatus === "FALLBACK_ERROR" || isOfflineSnapshot) && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-crimson/50 bg-crimson/10 px-3 py-2 num text-xs text-crimson"
          >
            <div className="flex items-center gap-2">
              <WifiOff size={15} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
              <span>
                Koneksi Live API terganggu. Menampilkan snapshot terakhir (sinkron:{" "}
                {selected.last_seen ?? (lastSyncTime || "belum tercatat")}).
              </span>
            </div>
            <button
              type="button"
              onClick={pollNow}
              className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[4px] border border-crimson/60 bg-background/80 px-3 py-1.5 font-semibold text-crimson transition-colors hover:bg-crimson/15 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              <RefreshCw size={13} strokeWidth={1.5} aria-hidden="true" />
              <span>Segarkan Data</span>
            </button>
          </div>
        )}

        <div className="panel panel-toolbar flex flex-col gap-2.5 px-3 py-2.5 sm:px-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div
              role="tablist"
              aria-label="Sub-menu konfigurasi node"
              data-guide-target="m06-subtabs"
              className="flex flex-wrap items-center gap-1.5 num text-xs"
            >
              {SUB_TABS.map((tab, idx) => {
                const active = activeSubTab === tab.id;
                const displayLabel =
                  tab.id === "AUDIT" ? `${tab.label} (${auditLogs.length})` : tab.label;
                return (
                  <button
                    key={tab.id}
                    ref={(el) => {
                      tabRefs.current[tab.id] = el;
                    }}
                    id={`tab-config-${tab.id}`}
                    role="tab"
                    type="button"
                    aria-selected={active}
                    aria-controls={`panel-config-${tab.id}`}
                    tabIndex={active ? 0 : -1}
                    onClick={() => selectSubTab(tab.id)}
                    onKeyDown={(e) => handleTabKeyDown(e, idx)}
                    className={cn(
                      "relative inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[4px] border px-3 py-1.5 font-semibold transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                      active
                        ? "border-foreground bg-foreground/10 text-foreground"
                        : "border-hairline bg-secondary/40 text-muted-foreground hover:border-foreground/50 hover:text-foreground",
                    )}
                  >
                    {tab.id === "ONBOARDING" && (
                      <Cpu
                        size={14}
                        aria-hidden="true"
                        className={active ? "text-foreground" : "text-muted-foreground"}
                      />
                    )}
                    {tab.id === "CALIBRATION" && (
                      <Sliders
                        size={14}
                        aria-hidden="true"
                        className={active ? "text-foreground" : "text-muted-foreground"}
                      />
                    )}
                    {tab.id === "AUDIT" && (
                      <History
                        size={14}
                        aria-hidden="true"
                        className={active ? "text-foreground" : "text-muted-foreground"}
                      />
                    )}
                    <span>{displayLabel}</span>
                    {active && (
                      <m.span
                        layoutId="hmi-config-subtab-indicator"
                        transition={SPRING_TAB}
                        className="pointer-events-none absolute inset-x-1 bottom-0 h-0.5 rounded-full bg-crimson"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2 num text-xs">
              <label htmlFor="config-unit-selector" className="text-muted-foreground shrink-0">
                Target Node:
              </label>
              <select
                id="config-unit-selector"
                aria-label="Pilih target node konfigurasi"
                value={selected.unit_id}
                onChange={(e) => selectUnit(e.target.value)}
                className="min-h-[44px] cursor-pointer rounded-[4px] border border-input bg-background px-2.5 py-1.5 text-xs font-semibold text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                {units.map((u) => (
                  <option key={u.unit_id} value={u.unit_id}>
                    {u.bay} - {u.unit_id} ({u.model})
                  </option>
                ))}
              </select>

              <span
                className={cn(
                  "inline-flex min-h-[32px] items-center gap-1.5 rounded-[4px] border px-2 py-1 text-xs font-semibold",
                  conn.isOnline
                    ? "border-emerald/50 bg-emerald/10 text-emerald"
                    : "border-hairline bg-secondary/70 text-foreground",
                )}
              >
                {conn.isOnline && <Led tone="emerald" />}
                {conn.badgeText}
              </span>

              <span
                className={cn(
                  "inline-flex min-h-[32px] items-center rounded-[4px] border px-2 py-1 text-xs font-semibold",
                  cfg.pending_ack
                    ? "border-amber/60 bg-amber/15 text-amber"
                    : "border-hairline bg-secondary/70 text-foreground",
                )}
              >
                {cfg.pending_ack ? "ACK Tertunda" : "NVS Sinkron"}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline/70 pt-2 num text-xs">
            <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
              <span>
                V_bat: <strong className="text-foreground">{fmtV(t.v_bat)}V</strong>
              </span>
              <span className="text-border" aria-hidden="true">
                |
              </span>
              <span>
                ADC Raw: <strong className="text-foreground">{t.adc_raw_mv} mV</strong>
              </span>
              <span className="text-border" aria-hidden="true">
                |
              </span>
              <span>
                Slope: <strong className="text-foreground">{cfg.cal_slope.toFixed(7)}</strong> |
                Offset: <strong className="text-foreground">{cfg.cal_offset.toFixed(4)}V</strong>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {isLiveApi && (
                <button
                  type="button"
                  onClick={pollNow}
                  className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[4px] border border-input bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:border-foreground/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                >
                  <RefreshCw size={13} strokeWidth={1.5} aria-hidden="true" />
                  <span>Segarkan Data ({lastSyncTime ?? "--"})</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveModule("04")}
                className="inline-flex min-h-[44px] cursor-pointer items-center rounded-[4px] border border-input bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:border-foreground/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                Diagnostik OBD (04)
              </button>
              <button
                type="button"
                onClick={() => setActiveModule("05")}
                className="inline-flex min-h-[44px] cursor-pointer items-center rounded-[4px] border border-input bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:border-foreground/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                Presensi &amp; Debounce (05)
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-1 min-h-0 flex-col overflow-x-clip">
        <m.div
          key={activeSubTab}
          initial={{ x: tabDir * 14 }}
          animate={{ x: 0 }}
          transition={{ duration: 0.22, ease: EASE_SMOOTH }}
          className="flex flex-1 min-h-0 flex-col"
        >
          {activeSubTab === "ONBOARDING" && (
            <div
              id="panel-config-ONBOARDING"
              data-guide-target="m06-onboarding"
              role="tabpanel"
              aria-labelledby="tab-config-ONBOARDING"
              className="config-details grid min-h-0 flex-1 gap-3 lg:grid-cols-[1.15fr_1fr]"
            >
              <Panel
                title="Registrasi Node IoT Baru & Penautan Kendaraan"
                code="ONBOARD"
                guideTarget="m06-onboard-form"
                right={
                  !isLiveApi ? (
                    <button
                      type="button"
                      onClick={handleLoadSandboxExample}
                      className="inline-flex min-h-[44px] md:min-h-[36px] cursor-pointer items-center rounded-[4px] border border-input bg-secondary/50 px-2.5 py-1 num text-xs font-semibold text-foreground hover:border-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Isi Contoh Data
                    </button>
                  ) : (
                    <span className="num text-xs font-semibold text-emerald">
                      MySQL Two-Way Persist
                    </span>
                  )
                }
              >
                <form onSubmit={(e) => void handleExecuteOnboard(e)} className="space-y-4">
                  {onboardStatus && (
                    <div
                      role="status"
                      className={cn(
                        "flex items-start gap-2.5 rounded-[4px] border p-3 num text-xs",
                        onboardStatus.ok
                          ? "border-emerald/50 bg-emerald/10 text-emerald"
                          : "border-crimson/50 bg-crimson/10 text-crimson",
                      )}
                    >
                      {onboardStatus.ok ? (
                        <CheckCircle2 size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>{onboardStatus.text}</span>
                    </div>
                  )}

                  {isLiveApi && (
                    <div className="rounded-[4px] border border-hairline bg-background/50 p-2.5 num text-xs leading-relaxed text-muted-foreground">
                      Pendaftaran menyimpan identitas node ke tabel `vehicles` dan profil kalibrasi
                      ke `node_configs` (`pending_ack=1`). Status koneksi awal node dicatat sebagai{" "}
                      <strong className="text-foreground">OFFLINE / Menunggu Paket Pertama</strong>{" "}
                      hingga perangkat ESP32 mengirim telemetri nyata.
                    </div>
                  )}

                  {/* Step 1: Hardware Identity & PCB Revision */}
                  <div className="rounded-[4px] border border-hairline bg-background/50 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline/80 pb-2">
                      <div className="flex items-center gap-2">
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-foreground text-xs font-semibold text-background">
                          1
                        </span>
                        <span className="text-xs font-semibold text-foreground">
                          Identitas Hardware Node ESP32 &amp; Revisi PCB
                        </span>
                      </div>
                      <span className="num text-xs text-muted-foreground">
                        Default ADC: m={activePreset.slope.toFixed(7)}, c=
                        {activePreset.offset.toFixed(4)}V
                      </span>
                    </div>

                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 num text-xs">
                      <div>
                        <label
                          htmlFor="onboard-node-id"
                          className="label-hmi mb-1 block text-xs text-muted-foreground"
                        >
                          Unit Node ID
                        </label>
                        <input
                          id="onboard-node-id"
                          type="text"
                          value={nodeIdInput}
                          onChange={(e) => setNodeIdInput(e.target.value)}
                          placeholder="Mis. MITSUBISHI-STOCK-02"
                          className="min-h-[44px] w-full rounded-[4px] border border-input bg-background px-2.5 py-1.5 font-mono uppercase text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                          required
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="onboard-pcb-ver"
                          className="label-hmi mb-1 block text-xs text-muted-foreground"
                        >
                          Versi Hardware PCB Divider
                        </label>
                        <select
                          id="onboard-pcb-ver"
                          value={pcbVersion}
                          onChange={(e) => setPcbVersion(e.target.value as PcbVersionKey)}
                          className="min-h-[44px] w-full cursor-pointer rounded-[4px] border border-input bg-background px-2.5 py-1.5 text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        >
                          <option value="1">PCB v1.0 (R1 300k / R2 68k, offset 0.069V)</option>
                          <option value="2">PCB v2.0 (R1 100k / R2 27k, offset 0.160V)</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Step 2: Vehicle Identity */}
                  <div className="rounded-[4px] border border-hairline bg-background/50 p-4">
                    <div className="flex items-center gap-2 border-b border-hairline/80 pb-2">
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-foreground text-xs font-semibold text-background">
                        2
                      </span>
                      <span className="text-xs font-semibold text-foreground">
                        Identitas Kendaraan (VIN &amp; Model)
                      </span>
                    </div>

                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 num text-xs">
                      <div>
                        <label
                          htmlFor="onboard-vin"
                          className="label-hmi mb-1 block text-xs text-muted-foreground"
                        >
                          Nomor Rangka (VIN 17-Karakter)
                        </label>
                        <input
                          id="onboard-vin"
                          type="text"
                          value={vinInput}
                          onChange={(e) => setVinInput(e.target.value)}
                          maxLength={17}
                          placeholder="17 karakter alfanumerik VIN"
                          className="min-h-[44px] w-full rounded-[4px] border border-input bg-background px-2.5 py-1.5 font-mono uppercase text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                          required
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="onboard-model"
                          className="label-hmi mb-1 block text-xs text-muted-foreground"
                        >
                          Model Kendaraan
                        </label>
                        <input
                          id="onboard-model"
                          type="text"
                          list="mitsubishi-model-presets"
                          value={modelInput}
                          onChange={(e) => setModelInput(e.target.value)}
                          placeholder="Mis. PAJERO SPORT / DESTINATOR"
                          className="min-h-[44px] w-full rounded-[4px] border border-input bg-background px-2.5 py-1.5 font-medium uppercase text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                          required
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="onboard-trim"
                          className="label-hmi mb-1 block text-xs text-muted-foreground"
                        >
                          Varian / Trim
                        </label>
                        <input
                          id="onboard-trim"
                          type="text"
                          value={trimInput}
                          onChange={(e) => setTrimInput(e.target.value)}
                          placeholder="Mis. DAKAR 4x4"
                          className="min-h-[44px] w-full rounded-[4px] border border-input bg-background px-2.5 py-1.5 uppercase text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        />
                      </div>
                    </div>

                    {decodedOnboardVin && (
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-hairline bg-secondary/45 px-3 py-2 num text-xs">
                        <div className="min-w-0">
                          <span className="font-semibold text-foreground">
                            ISO 3779: {decodedOnboardVin.summary}
                          </span>
                          {(decodedOnboardVin.chassis_code || decodedOnboardVin.engine_family) && (
                            <span className="ml-2 text-muted-foreground">
                              [
                              {[
                                decodedOnboardVin.chassis_code
                                  ? `Sasis ${decodedOnboardVin.chassis_code}`
                                  : null,
                                decodedOnboardVin.engine_family,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                              ]
                            </span>
                          )}
                        </div>
                        {decodedOnboardVin.model && (
                          <button
                            type="button"
                            onClick={() =>
                              setModelInput(decodedOnboardVin.model!.replace(/^MITSUBISHI\s+/i, ""))
                            }
                            className="min-h-[36px] cursor-pointer rounded-[4px] border border-input bg-card px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:border-foreground/60 hover:bg-secondary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                          >
                            Terapkan Model VIN
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Step 3: Yard Placement & Initial NVS Profile */}
                  <div className="rounded-[4px] border border-hairline bg-background/50 p-4">
                    <div className="flex items-center gap-2 border-b border-hairline/80 pb-2">
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-foreground text-xs font-semibold text-background">
                        3
                      </span>
                      <span className="text-xs font-semibold text-foreground">
                        Penempatan Yard &amp; Parameter NVS Awal
                      </span>
                    </div>

                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-4 num text-xs">
                      <div>
                        <label
                          htmlFor="onboard-bay"
                          className="label-hmi mb-1 block text-xs text-muted-foreground"
                        >
                          Lokasi Parkir (Bay)
                        </label>
                        <select
                          id="onboard-bay"
                          value={bayInput}
                          onChange={(e) => setBayInput(e.target.value)}
                          className="min-h-[44px] w-full cursor-pointer rounded-[4px] border border-input bg-background px-2.5 py-1.5 text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        >
                          {BAY_OPTIONS.map((b) => (
                            <option key={b} value={b}>
                              Bay {b}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="onboard-color"
                          className="label-hmi mb-1 block text-xs text-muted-foreground"
                        >
                          Warna Bodi
                        </label>
                        <select
                          id="onboard-color"
                          value={colorInput}
                          onChange={(e) => setColorInput(e.target.value)}
                          className="min-h-[44px] w-full cursor-pointer rounded-[4px] border border-input bg-background px-2.5 py-1.5 text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        >
                          {COLOR_OPTIONS.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="onboard-critv"
                          className="label-hmi mb-1 block text-xs text-muted-foreground"
                        >
                          Ambang Volt Kritis (V)
                        </label>
                        <input
                          id="onboard-critv"
                          type="number"
                          step="0.05"
                          min="5.1"
                          max="15.9"
                          value={critVOnboardInput}
                          onChange={(e) => setCritVOnboardInput(e.target.value)}
                          className="min-h-[44px] w-full rounded-[4px] border border-input bg-background px-2.5 py-1.5 font-mono text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="onboard-sleepcfg"
                          className="label-hmi mb-1 block text-xs text-muted-foreground"
                        >
                          Interval Deep Sleep
                        </label>
                        <select
                          id="onboard-sleepcfg"
                          value={sleepCfgOnboardInput}
                          onChange={(e) => setSleepCfgOnboardInput(e.target.value)}
                          className="min-h-[44px] w-full cursor-pointer rounded-[4px] border border-input bg-background px-2.5 py-1.5 text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        >
                          {SLEEP_CFG_OPTIONS.map((opt) => (
                            <option key={opt.value} value={String(opt.value)}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-end gap-3 pt-1">
                      <button
                        type="submit"
                        disabled={isSubmittingOnboard || !canManageNodeConfig}
                        title={
                          !canManageNodeConfig
                            ? "Memerlukan izin Admin Cabang atau Super Admin"
                            : undefined
                        }
                        className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-[4px] bg-foreground px-5 py-2 num text-xs font-semibold text-background transition-colors hover:bg-foreground/90 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Link2 size={15} aria-hidden="true" />
                        <span>
                          {isSubmittingOnboard
                            ? "Menyimpan..."
                            : "Daftarkan Unit Baru & Antrekan NVS"}
                        </span>
                      </button>
                    </div>
                  </div>
                </form>
              </Panel>

              {/* Right: Node Directory with Search, Unpair & Re-Pair */}
              <Panel
                title="Direktori Node IoT Terdaftar"
                code="DIRECTORY"
                guideTarget="m06-onboard-dir"
                right={
                  <span className="num text-xs text-muted-foreground">
                    {filteredUnits.length}/{units.length} Unit
                  </span>
                }
              >
                <div className="space-y-3">
                  <div className="relative">
                    <Search
                      size={13}
                      strokeWidth={1.5}
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <input
                      id="config-directory-search"
                      type="search"
                      aria-label="Cari node terdaftar"
                      value={nodeFilter}
                      onChange={(e) => setNodeFilter(e.target.value)}
                      placeholder="Cari Unit ID, Bay, Model, atau VIN"
                      className="min-h-[44px] w-full rounded-[4px] border border-input bg-background pl-8 pr-11 py-1.5 num text-xs text-foreground placeholder:text-dim focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                    {nodeFilter && (
                      <button
                        type="button"
                        aria-label="Hapus pencarian node"
                        onClick={() => setNodeFilter("")}
                        className="absolute right-1 top-1/2 flex min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] sm:h-9 sm:w-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-[4px] text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  {directoryFeedback && (
                    <div
                      role="status"
                      className={cn(
                        "rounded-[4px] border p-2.5 num text-xs",
                        directoryFeedback.ok
                          ? "border-emerald/50 bg-emerald/10 text-emerald"
                          : "border-crimson/50 bg-crimson/10 text-crimson",
                      )}
                    >
                      {directoryFeedback.text}
                    </div>
                  )}

                  {filteredUnits.length === 0 ? (
                    <div className="rounded-[4px] border border-dashed border-hairline p-5 text-center num text-xs text-muted-foreground space-y-2.5">
                      <div>
                        Tidak ada node yang cocok dengan kata kunci &quot;{nodeFilter}&quot;.
                      </div>
                      <button
                        type="button"
                        onClick={() => setNodeFilter("")}
                        className="inline-flex min-h-[44px] cursor-pointer items-center rounded-[4px] border border-input bg-secondary/50 px-3 py-1.5 text-xs font-semibold text-foreground hover:border-foreground/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      >
                        Reset Pencarian
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {filteredUnits.map((u) => {
                        const isSelected = u.unit_id === selected.unit_id;
                        const uCfg = configs[u.unit_id];
                        const uConn = getUnitConnectionState(u, isLiveApi);
                        const isUnitUnpaired = unpaired.includes(u.unit_id);
                        const isEditingRepair = repairUnitId === u.unit_id;

                        return (
                          <div
                            key={u.unit_id}
                            className={cn(
                              "rounded-[4px] border p-3 transition-colors",
                              isSelected
                                ? "border-foreground/70 bg-foreground/5"
                                : "border-hairline bg-background/40 hover:border-foreground/30",
                            )}
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-xs font-semibold text-foreground">
                                    {u.bay}
                                  </span>
                                  <span className="text-xs font-medium text-foreground/90">
                                    {u.model} {u.trim}
                                  </span>
                                  {isUnitUnpaired && (
                                    <span className="num rounded-[4px] border border-amber/50 bg-amber/10 px-1.5 py-0.5 text-xs font-semibold text-amber">
                                      Terlepas
                                    </span>
                                  )}
                                </div>
                                <div className="num mt-0.5 text-xs text-muted-foreground">
                                  ID: <strong className="text-foreground">{u.unit_id}</strong> |
                                  VIN: {u.vin}
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={cn(
                                    "num inline-flex items-center gap-1 rounded-[4px] border px-2 py-0.5 text-xs font-semibold",
                                    uConn.isOnline
                                      ? "border-emerald/40 bg-emerald/10 text-emerald"
                                      : "border-hairline bg-secondary/50 text-muted-foreground",
                                  )}
                                >
                                  {uConn.isOnline && <Led tone="emerald" />}
                                  {uConn.badgeText}
                                </span>

                                <span
                                  className={cn(
                                    "num inline-flex items-center rounded-[4px] border px-1.5 py-0.5 text-xs font-semibold",
                                    uCfg?.pending_ack
                                      ? "border-amber/50 bg-amber/10 text-amber"
                                      : "border-hairline bg-secondary/40 text-muted-foreground",
                                  )}
                                >
                                  {uCfg?.pending_ack ? "ACK Tertunda" : "Sinkron"}
                                </span>
                              </div>
                            </div>

                            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-hairline/60 pt-2 num text-xs text-muted-foreground">
                              <span>
                                Baterai:{" "}
                                <strong className="text-foreground">
                                  {u.telemetry.v_bat <= 0 &&
                                  u.status_label.toLowerCase().includes("menunggu")
                                    ? "Menunggu Paket"
                                    : `${fmtV(u.telemetry.v_bat)}V`}
                                </strong>
                              </span>
                              <span>
                                Ambang:{" "}
                                <strong className="text-foreground">
                                  {(uCfg?.crit_v ?? 11.8).toFixed(2)}V
                                </strong>
                              </span>
                              <span>
                                Sleep:{" "}
                                <strong className="text-foreground">
                                  {uCfg?.sleep_cfg ?? 300}s
                                </strong>
                              </span>
                            </div>

                            <div className="mt-2.5 flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                aria-pressed={isSelected}
                                onClick={() => selectUnit(u.unit_id)}
                                className={cn(
                                  "min-h-[44px] cursor-pointer rounded-[4px] border px-3 py-1.5 num text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                                  isSelected
                                    ? "border-foreground bg-foreground/10 text-foreground"
                                    : "border-input bg-secondary/40 text-foreground hover:border-foreground/60",
                                )}
                              >
                                {isSelected ? "Target Aktif" : "Pilih Target"}
                              </button>

                              {!isUnitUnpaired ? (
                                <button
                                  type="button"
                                  disabled={!canManageNodeConfig}
                                  onClick={() => {
                                    unpairUnit(u.unit_id);
                                    setRepairUnitId(u.unit_id);
                                    setRepairVin(u.vin);
                                    setRepairModel(u.model);
                                    setRepairBay(u.bay);
                                    setRepairColor(u.color);
                                    setDirectoryFeedback(null);
                                  }}
                                  className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[4px] border border-amber/50 bg-amber/10 px-3 py-1.5 num text-xs font-semibold text-amber hover:bg-amber/20 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                >
                                  <Link2Off size={13} aria-hidden="true" />
                                  <span>Lepas Node</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isEditingRepair) {
                                      setRepairUnitId(null);
                                    } else {
                                      setRepairUnitId(u.unit_id);
                                      setRepairVin(u.vin);
                                      setRepairModel(u.model);
                                      setRepairBay(u.bay);
                                      setRepairColor(u.color);
                                    }
                                  }}
                                  className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[4px] border border-emerald/50 bg-emerald/10 px-3 py-1.5 num text-xs font-semibold text-emerald hover:bg-emerald/20 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                >
                                  <Link2 size={13} aria-hidden="true" />
                                  <span>
                                    {isEditingRepair ? "Tutup Form Re-Pair" : "Pasang Ulang Node"}
                                  </span>
                                </button>
                              )}
                            </div>

                            {isUnitUnpaired && isEditingRepair && (
                              <form
                                onSubmit={(e) => void handleConfirmRepair(e, u.unit_id)}
                                className="mt-3 space-y-2.5 rounded-[4px] border border-amber/40 bg-background/70 p-3 num text-xs"
                              >
                                <div className="text-xs font-semibold text-amber">
                                  Tautkan Ulang {u.unit_id} ke Kendaraan Baru
                                </div>
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                  <div>
                                    <label
                                      htmlFor={`repair-vin-${u.unit_id}`}
                                      className="label-hmi mb-1 block text-xs text-muted-foreground"
                                    >
                                      VIN Baru
                                    </label>
                                    <input
                                      id={`repair-vin-${u.unit_id}`}
                                      type="text"
                                      value={repairVin}
                                      onChange={(e) => setRepairVin(e.target.value)}
                                      maxLength={17}
                                      placeholder="VIN 17 karakter"
                                      className="min-h-[44px] w-full rounded-[4px] border border-input bg-background px-2 py-1 font-mono uppercase text-foreground"
                                      required
                                    />
                                    {(() => {
                                      const decodedRepair = decodeVinClient(repairVin);
                                      if (!decodedRepair) return null;
                                      return (
                                        <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground">
                                          <span className="truncate">
                                            ISO 3779: {decodedRepair.summary}
                                          </span>
                                          {decodedRepair.model && (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setRepairModel(
                                                  decodedRepair.model!.replace(
                                                    /^MITSUBISHI\s+/i,
                                                    "",
                                                  ),
                                                )
                                              }
                                              className="cursor-pointer font-medium text-foreground underline underline-offset-2 hover:opacity-80"
                                            >
                                              Isi Model
                                            </button>
                                          )}
                                        </div>
                                      );
                                    })()}
                                  </div>
                                  <div>
                                    <label
                                      htmlFor={`repair-model-${u.unit_id}`}
                                      className="label-hmi mb-1 block text-xs text-muted-foreground"
                                    >
                                      Model Baru
                                    </label>
                                    <input
                                      id={`repair-model-${u.unit_id}`}
                                      type="text"
                                      list="mitsubishi-model-presets"
                                      value={repairModel}
                                      onChange={(e) => setRepairModel(e.target.value)}
                                      placeholder="Mis. XPANDER CROSS / DESTINATOR"
                                      className="min-h-[44px] w-full rounded-[4px] border border-input bg-background px-2 py-1 uppercase text-foreground"
                                      required
                                    />
                                  </div>
                                  <div>
                                    <label
                                      htmlFor={`repair-bay-${u.unit_id}`}
                                      className="label-hmi mb-1 block text-xs text-muted-foreground"
                                    >
                                      Bay Parkir
                                    </label>
                                    <select
                                      id={`repair-bay-${u.unit_id}`}
                                      value={repairBay}
                                      onChange={(e) => setRepairBay(e.target.value)}
                                      className="min-h-[44px] w-full rounded-[4px] border border-input bg-background px-2 py-1 text-foreground"
                                    >
                                      {BAY_OPTIONS.map((b) => (
                                        <option key={b} value={b}>
                                          {b}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                  <div>
                                    <label
                                      htmlFor={`repair-color-${u.unit_id}`}
                                      className="label-hmi mb-1 block text-xs text-muted-foreground"
                                    >
                                      Warna
                                    </label>
                                    <select
                                      id={`repair-color-${u.unit_id}`}
                                      value={repairColor}
                                      onChange={(e) => setRepairColor(e.target.value)}
                                      className="min-h-[44px] w-full rounded-[4px] border border-input bg-background px-2 py-1 text-foreground"
                                    >
                                      {COLOR_OPTIONS.map((c) => (
                                        <option key={c} value={c}>
                                          {c}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                </div>
                                <div className="flex justify-end">
                                  <button
                                    type="submit"
                                    disabled={!canManageNodeConfig}
                                    className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[4px] bg-foreground px-4 py-1.5 text-xs font-semibold text-background hover:bg-foreground/90 disabled:cursor-not-allowed disabled:opacity-50"
                                  >
                                    <CheckCircle2 size={13} aria-hidden="true" />
                                    <span>Simpan Penautan Ulang</span>
                                  </button>
                                </div>
                              </form>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <datalist id="mitsubishi-model-presets">
                    {MITSUBISHI_MODEL_CATALOG.map((modelName) => (
                      <option key={modelName} value={modelName} />
                    ))}
                  </datalist>
                </div>
              </Panel>

              <div className="lg:col-span-2">
                <DeviceCredentialsPanel variant="classic" />
              </div>
            </div>
          )}

          {activeSubTab === "CALIBRATION" && (
            <div
              id="panel-config-CALIBRATION"
              data-guide-target="m06-calibration"
              role="tabpanel"
              aria-labelledby="tab-config-CALIBRATION"
              className="config-details grid min-h-0 flex-1 gap-3 lg:grid-cols-[1.15fr_1fr]"
            >
              {/* Left: NVS Piggyback Parameters & Exact Server Wire JSON Preview */}
              <Panel
                title="Parameter NVS ESP32 & Antrean Piggyback ACK"
                code="NVS"
                guideTarget="m06-cal-nvs"
                right={
                  <span className="num text-xs text-muted-foreground">
                    Target: {selected.unit_id} ({selected.bay})
                  </span>
                }
              >
                <form
                  onSubmit={(e) => void handleSaveNvsParams(e)}
                  className="space-y-3.5 num text-xs"
                >
                  {nvsFeedback && (
                    <div
                      role="status"
                      className={cn(
                        "flex items-start gap-2 rounded-[4px] border p-2.5 text-xs",
                        nvsFeedback.ok
                          ? "border-emerald/50 bg-emerald/10 text-emerald"
                          : "border-crimson/50 bg-crimson/10 text-crimson",
                      )}
                    >
                      {nvsFeedback.ok ? (
                        <CheckCircle2 size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>{nvsFeedback.text}</span>
                    </div>
                  )}

                  {/* Firmware NVS Parameters (Over-the-air via Piggyback ACK) */}
                  <div className="rounded-[4px] border border-hairline bg-background/50 p-3 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline/80 pb-2">
                      <span className="font-sans text-xs font-semibold text-foreground">
                        1. Parameter NVS Firmware (Dikirim via HTTP 200 ACK)
                      </span>
                      <span className="rounded-[4px] border border-emerald/40 bg-emerald/10 px-1.5 py-0.5 text-xs font-semibold text-emerald">
                        Terapkan di Siklus Wake
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="cfg-crit-v"
                          className="label-hmi mb-1 block text-xs text-muted-foreground"
                        >
                          Ambang Voltase Kritis (crit_v)
                        </label>
                        <div className="flex items-center gap-1.5">
                          <input
                            id="cfg-crit-v"
                            type="number"
                            step="0.05"
                            value={critVDraft}
                            onChange={(e) => {
                              setCritVDraft(e.target.value);
                              setNvsFeedback(null);
                            }}
                            className="min-h-[44px] w-full rounded-[4px] border border-input bg-background px-2.5 py-1.5 font-mono text-xs text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                          />
                          <span className="text-xs text-muted-foreground shrink-0">V</span>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Batas aman firmware: &gt; 5.0V dan &lt; 16.0V.
                        </p>
                      </div>

                      <div className="sm:col-span-2 rounded-[2px] border border-hairline bg-card p-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <span className="block text-xs font-semibold text-foreground">
                              Mode Deep Sleep (ON / OFF)
                            </span>
                            <p className="text-xs leading-relaxed text-muted-foreground">
                              {deepSleepDraft
                                ? "ON: perangkat mengaktifkan tidur hemat daya mengikuti jadwal sleep_cfg (5 Menit sampai 6 Jam)."
                                : "OFF: perangkat bangun kontinu (polling cepat sesuai fast_poll_s), cocok untuk pemantauan langsung di bengkel atau uji meja tanpa memutus koneksi Wi-Fi."}
                            </p>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={deepSleepDraft}
                            aria-label="Mode Deep Sleep (ON / OFF)"
                            disabled={!canManageNodeConfig}
                            title={
                              !canManageNodeConfig
                                ? "Memerlukan izin Admin Cabang atau Super Admin"
                                : undefined
                            }
                            onClick={() => {
                              setDeepSleepDraft((prev) => !prev);
                              setNvsFeedback(null);
                            }}
                            className={cn(
                              "min-h-[44px] min-w-[72px] shrink-0 cursor-pointer rounded-[2px] border px-3 py-1.5 text-xs font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60",
                              deepSleepDraft
                                ? "border-foreground bg-foreground text-background"
                                : "border-input bg-secondary/60 text-foreground hover:border-foreground/60",
                            )}
                          >
                            {deepSleepDraft ? "ON" : "OFF"}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="cfg-sleep-cfg"
                          className="label-hmi mb-1 block text-xs text-muted-foreground"
                        >
                          Interval Deep Sleep (sleep_cfg)
                        </label>
                        <select
                          id="cfg-sleep-cfg"
                          value={sleepCfgDraft}
                          onChange={(e) => {
                            setSleepCfgDraft(e.target.value);
                            setNvsFeedback(null);
                          }}
                          className="min-h-[44px] w-full cursor-pointer rounded-[4px] border border-input bg-background px-2.5 py-1.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        >
                          {SLEEP_CFG_OPTIONS.map((opt) => (
                            <option key={opt.value} value={String(opt.value)}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        {!deepSleepDraft && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            Jadwal tidur dijeda sementara karena Mode Deep Sleep berstatus OFF.
                          </p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Server Evaluation Parameters (Stored in MySQL node_configs) */}
                  <div className="rounded-[4px] border border-hairline bg-background/50 p-3 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline/80 pb-2">
                      <span className="font-sans text-xs font-semibold text-foreground">
                        2. Profil Evaluasi Server (`node_configs`)
                      </span>
                      <span className="rounded-[4px] border border-hairline bg-secondary/60 px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                        Disimpan di Backend
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Nilai debounce server dan interval fast poll disimpan pada profil tabel
                      `node_configs` dan tidak dikirim di JSON Piggyback ACK firmware.
                    </p>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <span className="label-hmi mb-1 block text-xs text-muted-foreground">
                          Debounce Miss Keberadaan
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {[1, 2, 3, 5].map((cnt) => (
                            <button
                              key={cnt}
                              type="button"
                              aria-pressed={debounceDraft === cnt}
                              onClick={() => {
                                setDebounceDraft(cnt);
                                setNvsFeedback(null);
                              }}
                              className={cn(
                                "min-h-[44px] min-w-[44px] cursor-pointer rounded-[4px] border px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                                debounceDraft === cnt
                                  ? "border-foreground bg-foreground/15 text-foreground"
                                  : "border-input bg-secondary/50 text-muted-foreground hover:border-foreground/50 hover:text-foreground",
                              )}
                            >
                              {cnt}x
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="cfg-fast-poll"
                          className="label-hmi mb-1 block text-xs text-muted-foreground"
                        >
                          Interval Fast Poll (detik)
                        </label>
                        <input
                          id="cfg-fast-poll"
                          type="number"
                          min="5"
                          max="300"
                          step="1"
                          value={fastPollDraft}
                          onChange={(e) => {
                            setFastPollDraft(e.target.value);
                            setNvsFeedback(null);
                          }}
                          className="min-h-[44px] w-full rounded-[4px] border border-input bg-background px-2.5 py-1.5 font-mono text-xs text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        />
                      </div>
                    </div>
                  </div>

                  {!nvsValidation.valid && (
                    <div
                      role="alert"
                      className="rounded-[4px] border border-crimson/50 bg-crimson/10 p-2.5 text-xs text-crimson space-y-1"
                    >
                      {nvsValidation.errors.map((errMsg) => (
                        <div key={errMsg} className="flex items-start gap-1.5">
                          <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
                          <span>{errMsg}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={!nvsValidation.valid || isSavingNvs || !canManageNodeConfig}
                    title={
                      !canManageNodeConfig
                        ? "Memerlukan izin Admin Cabang atau Super Admin"
                        : undefined
                    }
                    className="flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-[4px] bg-foreground px-4 py-2 text-xs font-semibold text-background transition-colors hover:bg-foreground/90 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <CheckCircle2 size={14} aria-hidden="true" />
                    <span>
                      {isSavingNvs ? "Mengirim ke Server..." : "Simpan & Antrekan ACK NVS"}
                    </span>
                  </button>

                  {/* Honest Wire Contract JSON Preview (Exact match with simpan_data.php) */}
                  <div className="rounded-[4px] border border-hairline bg-background/40 p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="label-hmi text-xs text-muted-foreground">
                        Kontrak HTTP 200 JSON (simpan_data.php)
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await copyTextToClipboard(
                              JSON.stringify(wireAckPreview, null, 2),
                            );
                            if (ok) toast.success("Payload JSON ACK disalin");
                            else toast.error("Gagal menyalin JSON");
                          }}
                          className="inline-flex min-h-[30px] cursor-pointer items-center gap-1 rounded-[4px] border border-input bg-secondary/40 px-2 py-0.5 text-xs font-semibold text-foreground hover:border-foreground/60"
                        >
                          <Copy size={12} aria-hidden="true" />
                          <span>Salin JSON ACK</span>
                        </button>
                        <span
                          className={cn(
                            "rounded-[4px] border px-1.5 py-0.5 text-xs font-semibold",
                            cfg.pending_ack
                              ? "border-amber/50 bg-amber/10 text-amber"
                              : "border-emerald/40 bg-emerald/10 text-emerald",
                          )}
                        >
                          {cfg.pending_ack
                            ? "Antrean Aktif (pending_ack: true)"
                            : "Sinkron (pending_ack: false)"}
                        </span>
                      </div>
                    </div>
                    {ackSummary.pendingUnits.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 border-t border-hairline/60 pt-2 text-xs text-amber">
                        <span className="font-semibold">
                          Antrean ACK Armada ({ackSummary.pendingUnits.length}):
                        </span>
                        {ackSummary.pendingUnits.map((u) => (
                          <button
                            key={u.unit_id}
                            type="button"
                            onClick={() => selectUnit(u.unit_id)}
                            className="cursor-pointer rounded-[4px] border border-amber/50 bg-amber/10 px-1.5 py-0.5 text-xs font-semibold text-amber hover:bg-amber/20"
                          >
                            {u.bay}
                          </button>
                        ))}
                      </div>
                    )}
                    <pre className="overflow-x-auto font-mono text-xs leading-relaxed text-foreground/90">
                      {JSON.stringify(wireAckPreview, null, 2)}
                    </pre>
                  </div>
                </form>
              </Panel>

              {/* Right: 4-Point ADC OLS Calibration (SOP C.1) */}
              <Panel
                title="Kalibrasi ADC 4-Titik Pin 34 (SOP C.1 Multimeter)"
                code="OLS"
                guideTarget="m06-cal-ols"
                right={
                  <span className="num text-xs text-muted-foreground">
                    R² = {fit.rSquared.toFixed(4)}
                  </span>
                }
              >
                <div className="space-y-3.5 num text-xs">
                  {calFeedback && (
                    <div
                      role="status"
                      className={cn(
                        "flex items-start gap-2 rounded-[4px] border p-2.5 text-xs",
                        calFeedback.ok
                          ? "border-emerald/50 bg-emerald/10 text-emerald"
                          : "border-crimson/50 bg-crimson/10 text-crimson",
                      )}
                    >
                      {calFeedback.ok ? (
                        <CheckCircle2 size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>{calFeedback.text}</span>
                    </div>
                  )}

                  <div className="rounded-[4px] border border-hairline bg-background/50 p-3 text-xs leading-relaxed text-muted-foreground">
                    Uji 4 titik tegangan catu daya DC stabil (11.0V s.d. 14.4V) memakai Digital
                    Multimeter (DMM) terkalibrasi lalu catat milivolt mentah ESP32 Pin 34. Pembacaan
                    node saat ini:{" "}
                    <strong className="text-foreground">
                      {t.adc_raw_mv > 0 ? `${t.adc_raw_mv} mV` : "Menunggu sampel"}
                    </strong>{" "}
                    (V_bat server: <strong className="text-foreground">{fmtV(t.v_bat)}V</strong>).
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleLoadCalPreset("1")}
                      className="min-h-[44px] cursor-pointer rounded-[4px] border border-input bg-secondary/50 px-3 py-1.5 text-xs font-semibold text-foreground hover:border-foreground/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      Muat Preset PCB v1.0 (0.069V)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleLoadCalPreset("2")}
                      className="min-h-[44px] cursor-pointer rounded-[4px] border border-input bg-secondary/50 px-3 py-1.5 text-xs font-semibold text-foreground hover:border-foreground/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      Muat Preset PCB v2.0 (0.160V)
                    </button>
                  </div>

                  <div className="space-y-2 md:hidden">
                    {cal.map((row, i) => {
                      const dmmNum = Number.parseFloat(row.dmm) || 0;
                      const mvNum = Number.parseFloat(row.mv) || 0;
                      const predicted = fit.slope * mvNum + fit.offset;
                      const err = dmmNum > 0 && mvNum > 0 ? (predicted - dmmNum).toFixed(3) : "--";
                      return (
                        <div
                          key={i}
                          className="rounded-[4px] border border-hairline bg-background/50 p-2.5 space-y-2"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-foreground">Titik #{i + 1}</span>
                            <span className="text-muted-foreground">Error: {err} V</span>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label
                                htmlFor={`cal-m-dmm-${i}`}
                                className="label-hmi mb-1 block text-xs text-muted-foreground"
                              >
                                Tegangan DMM (V)
                              </label>
                              <input
                                id={`cal-m-dmm-${i}`}
                                type="text"
                                value={row.dmm}
                                onChange={(e) => {
                                  const next = [...cal];
                                  next[i] = { ...next[i]!, dmm: e.target.value };
                                  setCal(next);
                                  setCalFeedback(null);
                                }}
                                className="min-h-[44px] w-full rounded-[4px] border border-input bg-background px-2 py-1 font-mono text-xs text-foreground"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor={`cal-m-mv-${i}`}
                                className="label-hmi mb-1 block text-xs text-muted-foreground"
                              >
                                ADC Raw (mV)
                              </label>
                              <input
                                id={`cal-m-mv-${i}`}
                                type="text"
                                value={row.mv}
                                onChange={(e) => {
                                  const next = [...cal];
                                  next[i] = { ...next[i]!, mv: e.target.value };
                                  setCal(next);
                                  setCalFeedback(null);
                                }}
                                className="min-h-[44px] w-full rounded-[4px] border border-input bg-background px-2 py-1 font-mono text-xs text-foreground"
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="hidden md:block overflow-x-auto rounded-[4px] border border-hairline/80">
                    <table className="w-full border-collapse text-left num text-xs">
                      <thead>
                        <tr className="border-b border-hairline bg-secondary/50 text-xs text-muted-foreground">
                          <th className="py-2 px-1.5 font-medium whitespace-nowrap">Titik</th>
                          <th className="py-2 px-1.5 font-medium whitespace-nowrap">
                            Tegangan DMM (V)
                          </th>
                          <th className="py-2 px-1.5 font-medium whitespace-nowrap">
                            ADC Raw (mV)
                          </th>
                          <th className="py-2 px-1.5 text-right font-medium whitespace-nowrap">
                            Galat
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-hairline">
                        {cal.map((row, i) => {
                          const dmmNum = Number.parseFloat(row.dmm) || 0;
                          const mvNum = Number.parseFloat(row.mv) || 0;
                          const predicted = fit.slope * mvNum + fit.offset;
                          const err =
                            dmmNum > 0 && mvNum > 0 ? (predicted - dmmNum).toFixed(3) : "--";
                          return (
                            <tr key={i} className="hover:bg-secondary/20">
                              <td className="py-2 px-1.5 font-semibold text-foreground whitespace-nowrap">
                                Titik #{i + 1}
                              </td>
                              <td className="py-2 px-1.5">
                                <input
                                  type="text"
                                  aria-label={`Titik #${i + 1} Tegangan DMM (V)`}
                                  value={row.dmm}
                                  onChange={(e) => {
                                    const next = [...cal];
                                    next[i] = { ...next[i]!, dmm: e.target.value };
                                    setCal(next);
                                    setCalFeedback(null);
                                  }}
                                  className="min-h-[40px] w-[70px] xl:w-20 rounded-[4px] border border-input bg-background px-2 py-1 font-mono text-xs text-foreground"
                                />
                              </td>
                              <td className="py-2 px-1.5">
                                <input
                                  type="text"
                                  aria-label={`Titik #${i + 1} ADC Raw (mV)`}
                                  value={row.mv}
                                  onChange={(e) => {
                                    const next = [...cal];
                                    next[i] = { ...next[i]!, mv: e.target.value };
                                    setCal(next);
                                    setCalFeedback(null);
                                  }}
                                  className="min-h-[40px] w-[70px] xl:w-20 rounded-[4px] border border-input bg-background px-2 py-1 font-mono text-xs text-foreground"
                                />
                              </td>
                              <td className="py-2 px-1.5 text-right font-mono text-xs text-muted-foreground whitespace-nowrap">
                                {err} V
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div className="grid grid-cols-2 gap-2 rounded-[4px] border border-hairline bg-background/40 p-3 text-center">
                    <div>
                      <div className="label-hmi text-xs">Koefisien Slope (m)</div>
                      <div className="num mt-1 font-mono text-sm font-semibold text-foreground">
                        {fit.slope.toFixed(7)}
                      </div>
                    </div>
                    <div>
                      <div className="label-hmi text-xs">Offset Koreksi (c)</div>
                      <div className="num mt-1 font-mono text-sm font-semibold text-foreground">
                        {fit.offset.toFixed(4)} V
                      </div>
                    </div>
                  </div>

                  {validCalCount >= 2 && (
                    <div className="rounded-[4px] border border-hairline bg-background/40 p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="label-hmi text-xs text-foreground">
                          Verifikasi Residual Titik Uji (SOP C.1)
                        </span>
                        <span
                          className={cn(
                            "num rounded-[4px] border px-2 py-0.5 text-xs font-semibold",
                            residualAudit.sopPass
                              ? "border-hairline bg-secondary/70 text-foreground"
                              : "border-amber/50 bg-amber/10 text-amber",
                          )}
                        >
                          {residualAudit.sopPass
                            ? `Lulus SOP (Maks ±${residualAudit.maxAbsMv} mV)`
                            : `Perlu Cek Ulang (Maks ±${residualAudit.maxAbsMv ?? "--"} mV)`}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                        {residualAudit.items.map((item) => (
                          <div
                            key={item.label}
                            className="flex items-center justify-between rounded-[4px] border border-hairline/70 bg-card/60 px-2 py-1 text-xs"
                          >
                            <span className="text-muted-foreground">{item.label}</span>
                            <span
                              className={cn(
                                "font-mono font-medium",
                                item.residualMv === null
                                  ? "text-muted-foreground"
                                  : Math.abs(item.residualMv) <= 15
                                    ? "text-foreground"
                                    : "text-amber",
                              )}
                            >
                              {item.residualMv === null
                                ? "--"
                                : `${item.residualMv >= 0 ? "+" : ""}${item.residualMv} mV`}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {!olsValidation.valid && (
                    <div
                      role="alert"
                      className="rounded-[4px] border border-crimson/50 bg-crimson/10 p-2.5 text-xs text-crimson space-y-1"
                    >
                      {olsValidation.errors.map((errMsg) => (
                        <div key={errMsg} className="flex items-start gap-1.5">
                          <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
                          <span>{errMsg}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={!olsValidation.valid || isSavingCal || !canManageNodeConfig}
                    title={
                      !canManageNodeConfig
                        ? "Memerlukan izin Admin Cabang atau Super Admin"
                        : undefined
                    }
                    onClick={() => void handleSaveCalibration()}
                    className="flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-[4px] bg-foreground px-4 py-2 text-xs font-semibold text-background transition-colors hover:bg-foreground/90 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Sliders size={14} aria-hidden="true" />
                    <span>
                      {isSavingCal ? "Menyimpan..." : "Simpan Parameter Kalibrasi ke NVS Flash"}
                    </span>
                  </button>
                </div>
              </Panel>

              {/* Full-width bottom panel: Global Primary Dashboard UI Switcher */}
              <Panel
                title="Pengaturan Tampilan Dashboard Utama (UI Utama)"
                code="UI"
                className="lg:col-span-2"
                right={
                  <span
                    className={cn(
                      "num inline-flex items-center gap-1.5 rounded-[4px] border px-2 py-0.5 text-xs font-semibold",
                      uiSource === "server"
                        ? "border-emerald/40 bg-emerald/10 text-emerald"
                        : "border-hairline bg-secondary/60 text-muted-foreground",
                    )}
                  >
                    <Monitor size={12} aria-hidden="true" />
                    <span>
                      {uiSource === "server"
                        ? "Tersimpan Global (MySQL)"
                        : uiSource === "local"
                          ? "Tersimpan Lokal (Browser)"
                          : "Default Sistem (GCUI)"}
                    </span>
                  </span>
                }
              >
                <div className="space-y-3 num text-xs">
                  {uiSwitchFeedback && (
                    <div
                      role="status"
                      className={cn(
                        "flex items-start gap-2 rounded-[4px] border p-2.5 text-xs",
                        uiSwitchFeedback.ok
                          ? "border-emerald/50 bg-emerald/10 text-emerald"
                          : "border-amber/50 bg-amber/10 text-amber",
                      )}
                    >
                      <CheckCircle2 size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                      <span>{uiSwitchFeedback.text}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {DASHBOARD_UI_OPTIONS.map((opt) => {
                      const isPrimary = primaryUi === opt.id;
                      return (
                        <div
                          key={opt.id}
                          className={cn(
                            "flex flex-col justify-between gap-3 rounded-[4px] border p-3.5 transition-colors",
                            isPrimary
                              ? "border-crimson/60 bg-crimson/[0.06]"
                              : "border-hairline bg-background/50",
                          )}
                        >
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-display text-sm font-semibold text-foreground">
                                {opt.label}
                              </span>
                              {isPrimary ? (
                                <span className="rounded-[4px] border border-hairline bg-secondary/70 px-2 py-0.5 text-xs font-semibold text-foreground">
                                  UI Utama Aktif
                                </span>
                              ) : (
                                <span className="text-xs text-muted-foreground">{opt.route}</span>
                              )}
                            </div>
                            <div className="text-xs text-muted-foreground">{opt.badgeText}</div>
                            <p className="font-sans text-xs leading-relaxed text-muted-foreground">
                              {opt.description}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline/70 pt-2.5">
                            <button
                              type="button"
                              disabled={isPrimary || isSavingUi || !canManageGlobalUi}
                              title={
                                !canManageGlobalUi
                                  ? "Hanya Super Admin yang dapat mengubah UI utama global"
                                  : undefined
                              }
                              onClick={async () => {
                                const res = await setPrimaryUi(opt.id, {
                                  ...(isLiveApi ? { apiUrl } : {}),
                                  updatedBy: "Classic HMI Config",
                                });
                                setUiSwitchFeedback({
                                  ok: res.syncedGlobal,
                                  text: `${opt.label}: ${res.message}`,
                                });
                              }}
                              className={cn(
                                "inline-flex min-h-[44px] md:min-h-[34px] cursor-pointer items-center gap-1.5 rounded-[4px] px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60",
                                isPrimary
                                  ? "border border-hairline bg-secondary text-muted-foreground"
                                  : "bg-foreground text-background hover:bg-foreground/90",
                              )}
                            >
                              <span>
                                {isPrimary ? "Sedang Menjadi UI Utama" : "Jadikan UI Utama"}
                              </span>
                            </button>
                            <a
                              href={
                                opt.id === "gcui"
                                  ? buildCrossUiSwitchPath("gcui", {
                                      unitId: selected.unit_id,
                                      moduleId: "06",
                                      dataSource,
                                      fleetScale,
                                    })
                                  : buildCrossUiSwitchPath("classic", {
                                      unitId: selected.unit_id,
                                      moduleId: "06",
                                      dataSource,
                                      fleetScale,
                                    })
                              }
                              onClick={createLinkClickHandler(
                                opt.id === "gcui"
                                  ? buildCrossUiSwitchPath("gcui", {
                                      unitId: selected.unit_id,
                                      moduleId: "06",
                                      dataSource,
                                      fleetScale,
                                    })
                                  : buildCrossUiSwitchPath("classic", {
                                      unitId: selected.unit_id,
                                      moduleId: "06",
                                      dataSource,
                                      fleetScale,
                                    }),
                              )}
                              className="inline-flex min-h-[44px] md:min-h-[34px] items-center gap-1.5 rounded-[4px] border border-input bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:border-foreground/60 hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <span>Buka {opt.shortLabel}</span>
                              <ExternalLink size={13} aria-hidden="true" />
                            </a>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Rute gerbang <strong className="text-foreground">/dashboard</strong> otomatis
                    mengikuti UI Utama. Tautan langsung{" "}
                    <strong className="text-foreground">/gcui/dashboard</strong> dan{" "}
                    <strong className="text-foreground">/classic</strong> tetap aktif kapan saja
                    untuk perbandingan kedua UI.
                    {uiUpdatedAt ? ` Pembaruan server terakhir: ${uiUpdatedAt}.` : ""}
                  </p>
                </div>
              </Panel>
            </div>
          )}

          {activeSubTab === "AUDIT" && (
            <div
              id="panel-config-AUDIT"
              data-guide-target="m06-audit"
              role="tabpanel"
              aria-labelledby="tab-config-AUDIT"
              className="config-details flex min-h-0 flex-1 flex-col gap-3"
            >
              {/* Full-Width Operational Audit Trail with Search, Severity Filter & Full Message */}
              <Panel
                title="Jejak Audit Operasional & Log Sistem"
                code="AUDIT"
                guideTarget="m06-audit-panel"
                className="min-h-0 flex-1"
                right={
                  <div className="flex flex-wrap items-center gap-2 num text-xs text-muted-foreground">
                    <div className="flex items-center gap-1.5">
                      <History size={12} aria-hidden="true" />
                      <span>{filteredAuditLogs.length} Entri</span>
                    </div>
                    <button
                      type="button"
                      disabled={filteredAuditLogs.length === 0}
                      onClick={() => {
                        const csv = buildAuditLogsCsv(filteredAuditLogs);
                        downloadCsvFile(csv, `orion-hmi-audit-${toLocalIsoDate(new Date())}.csv`);
                        toast.success(
                          `Ekspor CSV audit (${filteredAuditLogs.length} baris) dimulai.`,
                        );
                      }}
                      className="inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-[4px] border border-input bg-secondary/40 px-2 py-0.5 text-xs font-semibold text-foreground hover:border-foreground/60 disabled:opacity-40"
                    >
                      <Download size={12} aria-hidden="true" />
                      <span>Ekspor CSV</span>
                    </button>
                  </div>
                }
              >
                <div className="space-y-3">
                  <div className="flex flex-col gap-2">
                    <div className="relative">
                      <Search
                        size={13}
                        strokeWidth={1.5}
                        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <input
                        id="audit-search-input"
                        type="search"
                        aria-label="Cari log audit sistem"
                        value={auditQuery}
                        onChange={(e) => setAuditQuery(e.target.value)}
                        placeholder="Cari pesan audit, tipe event, atau Unit ID"
                        className="min-h-[44px] w-full rounded-[4px] border border-input bg-background pl-8 pr-11 py-1.5 num text-xs text-foreground placeholder:text-dim focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                      {auditQuery && (
                        <button
                          type="button"
                          aria-label="Hapus pencarian log audit"
                          onClick={() => setAuditQuery("")}
                          className="absolute right-1 top-1/2 flex min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] sm:h-9 sm:w-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-[4px] text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <X size={14} aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-1.5 num text-xs">
                      <div className="flex flex-wrap items-center gap-1">
                        {(
                          [
                            { id: "ALL", label: "Semua" },
                            { id: "INFO", label: "Info" },
                            { id: "WARN", label: "Peringatan" },
                            { id: "CRITICAL", label: "Kritis" },
                          ] as const
                        ).map((sev) => (
                          <button
                            key={sev.id}
                            type="button"
                            aria-pressed={auditSeverity === sev.id}
                            onClick={() => setAuditSeverity(sev.id)}
                            className={cn(
                              "min-h-[44px] cursor-pointer rounded-[4px] border px-2.5 py-1 font-semibold transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                              auditSeverity === sev.id
                                ? "border-foreground/70 bg-foreground/10 text-foreground"
                                : "border-input bg-secondary/40 text-muted-foreground hover:text-foreground",
                            )}
                          >
                            {sev.label}
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        aria-pressed={auditSelectedUnitOnly}
                        onClick={() => {
                          setAuditSelectedUnitOnly((v) => !v);
                          setAuditUnitId("ALL");
                        }}
                        className={cn(
                          "min-h-[44px] cursor-pointer rounded-[4px] border px-2.5 py-1 font-semibold transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                          auditSelectedUnitOnly
                            ? "border-foreground/70 bg-foreground/10 text-foreground"
                            : "border-input bg-secondary/40 text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {auditSelectedUnitOnly ? `Unit ${selected.bay}` : "Semua Unit"}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-2 rounded-[4px] border border-hairline bg-card/50 p-2 num text-xs sm:grid-cols-2 lg:grid-cols-6">
                      <select
                        aria-label="Pilih unit log audit"
                        value={effectiveAuditUnitId}
                        onChange={(e) => {
                          setAuditSelectedUnitOnly(false);
                          setAuditUnitId(e.target.value);
                        }}
                        className="min-h-[40px] w-full rounded-[4px] border border-input bg-background px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <option value="ALL">Semua Unit</option>
                        {units.map((u) => (
                          <option key={u.unit_id} value={u.unit_id}>
                            {u.bay} · {u.unit_id}
                          </option>
                        ))}
                      </select>

                      <select
                        aria-label="Pilih tipe event audit"
                        value={auditEventType}
                        onChange={(e) => setAuditEventType(e.target.value)}
                        className="min-h-[40px] w-full rounded-[4px] border border-input bg-background px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <option value="ALL">Semua Tipe Event</option>
                        {auditEventTypes.map((evType) => (
                          <option key={evType} value={evType}>
                            {evType}
                          </option>
                        ))}
                      </select>

                      <select
                        aria-label="Rentang waktu audit"
                        value={auditTemporal.timePreset}
                        onChange={(e) => {
                          const preset = e.target.value as TemporalFilterState["timePreset"];
                          setAuditTemporal((prev) => ({
                            ...prev,
                            timePreset: preset,
                            ...(preset !== "CUSTOM" ? { fromDate: "", toDate: "" } : {}),
                          }));
                        }}
                        className="min-h-[40px] w-full rounded-[4px] border border-input bg-background px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {TIME_PRESET_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>

                      <select
                        aria-label="Hari log audit"
                        value={auditTemporal.dayOfWeek}
                        onChange={(e) =>
                          setAuditTemporal((prev) => ({
                            ...prev,
                            dayOfWeek: e.target.value as TemporalFilterState["dayOfWeek"],
                          }))
                        }
                        className="min-h-[40px] w-full rounded-[4px] border border-input bg-background px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {DAY_OF_WEEK_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>

                      <input
                        type="date"
                        aria-label="Tanggal mulai audit"
                        value={auditTemporal.fromDate}
                        onChange={(e) => {
                          const val = e.target.value;
                          setAuditTemporal((prev) => ({
                            ...prev,
                            fromDate: val,
                            timePreset: val || prev.toDate ? "CUSTOM" : "ALL",
                          }));
                        }}
                        className="min-h-[40px] w-full rounded-[4px] border border-input bg-background px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />

                      <div className="flex items-center gap-1.5">
                        <input
                          type="date"
                          aria-label="Tanggal akhir audit"
                          value={auditTemporal.toDate}
                          onChange={(e) => {
                            const val = e.target.value;
                            setAuditTemporal((prev) => ({
                              ...prev,
                              toDate: val,
                              timePreset: val || prev.fromDate ? "CUSTOM" : "ALL",
                            }));
                          }}
                          className="min-h-[40px] flex-1 rounded-[4px] border border-input bg-background px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        />
                        {hasActiveAuditFilter && (
                          <button
                            type="button"
                            onClick={resetAllAuditFilters}
                            title="Reset Filter Audit"
                            aria-label="Reset semua filter audit"
                            className="inline-flex min-h-[40px] shrink-0 cursor-pointer items-center justify-center rounded-[4px] border border-input bg-secondary/40 px-2.5 text-xs font-semibold text-foreground hover:border-foreground/60"
                          >
                            <RotateCcw size={13} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {filteredAuditLogs.length === 0 ? (
                    <div className="rounded-[4px] border border-dashed border-hairline p-5 text-center num text-xs text-muted-foreground space-y-2.5">
                      <div>Tidak ada catatan audit yang cocok dengan filter aktif.</div>
                      {hasActiveAuditFilter && (
                        <button
                          type="button"
                          onClick={resetAllAuditFilters}
                          className="inline-flex min-h-[44px] cursor-pointer items-center rounded-[4px] border border-input bg-secondary/50 px-3 py-1.5 text-xs font-semibold text-foreground hover:border-foreground/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        >
                          Reset Filter Audit
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      <div className="space-y-2 md:hidden num text-xs">
                        {auditPagination.items.map((log) => {
                          const day = formatShortDayLabel(log.created_at);
                          return (
                            <div
                              key={log.id}
                              className="rounded-[4px] border border-hairline bg-card/60 p-2.5 space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-foreground">{log.unit_id}</span>
                                <span
                                  className={cn(
                                    "inline-flex items-center rounded-[4px] border px-1.5 py-0.5 text-xs font-semibold",
                                    SEVERITY_BADGE[log.severity],
                                  )}
                                >
                                  {SEVERITY_LABEL[log.severity]}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-foreground/90">
                                <span>{formatEventTypeLabel(log.event_type)}</span>
                                {log.event_type === "VIN_CHANGED" && (
                                  <span className="rounded-[4px] border border-amber/60 bg-amber/15 px-1.5 py-0.5 text-xs font-semibold text-amber">
                                    Pindah Unit
                                  </span>
                                )}
                              </div>
                              <p className="text-xs leading-relaxed text-muted-foreground">
                                {log.message}
                              </p>
                              <div className="text-xs text-dim">
                                {day && <span>{day} · </span>}
                                <span>{log.created_at}</span>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <div className="hidden md:block overflow-x-auto">
                        <table className="w-full border-collapse text-left num text-xs">
                          <thead>
                            <tr className="border-b border-hairline bg-secondary/40 text-xs text-muted-foreground">
                              <th className="py-2 px-2.5 font-medium">Waktu</th>
                              <th className="py-2 px-2.5 font-medium">Unit &amp; Tipe</th>
                              <th className="py-2 px-2.5 font-medium">Keterangan Detail</th>
                              <th className="py-2 px-2.5 text-right font-medium">Tingkat</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-hairline">
                            {auditPagination.items.map((log) => {
                              const day = formatShortDayLabel(log.created_at);
                              return (
                                <tr
                                  key={log.id}
                                  className="hover:bg-secondary/20 transition-colors"
                                >
                                  <td className="py-2 px-2.5 whitespace-nowrap align-top text-muted-foreground">
                                    {day && <span>{day} · </span>}
                                    <span>{log.created_at}</span>
                                  </td>
                                  <td className="py-2 px-2.5 align-top">
                                    <div className="font-semibold text-foreground whitespace-nowrap">
                                      {log.unit_id}
                                    </div>
                                    <div className="flex items-center gap-2 text-xs text-muted-foreground whitespace-nowrap">
                                      <span>{formatEventTypeLabel(log.event_type)}</span>
                                      {log.event_type === "VIN_CHANGED" && (
                                        <span className="rounded-[4px] border border-amber/60 bg-amber/15 px-1.5 py-0.5 text-xs font-semibold text-amber">
                                          Pindah Unit
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  <td className="py-2 px-2.5 align-top text-foreground/90 leading-relaxed">
                                    {log.message}
                                  </td>
                                  <td className="py-2 px-2.5 text-right align-top">
                                    <span
                                      className={cn(
                                        "inline-flex items-center rounded-[4px] border px-1.5 py-0.5 text-xs font-semibold",
                                        SEVERITY_BADGE[log.severity],
                                      )}
                                    >
                                      {SEVERITY_LABEL[log.severity]}
                                    </span>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      <PaginationBar
                        compact
                        className="mt-3"
                        page={auditPagination.safePage}
                        totalItems={auditPagination.totalItems}
                        pageSize={auditPageSize}
                        onPageChange={setAuditPage}
                        pageSizeOptions={[10, 25, 50]}
                        onPageSizeChange={(nextSize) => {
                          setAuditPageSize(nextSize);
                          setAuditPage(0);
                        }}
                        itemLabel="aktivitas"
                        ariaLabel="Navigasi halaman log aktivitas"
                      />
                    </>
                  )}
                </div>
              </Panel>
            </div>
          )}

          {activeSubTab === "NOTIFICATIONS" && (
            <div className="p-1">
              <NotificationSettingsPanel variant="classic" />
            </div>
          )}
        </m.div>
      </div>
    </div>
  );
}
