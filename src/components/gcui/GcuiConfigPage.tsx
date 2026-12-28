import { useEffect, useMemo, useState } from "react";
import * as m from "motion/react-m";
import {
  CheckCircle2,
  Clock,
  Copy,
  Database,
  ExternalLink,
  HardDriveUpload,
  Link2,
  Link2Off,
  Monitor,
  RefreshCw,
  Save,
  Search,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-store";
import { useDashboardUi } from "@/context/dashboard-ui-store";
import { useTelemetry } from "@/context/TelemetryContext";
import { getUnitConnectionState } from "@/data/mockTelemetry";
import { useSafeNavigate } from "@/hooks/useSafeNavigate";
import { buildCrossUiSwitchPath, DASHBOARD_UI_OPTIONS } from "@/lib/dashboard-ui-preference";
import { isLaravelApiUrl, resolveLaravelApiBase } from "@/lib/orion-auth";
import { olsCalibration } from "@/lib/calibration";
import { matchesFleetSearch } from "@/lib/fleet-filter";
import { buildConfigAckSummary, copyTextToClipboard } from "@/lib/log-filters";
import { computeDirection, EASE_SMOOTH, SPRING_TAB } from "@/lib/motion-tokens";
import { MITSUBISHI_MODEL_CATALOG } from "@/lib/vehicle-topology";
import { decodeVinClient } from "@/lib/vin-decoder";
import { ResolveCheck } from "@/components/hmi/motion-bits";
import { NotificationSettingsPanel } from "@/components/shared/NotificationSettingsPanel";
import { DeviceCredentialsPanel } from "@/components/shared/DeviceCredentialsPanel";
import {
  buildWirePiggybackAck,
  PCB_ADC_PRESETS,
  SLEEP_CFG_OPTIONS,
  validateNvsConfigDraft,
  validateOlsCalibrationFit,
  type CalibrationPointInput,
  type PcbVersionKey,
} from "@/lib/config-validation";
import { GcuiCard, GcuiNoticeBanner, GcuiPageHeader, GcuiStatusPill } from "./GcuiPrimitives";
import { cn } from "@/lib/utils";

type ConfigTab = "params" | "calibration" | "lifecycle" | "datasource" | "notifications";

const BAY_COLORS = [
  "Quartz White",
  "Jet Black Mica",
  "Graphite Gray",
  "Red Metallic",
  "Silver Metallic",
  "Green Bronze",
];

export function GcuiConfigPage() {
  const {
    units,
    selected,
    selectUnit,
    configs,
    updateConfig,
    unpaired,
    unpairUnit,
    pairUnit,
    dataSource,
    setDataSource,
    apiUrl,
    setApiUrl,
    apiStatus,
    lastSyncTime,
    pollNow,
    flushBuffer,
    simulateBurstSync,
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

  const [activeTab, setActiveTab] = useState<ConfigTab>("params");
  const [tabDir, setTabDir] = useState<1 | -1>(1);
  const CONFIG_TAB_ORDER: ReadonlyArray<ConfigTab> = [
    "params",
    "calibration",
    "lifecycle",
    "datasource",
    "notifications",
  ];
  const handleSelectTab = (nextTab: ConfigTab) => {
    if (nextTab !== activeTab) {
      setTabDir(
        computeDirection(CONFIG_TAB_ORDER.indexOf(activeTab), CONFIG_TAB_ORDER.indexOf(nextTab)),
      );
      setActiveTab(nextTab);
    }
  };

  const currentCfg = useMemo(
    () =>
      configs[selected.unit_id] ?? {
        unit_id: selected.unit_id,
        sleep_cfg: 300,
        deep_sleep_enabled: false,
        fast_poll_s: 10,
        crit_v: 11.8,
        debounce_cnt: 3,
        cal_slope: 0.0047037,
        cal_offset: 0.16,
        pending_ack: false,
      },
    [configs, selected.unit_id],
  );

  const [critVInput, setCritVInput] = useState(String(currentCfg.crit_v));
  const [sleepCfgInput, setSleepCfgInput] = useState(String(currentCfg.sleep_cfg));
  const [deepSleepInput, setDeepSleepInput] = useState(
    Boolean(currentCfg.deep_sleep_enabled ?? false),
  );
  const [fastPollInput, setFastPollInput] = useState(String(currentCfg.fast_poll_s));
  const [debounceInput, setDebounceInput] = useState(String(currentCfg.debounce_cnt));
  const [savingParams, setSavingParams] = useState(false);
  const [justSavedParams, setJustSavedParams] = useState(false);

  const [pcbPreset, setPcbPreset] = useState<PcbVersionKey>("2");
  const [calPoints, setCalPoints] = useState<CalibrationPointInput[]>(() =>
    PCB_ADC_PRESETS["2"].points.map((p) => ({ ...p })),
  );
  const [savingCal, setSavingCal] = useState(false);
  const [justSavedCal, setJustSavedCal] = useState(false);

  // Lifecycle / Unpair + Re-pair State
  const [lifecycleQuery, setLifecycleQuery] = useState("");
  const [confirmUnpairId, setConfirmUnpairId] = useState<string | null>(null);
  const [repairTargetId, setRepairTargetId] = useState<string>(selected.unit_id);
  const [repairVin, setRepairVin] = useState("");
  const [repairModel, setRepairModel] = useState<string>(selected.model || "XPANDER CROSS");
  const [repairColor, setRepairColor] = useState<string>("Quartz White");
  const [repairBay, setRepairBay] = useState<string>("");
  const [repairing, setRepairing] = useState(false);

  const lifecycleUnits = useMemo(
    () => units.filter((u) => matchesFleetSearch(u, lifecycleQuery)),
    [units, lifecycleQuery],
  );
  const repairDecodedVin = useMemo(() => {
    const clean = repairVin.trim().toUpperCase();
    return clean.length >= 3 ? decodeVinClient(clean) : null;
  }, [repairVin]);

  const [endpointDraft, setEndpointDraft] = useState(apiUrl);

  useEffect(() => {
    setCritVInput(String(currentCfg.crit_v));
    setSleepCfgInput(String(currentCfg.sleep_cfg));
    setDeepSleepInput(Boolean(currentCfg.deep_sleep_enabled ?? false));
    setFastPollInput(String(currentCfg.fast_poll_s));
    setDebounceInput(String(currentCfg.debounce_cnt));
  }, [
    selected.unit_id,
    currentCfg.crit_v,
    currentCfg.sleep_cfg,
    currentCfg.deep_sleep_enabled,
    currentCfg.fast_poll_s,
    currentCfg.debounce_cnt,
  ]);

  useEffect(() => {
    setEndpointDraft(apiUrl);
  }, [apiUrl]);

  useEffect(() => {
    if (!justSavedParams) return;
    const tId = window.setTimeout(() => setJustSavedParams(false), 2500);
    return () => window.clearTimeout(tId);
  }, [justSavedParams]);

  useEffect(() => {
    if (!justSavedCal) return;
    const tId = window.setTimeout(() => setJustSavedCal(false), 2500);
    return () => window.clearTimeout(tId);
  }, [justSavedCal]);

  const paramValidation = useMemo(
    () =>
      validateNvsConfigDraft({
        crit_v: Number(critVInput),
        sleep_cfg: Number(sleepCfgInput),
        fast_poll_s: Number(fastPollInput),
        debounce_cnt: Number(debounceInput),
      }),
    [critVInput, sleepCfgInput, fastPollInput, debounceInput],
  );

  const parsedCalPoints = useMemo(
    () =>
      calPoints
        .map((p) => ({ dmm: Number(p.dmm), mv: Number(p.mv) }))
        .filter((p) => Number.isFinite(p.dmm) && Number.isFinite(p.mv) && p.mv > 0),
    [calPoints],
  );

  const calFit = useMemo(() => olsCalibration(parsedCalPoints), [parsedCalPoints]);
  const calValidation = useMemo(
    () => validateOlsCalibrationFit(calFit, parsedCalPoints.length),
    [calFit, parsedCalPoints.length],
  );

  const wireAckPreview = useMemo(
    () => JSON.stringify(buildWirePiggybackAck(currentCfg, 1), null, 2),
    [currentCfg],
  );

  const ackSummary = useMemo(() => buildConfigAckSummary(units, configs), [units, configs]);

  const handleSaveParams = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paramValidation.valid) {
      toast.error(paramValidation.errors[0] ?? "Periksa input parameter");
      return;
    }
    setSavingParams(true);
    try {
      const res = await updateConfig(selected.unit_id, {
        crit_v: Number(critVInput),
        sleep_cfg: Number(sleepCfgInput),
        deep_sleep_enabled: deepSleepInput,
        fast_poll_s: Number(fastPollInput),
        debounce_cnt: Number(debounceInput),
      });
      if (res.ok) {
        setJustSavedParams(true);
        toast.success(
          `Konfigurasi ${selected.unit_id} dijadwalkan untuk Piggyback ACK siklus berikutnya`,
        );
      } else {
        toast.error(res.error ?? "Gagal menyimpan konfigurasi node");
      }
    } finally {
      setSavingParams(false);
    }
  };

  const handleApplyCalibration = async () => {
    if (!calValidation.valid) {
      toast.error(calValidation.errors[0] ?? "Hasil regresi OLS belum memenuhi ambang R2 >= 0.99");
      return;
    }
    setSavingCal(true);
    try {
      const res = await updateConfig(selected.unit_id, {
        cal_slope: Number(calFit.slope.toFixed(7)),
        cal_offset: Number(calFit.offset.toFixed(4)),
      });
      if (res.ok) {
        setJustSavedCal(true);
        toast.success(`Kalibrasi ADC OTA dikirim untuk ${selected.unit_id}`);
      } else {
        toast.error(res.error ?? "Gagal mengirim kalibrasi ke server");
      }
    } finally {
      setSavingCal(false);
    }
  };

  const handleRepairSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetId = repairTargetId.trim() || selected.unit_id;
    const vinClean = repairVin.trim().toUpperCase();
    const bayClean = repairBay.trim().toUpperCase();
    if (vinClean.length < 6) {
      toast.error("Masukkan minimal 6 karakter nomor rangka (VIN) yang valid");
      return;
    }
    if (!bayClean) {
      toast.error("Masukkan lokasi Bay parkir baru");
      return;
    }
    setRepairing(true);
    try {
      const res = await pairUnit(targetId, {
        vin: vinClean,
        model: repairModel,
        color: repairColor,
        bay: bayClean,
      });
      if (res.ok) {
        toast.success(`Node ${targetId} berhasil ditautkan ulang ke ${repairModel} (${bayClean})`);
        setRepairVin("");
        setRepairBay("");
      } else {
        toast.error(res.error ?? "Gagal menautkan ulang node");
      }
    } finally {
      setRepairing(false);
    }
  };

  return (
    <div className="flex flex-col">
      <GcuiPageHeader
        groupLabel="Sistem"
        title="Konfigurasi & Kalibrasi Node"
        subtitle={`Kelola parameter operasional NVS, kalibrasi SOP C.1, dan sinkronisasi OTA untuk ${selected.unit_id}`}
        actions={
          <select
            aria-label="Pilih unit untuk konfigurasi"
            value={selected.unit_id}
            onChange={(e) => selectUnit(e.target.value)}
            className="gcui-focus gcui-control h-11 rounded-[6px] bg-[var(--gc-surface)] px-3 text-xs font-medium text-[var(--gc-ink)] lg:h-9"
          >
            {units.map((u) => (
              <option key={u.unit_id} value={u.unit_id}>
                {u.bay} · {u.model} ({u.unit_id})
              </option>
            ))}
          </select>
        }
      />

      {/* GCP Tabs */}
      <div
        role="tablist"
        aria-label="Kategori pengaturan konsol"
        className="gcui-no-print gcui-tablist flex overflow-x-auto border-b border-[var(--gc-border)] bg-[var(--gc-surface)] px-4 sm:px-6"
      >
        {(
          [
            { id: "params", label: "Parameter Node & ACK" },
            { id: "calibration", label: "Kalibrasi ADC (SOP C.1)" },
            { id: "lifecycle", label: "Siklus Unit & Pairing" },
            { id: "datasource", label: "Sumber Data & API" },
            { id: "notifications", label: "04. Notifikasi & Penerima" },
          ] as const
        ).map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              role="tab"
              type="button"
              aria-selected={isActive}
              onClick={(e) => {
                handleSelectTab(tab.id);
                e.currentTarget.scrollIntoView?.({ block: "nearest", inline: "nearest" });
              }}
              className={cn(
                "gcui-focus gcui-tab-item after:hidden shrink-0 px-4 py-3 text-xs font-medium transition-colors whitespace-nowrap",
                isActive
                  ? "text-[var(--gc-primary)]"
                  : "text-[var(--gc-ink-muted)] hover:text-[var(--gc-ink)]",
              )}
            >
              <span>{tab.label}</span>
              {isActive && (
                <m.span
                  layoutId="gcui-config-tab-indicator"
                  transition={SPRING_TAB}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-[var(--gc-primary)]"
                />
              )}
            </button>
          );
        })}
      </div>

      <div className="overflow-x-clip">
        <m.div
          key={activeTab}
          initial={{ x: tabDir * 14 }}
          animate={{ x: 0 }}
          transition={{ duration: 0.22, ease: EASE_SMOOTH }}
          className="space-y-6 p-4 sm:p-6"
        >
          {activeTab === "params" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] px-4 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-[var(--gc-ink)]">
                    Status Piggyback ACK Armada:
                  </span>
                  <span className="gcui-mono text-[var(--gc-ink-secondary)]">
                    {ackSummary.pendingUnits.length} menunggu ACK · {ackSummary.syncedCount}{" "}
                    tersinkronisasi
                  </span>
                </div>
                {ackSummary.pendingUnits.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {ackSummary.pendingUnits.map((u) => (
                      <button
                        key={u.unit_id}
                        type="button"
                        onClick={() => selectUnit(u.unit_id)}
                        className={cn(
                          "gcui-focus min-h-[34px] rounded-[6px] border px-2.5 gcui-mono text-xs font-medium",
                          u.unit_id === selected.unit_id
                            ? "border-[var(--gc-warning)] bg-[var(--gc-warning-bg)] text-[var(--gc-warning)]"
                            : "border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink)] hover:bg-[var(--gc-hover)]",
                        )}
                      >
                        {u.bay} · {u.unit_id}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
                <GcuiCard
                  title="Parameter Operasional NVS"
                  subtitle="Perubahan dikirim otomatis melalui respons HTTP 200 Piggyback ACK saat ESP32 melapor"
                  className="xl:col-span-7"
                >
                  <form onSubmit={handleSaveParams} className="space-y-4 text-xs">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <label className="block space-y-1">
                        <span className="font-medium text-[var(--gc-ink-secondary)]">
                          Ambang Tegangan Kritis (V)
                        </span>
                        <input
                          type="number"
                          step="0.05"
                          value={critVInput}
                          onChange={(e) => setCritVInput(e.target.value)}
                          className="gcui-focus gcui-control h-11 w-full rounded-[6px] bg-[var(--gc-surface)] px-3 gcui-mono text-xs text-[var(--gc-ink)] lg:h-9"
                        />
                        <span className="text-xs text-[var(--gc-ink-muted)]">
                          Rentang aman 5.1 V sampai 15.9 V (standar aki 11.80 V)
                        </span>
                      </label>

                      <div className="sm:col-span-2 rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] p-3">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <span className="block text-xs font-semibold text-[var(--gc-ink)]">
                              Mode Deep Sleep (ON / OFF)
                            </span>
                            <span className="block text-xs leading-relaxed text-[var(--gc-ink-secondary)]">
                              {deepSleepInput
                                ? "ON: perangkat mengaktifkan tidur hemat daya mengikuti jadwal sleep_cfg (5 Menit sampai 6 Jam)."
                                : "OFF: perangkat bangun kontinu (polling cepat sesuai fast_poll_s), cocok untuk pemantauan langsung di bengkel atau uji meja tanpa memutus koneksi Wi-Fi."}
                            </span>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={deepSleepInput}
                            aria-label="Mode Deep Sleep (ON / OFF)"
                            disabled={!canManageNodeConfig}
                            title={
                              !canManageNodeConfig
                                ? "Memerlukan izin Admin Cabang atau Super Admin"
                                : undefined
                            }
                            onClick={() => setDeepSleepInput((prev) => !prev)}
                            className={`gcui-focus orion-chip-interactive inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-[6px] border px-3 text-xs font-semibold tabular-nums disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-[36px] ${
                              deepSleepInput
                                ? "border-[var(--gc-primary)] bg-[var(--gc-primary)] text-white"
                                : "border-[var(--gc-border-strong)] bg-[var(--gc-surface)] text-[var(--gc-ink)]"
                            }`}
                          >
                            <span>{deepSleepInput ? "ON" : "OFF"}</span>
                          </button>
                        </div>
                      </div>

                      <label className="block space-y-1">
                        <span className="font-medium text-[var(--gc-ink-secondary)]">
                          Interval Deep Sleep
                        </span>
                        <select
                          value={sleepCfgInput}
                          onChange={(e) => setSleepCfgInput(e.target.value)}
                          className="gcui-focus gcui-control h-11 w-full rounded-[6px] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)] lg:h-9"
                        >
                          {SLEEP_CFG_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        {!deepSleepInput && (
                          <span className="block text-xs text-[var(--gc-ink-muted)]">
                            Jadwal tidur dijeda sementara karena Mode Deep Sleep berstatus OFF.
                          </span>
                        )}
                      </label>

                      <label className="block space-y-1">
                        <span className="font-medium text-[var(--gc-ink-secondary)]">
                          Fast Poll Mesin Hidup (detik)
                        </span>
                        <input
                          type="number"
                          value={fastPollInput}
                          onChange={(e) => setFastPollInput(e.target.value)}
                          className="gcui-focus gcui-control h-11 w-full rounded-[6px] bg-[var(--gc-surface)] px-3 gcui-mono text-xs text-[var(--gc-ink)] lg:h-9"
                        />
                      </label>

                      <label className="block space-y-1">
                        <span className="font-medium text-[var(--gc-ink-secondary)]">
                          Debounce Gerbang Server (x)
                        </span>
                        <input
                          type="number"
                          value={debounceInput}
                          onChange={(e) => setDebounceInput(e.target.value)}
                          className="gcui-focus gcui-control h-11 w-full rounded-[6px] bg-[var(--gc-surface)] px-3 gcui-mono text-xs text-[var(--gc-ink)] lg:h-9"
                        />
                      </label>
                    </div>

                    {!paramValidation.valid && (
                      <GcuiNoticeBanner
                        tone="danger"
                        title="Validasi Parameter Gagal"
                        message={paramValidation.errors.join(" ")}
                      />
                    )}

                    <div className="flex items-center justify-end gap-2 border-t border-[var(--gc-border)] pt-3">
                      {justSavedParams && (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--gc-success)]">
                          <ResolveCheck animateIn={true} />
                          <span>Tersimpan</span>
                        </span>
                      )}
                      <button
                        type="submit"
                        disabled={savingParams || !paramValidation.valid || !canManageNodeConfig}
                        title={
                          !canManageNodeConfig
                            ? "Memerlukan izin Admin Cabang atau Super Admin"
                            : undefined
                        }
                        className="gcui-focus gcui-btn-primary inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-4 text-xs font-medium disabled:opacity-60 lg:min-h-[36px]"
                      >
                        <Save className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{savingParams ? "Menyimpan..." : "Simpan & Antrekan ACK"}</span>
                      </button>
                    </div>
                  </form>
                </GcuiCard>

                <GcuiCard
                  title="Status Sinkronisasi Piggyback ACK"
                  subtitle="Payload JSON yang dikirim server pada POST simpan_data.php berikutnya"
                  className="xl:col-span-5"
                  actions={
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await copyTextToClipboard(wireAckPreview);
                          if (ok) toast.success("Payload JSON Piggyback ACK disalin");
                          else toast.error("Gagal menyalin JSON");
                        }}
                        className="gcui-focus orion-chip-interactive gcui-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-2.5 text-xs font-medium sm:min-h-[36px]"
                      >
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Salin JSON</span>
                      </button>
                      <GcuiStatusPill
                        label={currentCfg.pending_ack ? "Menunggu ESP32" : "Tersinkronisasi"}
                        tone={currentCfg.pending_ack ? "warning" : "neutral"}
                        icon={currentCfg.pending_ack ? "warn" : "none"}
                      />
                    </div>
                  }
                >
                  <div className="space-y-3">
                    <div className="flex items-center gap-2 text-xs text-[var(--gc-ink-secondary)]">
                      {currentCfg.pending_ack ? (
                        <>
                          <Clock className="h-4 w-4 text-[var(--gc-warning)]" aria-hidden="true" />
                          <span>Menunggu ESP32 mengirim paket telemetry berikutnya</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2
                            className="h-4 w-4 text-[var(--gc-ink-muted)]"
                            aria-hidden="true"
                          />
                          <span>
                            Konfigurasi terakhir sudah diterima dan diterapkan di NVS node
                          </span>
                        </>
                      )}
                    </div>
                    <pre className="overflow-x-auto rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] p-3 gcui-mono text-xs leading-relaxed text-[var(--gc-ink)]">
                      {wireAckPreview}
                    </pre>
                  </div>
                </GcuiCard>
              </div>
            </div>
          )}

          {activeTab === "calibration" && (
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
              <GcuiCard
                title="Tabel Kalibrasi 4 Titik (SOP C.1)"
                subtitle="Masukkan pembacaan multimeter terminal aki (V) terhadap pembacaan mentah GPIO34 (mV)"
                className="xl:col-span-7"
                actions={
                  <div className="flex items-center gap-2">
                    {(["2", "1"] as PcbVersionKey[]).map((ver) => (
                      <button
                        key={ver}
                        type="button"
                        onClick={() => {
                          setPcbPreset(ver);
                          setCalPoints(PCB_ADC_PRESETS[ver].points.map((p) => ({ ...p })));
                        }}
                        className={cn(
                          "gcui-focus min-h-[44px] rounded-[6px] border px-3 text-xs font-medium lg:min-h-[36px]",
                          pcbPreset === ver
                            ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
                            : "border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]",
                        )}
                      >
                        Preset PCB v{ver}.0
                      </button>
                    ))}
                  </div>
                }
              >
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] px-3 py-2 text-xs">
                    <span>
                      ADC Mentah Node Saat Ini:{" "}
                      <strong className="gcui-mono text-[var(--gc-ink)]">
                        {selected.telemetry.adc_raw_mv} mV
                      </strong>{" "}
                      (V_bat:{" "}
                      <span className="gcui-mono">{selected.telemetry.v_bat.toFixed(2)} V</span>)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setCalPoints((prev) =>
                          prev.map((row, idx) =>
                            idx === 0 ? { ...row, mv: String(selected.telemetry.adc_raw_mv) } : row,
                          ),
                        );
                        toast.info(`Nilai ${selected.telemetry.adc_raw_mv} mV diisikan ke Baris 1`);
                      }}
                      className="gcui-focus min-h-[36px] text-xs font-medium text-[var(--gc-primary)] hover:underline"
                    >
                      Salin mV live ke Baris 1
                    </button>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[var(--gc-border)] bg-[var(--gc-surface-alt)] text-xs font-medium text-[var(--gc-ink-secondary)]">
                        <tr>
                          <th className="px-3 py-2">Titik</th>
                          <th className="px-3 py-2">Tegangan Multimeter (V)</th>
                          <th className="px-3 py-2">ADC Raw GPIO34 (mV)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--gc-border)]">
                        {calPoints.map((pt, idx) => (
                          <tr key={idx}>
                            <td className="px-3 py-2 gcui-mono text-[var(--gc-ink-muted)]">
                              #{idx + 1}
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="number"
                                step="0.01"
                                aria-label={`Tegangan multimeter titik ${idx + 1}`}
                                value={pt.dmm}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setCalPoints((prev) =>
                                    prev.map((r, i) => (i === idx ? { ...r, dmm: val } : r)),
                                  );
                                }}
                                className="gcui-focus gcui-control h-10 w-full rounded-[6px] bg-[var(--gc-surface)] px-2 gcui-mono text-xs lg:h-9"
                              />
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="number"
                                step="1"
                                aria-label={`ADC mV titik ${idx + 1}`}
                                value={pt.mv}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setCalPoints((prev) =>
                                    prev.map((r, i) => (i === idx ? { ...r, mv: val } : r)),
                                  );
                                }}
                                className="gcui-focus gcui-control h-10 w-full rounded-[6px] bg-[var(--gc-surface)] px-2 gcui-mono text-xs lg:h-9"
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {!calValidation.valid && (
                    <GcuiNoticeBanner
                      tone="warning"
                      title="Regresi OLS Belum Valid"
                      message={calValidation.errors.join(" ")}
                    />
                  )}
                </div>
              </GcuiCard>

              <div className="space-y-6 xl:col-span-5">
                <GcuiCard
                  title="Hasil Regresi Linear OLS"
                  subtitle={`Rumus: V_bat = (ADC_mV x slope) + offset · ${PCB_ADC_PRESETS[pcbPreset].label}`}
                >
                  <div className="space-y-4">
                    <dl className="space-y-2.5 rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] p-4 text-xs">
                      <div className="flex items-center justify-between">
                        <dt className="text-[var(--gc-ink-muted)]">Slope (m)</dt>
                        <dd className="gcui-mono font-medium text-[var(--gc-ink)]">
                          {calFit.slope.toFixed(7)}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between">
                        <dt className="text-[var(--gc-ink-muted)]">Offset (c)</dt>
                        <dd className="gcui-mono font-medium text-[var(--gc-ink)]">
                          {calFit.offset.toFixed(4)} V
                        </dd>
                      </div>
                      <div className="flex items-center justify-between border-t border-[var(--gc-border)] pt-2">
                        <dt className="text-[var(--gc-ink-muted)]">Koefisien Determinasi (R2)</dt>
                        <dd
                          className={cn(
                            "gcui-mono font-medium",
                            calFit.rSquared >= 0.99
                              ? "text-[var(--gc-ink)]"
                              : "text-[var(--gc-danger)]",
                          )}
                        >
                          {calFit.rSquared.toFixed(6)}
                        </dd>
                      </div>
                    </dl>

                    <button
                      type="button"
                      onClick={handleApplyCalibration}
                      disabled={savingCal || !calValidation.valid || !canManageNodeConfig}
                      title={
                        !canManageNodeConfig
                          ? "Memerlukan izin Admin Cabang atau Super Admin"
                          : undefined
                      }
                      className="gcui-focus gcui-btn-primary flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[6px] px-4 text-xs font-medium disabled:opacity-60 lg:min-h-[40px]"
                    >
                      {justSavedCal ? (
                        <ResolveCheck animateIn={true} />
                      ) : (
                        <HardDriveUpload className="h-4 w-4" aria-hidden="true" />
                      )}
                      <span>
                        {savingCal
                          ? "Mengirim..."
                          : justSavedCal
                            ? "Kalibrasi OTA Terjadwal"
                            : "Simpan & Kirim Kalibrasi OTA ke ESP32"}
                      </span>
                    </button>
                  </div>
                </GcuiCard>

                <GcuiCard
                  title="Verifikasi Residual Titik Uji"
                  subtitle="Selisih prediksi kurva OLS terhadap pembacaan multimeter"
                  noPadding
                >
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[var(--gc-border)] bg-[var(--gc-surface-alt)] text-xs font-medium text-[var(--gc-ink-secondary)]">
                        <tr>
                          <th className="px-3 py-2">Titik</th>
                          <th className="px-3 py-2 text-right">DMM (V)</th>
                          <th className="px-3 py-2 text-right">Prediksi (V)</th>
                          <th className="px-3 py-2 text-right">Deviasi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--gc-border)]">
                        {calPoints.map((pt, idx) => {
                          const dmm = Number(pt.dmm);
                          const mv = Number(pt.mv);
                          const validRow = Number.isFinite(dmm) && Number.isFinite(mv);
                          const predV = validRow ? mv * calFit.slope + calFit.offset : 0;
                          const errMv = validRow ? Math.round((predV - dmm) * 1000) : 0;
                          const absErr = Math.abs(errMv);
                          return (
                            <tr key={idx}>
                              <td className="px-3 py-2 gcui-mono text-[var(--gc-ink-muted)]">
                                #{idx + 1}
                              </td>
                              <td className="px-3 py-2 text-right gcui-mono">
                                {validRow ? dmm.toFixed(2) : "--"}
                              </td>
                              <td className="px-3 py-2 text-right gcui-mono">
                                {validRow ? predV.toFixed(3) : "--"}
                              </td>
                              <td
                                className={cn(
                                  "px-3 py-2 text-right gcui-mono font-medium",
                                  !validRow
                                    ? "text-[var(--gc-ink-muted)]"
                                    : absErr <= 30
                                      ? "text-[var(--gc-ink)]"
                                      : "text-[var(--gc-warning)]",
                                )}
                              >
                                {validRow ? `${errMv >= 0 ? `+${errMv}` : errMv} mV` : "--"}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </GcuiCard>
              </div>
            </div>
          )}

          {activeTab === "lifecycle" && (
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
              <GcuiCard
                title="Daftar Node Aktif & Lepas Perangkat (Unpair)"
                subtitle="Lepas penautan ESP32 saat kendaraan terjual agar siap dipasangkan ke unit stok baru"
                className="xl:col-span-7"
                noPadding
                actions={
                  <div className="relative w-full sm:w-56">
                    <Search
                      className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--gc-ink-muted)]"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={lifecycleQuery}
                      onChange={(e) => setLifecycleQuery(e.target.value)}
                      placeholder="Cari unit, bay, atau VIN"
                      aria-label="Cari unit untuk unpair atau pairing"
                      className="gcui-focus gcui-control h-10 w-full rounded-[6px] bg-[var(--gc-surface)] pl-8 pr-3 text-xs text-[var(--gc-ink)] lg:h-9"
                    />
                  </div>
                }
              >
                <div className="divide-y divide-[var(--gc-border)]">
                  {lifecycleUnits.map((u) => {
                    const conn = getUnitConnectionState(u, dataSource === "LIVE_API");
                    const isUnpaired = unpaired.includes(u.unit_id);
                    const isConfirming = confirmUnpairId === u.unit_id;
                    return (
                      <div
                        key={u.unit_id}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="gcui-mono font-semibold text-[var(--gc-ink)]">
                              {u.unit_id}
                            </span>
                            <GcuiStatusPill
                              label={isUnpaired ? "Menunggu Unit Baru" : `Bay ${u.bay}`}
                              tone={isUnpaired ? "warning" : "neutral"}
                            />
                            <span className="text-[var(--gc-ink-muted)]">{conn.badgeText}</span>
                          </div>
                          <p className="truncate text-[var(--gc-ink-secondary)]">
                            {u.model} {u.trim} · VIN <span className="gcui-mono">{u.vin}</span>
                          </p>
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setRepairTargetId(u.unit_id);
                              selectUnit(u.unit_id);
                            }}
                            className="gcui-focus gcui-btn-secondary inline-flex min-h-[40px] items-center gap-1 rounded-[6px] px-2.5 text-xs font-medium lg:min-h-[32px]"
                          >
                            <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Tautkan Ulang</span>
                          </button>
                          {!isUnpaired &&
                            (isConfirming ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={!canManageNodeConfig}
                                  onClick={() => {
                                    unpairUnit(u.unit_id);
                                    setConfirmUnpairId(null);
                                    setRepairTargetId(u.unit_id);
                                    toast.warning(
                                      `Node ${u.unit_id} dilepas dari kendaraan dan siap re-pair`,
                                    );
                                  }}
                                  className="gcui-focus min-h-[40px] rounded-[6px] bg-[var(--gc-danger)] px-2.5 text-xs font-medium text-white lg:min-h-[32px]"
                                >
                                  Konfirmasi Lepas
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmUnpairId(null)}
                                  className="gcui-focus gcui-btn-secondary min-h-[40px] rounded-[6px] px-2.5 text-xs font-medium lg:min-h-[32px]"
                                >
                                  Batal
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmUnpairId(u.unit_id)}
                                className="gcui-focus gcui-btn-secondary inline-flex min-h-[40px] items-center gap-1 rounded-[6px] px-2.5 text-xs font-medium text-[var(--gc-danger)] lg:min-h-[32px]"
                              >
                                <Link2Off className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Lepas (Unpair)</span>
                              </button>
                            ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </GcuiCard>

              <GcuiCard
                title="Pasang Ulang Node ke Kendaraan Baru (Re-Pair)"
                subtitle="Dekode VIN ISO 3779 otomatis tanpa mengganggu ID hardware modul ESP32"
                className="xl:col-span-5"
                actions={
                  unpaired.length > 0 ? (
                    <GcuiStatusPill label={`${unpaired.length} node lepas`} tone="warning" />
                  ) : undefined
                }
              >
                <form onSubmit={(e) => void handleRepairSubmit(e)} className="space-y-3.5 text-xs">
                  <label className="block space-y-1">
                    <span className="font-medium text-[var(--gc-ink-secondary)]">
                      Target Node ESP32
                    </span>
                    <select
                      aria-label="Target node untuk pairing ulang"
                      value={repairTargetId}
                      onChange={(e) => setRepairTargetId(e.target.value)}
                      className="gcui-focus gcui-control h-11 w-full rounded-[6px] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)] lg:h-9"
                    >
                      {units.map((u) => (
                        <option key={u.unit_id} value={u.unit_id}>
                          {u.unit_id} ({unpaired.includes(u.unit_id) ? "Lepas" : `Bay ${u.bay}`})
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="font-medium text-[var(--gc-ink-secondary)]">
                      Nomor Rangka Kendaraan Baru (VIN 17-Digit)
                    </span>
                    <input
                      type="text"
                      value={repairVin}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase();
                        setRepairVin(val);
                        const decoded = val.trim().length >= 3 ? decodeVinClient(val) : null;
                        if (decoded?.model && !decoded.is_placeholder) {
                          setRepairModel(decoded.model);
                        }
                      }}
                      placeholder="Contoh: MK2NCXTM0RJ014209"
                      className="gcui-focus gcui-control h-11 w-full rounded-[6px] bg-[var(--gc-surface)] px-3 gcui-mono text-xs text-[var(--gc-ink)] lg:h-9"
                    />
                  </label>

                  {repairDecodedVin && (
                    <div className="rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] px-3 py-2 text-xs">
                      <p className="font-medium text-[var(--gc-ink)]">{repairDecodedVin.summary}</p>
                      <p className="gcui-mono text-[var(--gc-ink-muted)]">
                        {repairDecodedVin.wmi} · {repairDecodedVin.country ?? "N/A"} · Tahun{" "}
                        {repairDecodedVin.year ?? "--"}
                      </p>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="block space-y-1">
                      <span className="font-medium text-[var(--gc-ink-secondary)]">
                        Model Mitsubishi
                      </span>
                      <select
                        value={repairModel}
                        onChange={(e) => setRepairModel(e.target.value)}
                        className="gcui-focus gcui-control h-11 w-full rounded-[6px] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)] lg:h-9"
                      >
                        {MITSUBISHI_MODEL_CATALOG.map((mName) => (
                          <option key={mName} value={mName}>
                            {mName}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block space-y-1">
                      <span className="font-medium text-[var(--gc-ink-secondary)]">
                        Warna Eksterior
                      </span>
                      <select
                        value={repairColor}
                        onChange={(e) => setRepairColor(e.target.value)}
                        className="gcui-focus gcui-control h-11 w-full rounded-[6px] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)] lg:h-9"
                      >
                        {BAY_COLORS.map((cName) => (
                          <option key={cName} value={cName}>
                            {cName}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <label className="block space-y-1">
                    <span className="font-medium text-[var(--gc-ink-secondary)]">
                      Lokasi Bay Parkir
                    </span>
                    <input
                      type="text"
                      value={repairBay}
                      onChange={(e) => setRepairBay(e.target.value.toUpperCase())}
                      placeholder="Contoh: A-04 atau B-11"
                      className="gcui-focus gcui-control h-11 w-full rounded-[6px] bg-[var(--gc-surface)] px-3 gcui-mono text-xs text-[var(--gc-ink)] lg:h-9"
                    />
                  </label>

                  <button
                    type="submit"
                    disabled={repairing || !canManageNodeConfig}
                    title={
                      !canManageNodeConfig
                        ? "Memerlukan izin Admin Cabang atau Super Admin"
                        : undefined
                    }
                    className="gcui-focus gcui-btn-primary inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[6px] px-4 text-xs font-medium disabled:opacity-60 lg:min-h-[38px]"
                  >
                    <Link2 className="h-4 w-4" aria-hidden="true" />
                    <span>{repairing ? "Menyimpan..." : "Tautkan Ulang Node"}</span>
                  </button>
                </form>
              </GcuiCard>

              <div className="xl:col-span-12">
                <DeviceCredentialsPanel variant="gcui" />
              </div>
            </div>
          )}

          {activeTab === "datasource" && (
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
              <GcuiCard
                title="Koneksi Sumber Data Telemetri"
                subtitle="Berlaku global untuk seluruh halaman ORION Cloud Console"
                className="xl:col-span-7"
                actions={
                  <Database className="h-4 w-4 text-[var(--gc-ink-muted)]" aria-hidden="true" />
                }
              >
                <div className="space-y-4 text-xs">
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        { id: "LIVE_API", label: "Live API (MySQL Production)" },
                        { id: "SIMULATOR", label: "Simulator Lokal (Demo)" },
                      ] as const
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setDataSource(mode.id)}
                        className={cn(
                          "gcui-focus min-h-[44px] rounded-[6px] border px-4 text-xs font-medium lg:min-h-[36px]",
                          dataSource === mode.id
                            ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
                            : "border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]",
                        )}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>

                  <label className="block space-y-1">
                    <span className="font-medium text-[var(--gc-ink-secondary)]">
                      {isLaravelApiUrl(apiUrl) || Boolean(resolveLaravelApiBase())
                        ? "URL Endpoint Polling (/api/v1/fleet/live)"
                        : "URL Endpoint Polling (get_data.php)"}
                    </span>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        type="url"
                        value={endpointDraft}
                        placeholder={
                          isLaravelApiUrl(apiUrl) || Boolean(resolveLaravelApiBase())
                            ? "https://api.oriontelemetry.tech/api/v1/fleet/live"
                            : "https://www.oriontelemetry.tech/dipo_api/get_data.php"
                        }
                        onChange={(e) => setEndpointDraft(e.target.value)}
                        className="gcui-focus gcui-control h-11 flex-1 rounded-[6px] bg-[var(--gc-surface)] px-3 gcui-mono text-xs text-[var(--gc-ink)] lg:h-9"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setApiUrl(endpointDraft.trim());
                          toast.success("Endpoint API diperbarui");
                        }}
                        className="gcui-focus gcui-btn-secondary min-h-[44px] rounded-[6px] px-4 text-xs font-medium lg:min-h-[36px]"
                      >
                        Terapkan URL
                      </button>
                    </div>
                  </label>

                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] px-4 py-3">
                    <div>
                      <p className="font-medium text-[var(--gc-ink)]">Status: {apiStatus}</p>
                      <p className="gcui-mono text-xs text-[var(--gc-ink-muted)]">
                        Sinkronisasi terakhir: {lastSyncTime ?? "Belum ada"}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={pollNow}
                      className="gcui-focus gcui-btn-primary inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-3 text-xs font-medium lg:min-h-[36px]"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Tes & Segarkan</span>
                    </button>
                  </div>
                </div>
              </GcuiCard>

              {dataSource === "SIMULATOR" && (
                <GcuiCard
                  title="Simulasi Buffer Two-Tier LittleFS"
                  subtitle="Uji antrean burst sync saat perangkat kembali masuk ke area Wi-Fi gudang"
                  className="xl:col-span-5"
                >
                  <div className="space-y-3 text-xs">
                    <p className="text-[var(--gc-ink-secondary)]">
                      Buffer terisi pada {selected.unit_id}:{" "}
                      <strong className="gcui-mono text-[var(--gc-ink)]">
                        {selected.buffer_used} rekaman
                      </strong>
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          simulateBurstSync(selected.unit_id);
                          toast.info(`Simulasi antrean burst untuk ${selected.unit_id}`);
                        }}
                        className="gcui-focus gcui-btn-secondary min-h-[44px] rounded-[6px] px-3 text-xs font-medium lg:min-h-[36px]"
                      >
                        Tambah Antrean Burst
                      </button>
                      <button
                        type="button"
                        disabled={!canManageNodeConfig}
                        title={
                          !canManageNodeConfig
                            ? "Memerlukan izin Admin Cabang atau Super Admin"
                            : undefined
                        }
                        onClick={() => {
                          flushBuffer(selected.unit_id);
                          toast.success(`Antrean buffer ${selected.unit_id} dikosongkan`);
                        }}
                        className="gcui-focus gcui-btn-primary min-h-[44px] rounded-[6px] px-3 text-xs font-medium disabled:opacity-60 lg:min-h-[36px]"
                      >
                        Flush Buffer Sekarang
                      </button>
                    </div>
                  </div>
                </GcuiCard>
              )}

              <GcuiCard
                title="Pengaturan Tampilan Dashboard Utama (UI Utama)"
                subtitle="Pilih antarmuka default saat pengguna membuka /dashboard. Kedua tampilan tetap tersimpan dan bisa dibuka langsung kapan saja."
                className="xl:col-span-12"
                actions={
                  <div className="flex items-center gap-2">
                    <GcuiStatusPill
                      label={
                        uiSource === "server"
                          ? "Tersimpan Global (MySQL)"
                          : uiSource === "local"
                            ? "Tersimpan Lokal (Browser)"
                            : "Default Sistem (GCUI)"
                      }
                      tone={uiSource === "server" ? "success" : "info"}
                    />
                    <Monitor className="h-4 w-4 text-[var(--gc-ink-muted)]" aria-hidden="true" />
                  </div>
                }
              >
                <div className="space-y-4 text-xs">
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    {DASHBOARD_UI_OPTIONS.map((opt) => {
                      const isPrimary = primaryUi === opt.id;
                      return (
                        <div
                          key={opt.id}
                          className={cn(
                            "flex flex-col justify-between gap-3 rounded-[6px] border p-4 transition-colors",
                            isPrimary
                              ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)]/45"
                              : "border-[var(--gc-border)] bg-[var(--gc-surface-alt)]/60",
                          )}
                        >
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-sm font-semibold text-[var(--gc-ink)]">
                                {opt.label}
                              </span>
                              {isPrimary ? (
                                <GcuiStatusPill label="UI Utama Aktif" tone="neutral" />
                              ) : (
                                <span className="gcui-mono text-xs text-[var(--gc-ink-muted)]">
                                  {opt.route}
                                </span>
                              )}
                            </div>
                            <p className="gcui-mono text-xs text-[var(--gc-ink-muted)]">
                              {opt.badgeText}
                            </p>
                            <p className="leading-relaxed text-[var(--gc-ink-secondary)]">
                              {opt.description}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--gc-border)] pt-3">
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
                                  ...(dataSource === "LIVE_API" ? { apiUrl } : {}),
                                  updatedBy: "GCUI Config",
                                });
                                if (res.syncedGlobal) {
                                  toast.success(`${opt.label} ditetapkan sebagai UI utama global.`);
                                } else {
                                  toast.info(res.message);
                                }
                              }}
                              className={cn(
                                "min-h-[44px] rounded-[6px] px-4 text-xs font-medium lg:min-h-[36px]",
                                isPrimary
                                  ? "gcui-btn-secondary opacity-70"
                                  : "gcui-focus gcui-btn-primary",
                              )}
                            >
                              {isPrimary ? "Sedang Menjadi UI Utama" : "Jadikan UI Utama"}
                            </button>
                            <a
                              href={
                                opt.id === "classic"
                                  ? buildCrossUiSwitchPath("classic", {
                                      unitId: selected.unit_id,
                                      gcuiView: "config",
                                      dataSource,
                                      fleetScale,
                                    })
                                  : buildCrossUiSwitchPath("gcui", {
                                      unitId: selected.unit_id,
                                      gcuiView: "config",
                                      dataSource,
                                      fleetScale,
                                    })
                              }
                              onClick={createLinkClickHandler(
                                opt.id === "classic"
                                  ? buildCrossUiSwitchPath("classic", {
                                      unitId: selected.unit_id,
                                      gcuiView: "config",
                                      dataSource,
                                      fleetScale,
                                    })
                                  : buildCrossUiSwitchPath("gcui", {
                                      unitId: selected.unit_id,
                                      gcuiView: "config",
                                      dataSource,
                                      fleetScale,
                                    }),
                              )}
                              className="gcui-focus gcui-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-3 text-xs font-medium lg:min-h-[36px]"
                            >
                              <span>Buka {opt.shortLabel}</span>
                              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                            </a>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] px-4 py-3 gcui-mono text-xs text-[var(--gc-ink-muted)]">
                    <span>
                      Rute gerbang <strong className="text-[var(--gc-ink)]">/dashboard</strong>{" "}
                      mengikuti UI utama,{" "}
                      <strong className="text-[var(--gc-ink)]">/gcui/dashboard</strong> &amp;{" "}
                      <strong className="text-[var(--gc-ink)]">/classic</strong> selalu bisa dibuka
                      langsung.
                    </span>
                    {uiUpdatedAt && <span>Diperbarui: {uiUpdatedAt}</span>}
                  </div>
                </div>
              </GcuiCard>
            </div>
          )}

          {activeTab === "notifications" && <NotificationSettingsPanel variant="gcui" />}
        </m.div>
      </div>
    </div>
  );
}
