import { useEffect, useMemo, useState } from "react";
import * as m from "motion/react-m";
import {
  CheckCircle2,
  Clock,
  Database,
  ExternalLink,
  HardDriveUpload,
  Monitor,
  RefreshCw,
  Save,
} from "lucide-react";
import { toast } from "sonner";
import { useDashboardUi } from "@/context/dashboard-ui-store";
import { useTelemetry } from "@/context/TelemetryContext";
import { useSafeNavigate } from "@/hooks/useSafeNavigate";
import { buildCrossUiSwitchPath, DASHBOARD_UI_OPTIONS } from "@/lib/dashboard-ui-preference";
import { olsCalibration } from "@/lib/calibration";
import { DURATION, EASE_STANDARD, SPRING_LAYOUT } from "@/lib/motion-tokens";
import { ResolveCheck } from "@/components/hmi/motion-bits";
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

type ConfigTab = "params" | "calibration" | "datasource";

export function GcuiConfigPage() {
  const {
    units,
    selected,
    selectUnit,
    configs,
    updateConfig,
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

  const [activeTab, setActiveTab] = useState<ConfigTab>("params");

  const currentCfg = useMemo(
    () =>
      configs[selected.unit_id] ?? {
        unit_id: selected.unit_id,
        sleep_cfg: 300,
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

  const [endpointDraft, setEndpointDraft] = useState(apiUrl);

  useEffect(() => {
    setCritVInput(String(currentCfg.crit_v));
    setSleepCfgInput(String(currentCfg.sleep_cfg));
    setFastPollInput(String(currentCfg.fast_poll_s));
    setDebounceInput(String(currentCfg.debounce_cnt));
  }, [
    selected.unit_id,
    currentCfg.crit_v,
    currentCfg.sleep_cfg,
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
            className="gcui-focus gcui-control h-11 rounded-[4px] bg-[var(--gc-surface)] px-3 text-xs font-medium text-[var(--gc-ink)] lg:h-9"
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
            { id: "datasource", label: "Sumber Data & API" },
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
                setActiveTab(tab.id);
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
                  transition={SPRING_LAYOUT}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-[var(--gc-primary)]"
                />
              )}
            </button>
          );
        })}
      </div>

      <m.div
        key={activeTab}
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: DURATION.instant, ease: EASE_STANDARD }}
        className="space-y-5 p-4 sm:p-6"
      >
        {activeTab === "params" && (
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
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
                      className="gcui-focus gcui-control h-11 w-full rounded-[4px] bg-[var(--gc-surface)] px-3 gcui-mono text-xs text-[var(--gc-ink)] lg:h-9"
                    />
                    <span className="text-xs text-[var(--gc-ink-muted)]">
                      Rentang aman 5.1 V sampai 15.9 V (standar aki 11.80 V)
                    </span>
                  </label>

                  <label className="block space-y-1">
                    <span className="font-medium text-[var(--gc-ink-secondary)]">
                      Interval Deep Sleep
                    </span>
                    <select
                      value={sleepCfgInput}
                      onChange={(e) => setSleepCfgInput(e.target.value)}
                      className="gcui-focus gcui-control h-11 w-full rounded-[4px] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)] lg:h-9"
                    >
                      {SLEEP_CFG_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="font-medium text-[var(--gc-ink-secondary)]">
                      Fast Poll Mesin Hidup (detik)
                    </span>
                    <input
                      type="number"
                      value={fastPollInput}
                      onChange={(e) => setFastPollInput(e.target.value)}
                      className="gcui-focus gcui-control h-11 w-full rounded-[4px] bg-[var(--gc-surface)] px-3 gcui-mono text-xs text-[var(--gc-ink)] lg:h-9"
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
                      className="gcui-focus gcui-control h-11 w-full rounded-[4px] bg-[var(--gc-surface)] px-3 gcui-mono text-xs text-[var(--gc-ink)] lg:h-9"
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
                    disabled={savingParams || !paramValidation.valid}
                    className="gcui-focus gcui-btn-primary inline-flex min-h-[44px] items-center gap-1.5 rounded-[4px] px-4 text-xs font-medium disabled:opacity-60 lg:min-h-[36px]"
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
                <GcuiStatusPill
                  label={currentCfg.pending_ack ? "Menunggu ESP32" : "Tersinkronisasi"}
                  tone={currentCfg.pending_ack ? "warning" : "neutral"}
                  icon={currentCfg.pending_ack ? "warn" : "none"}
                />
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
                      <span>Konfigurasi terakhir sudah diterima dan diterapkan di NVS node</span>
                    </>
                  )}
                </div>
                <pre className="overflow-x-auto rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] p-3 gcui-mono text-xs leading-relaxed text-[var(--gc-ink)]">
                  {wireAckPreview}
                </pre>
              </div>
            </GcuiCard>
          </div>
        )}

        {activeTab === "calibration" && (
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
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
                        "gcui-focus min-h-[44px] rounded-[4px] border px-2.5 text-xs font-medium lg:min-h-[32px]",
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
                              className="gcui-focus gcui-control h-10 w-full rounded-[4px] bg-[var(--gc-surface)] px-2 gcui-mono text-xs lg:h-8"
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
                              className="gcui-focus gcui-control h-10 w-full rounded-[4px] bg-[var(--gc-surface)] px-2 gcui-mono text-xs lg:h-8"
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

            <div className="space-y-5 xl:col-span-5">
              <GcuiCard
                title="Hasil Regresi Linear OLS"
                subtitle={`Rumus: V_bat = (ADC_mV x slope) + offset · ${PCB_ADC_PRESETS[pcbPreset].label}`}
              >
                <div className="space-y-4">
                  <dl className="space-y-2.5 rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] p-3.5 text-xs">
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
                    disabled={savingCal || !calValidation.valid}
                    className="gcui-focus gcui-btn-primary flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[4px] px-4 text-xs font-medium disabled:opacity-60 lg:min-h-[40px]"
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

        {activeTab === "datasource" && (
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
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
                        "gcui-focus min-h-[44px] rounded-[4px] border px-4 text-xs font-medium lg:min-h-[36px]",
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
                    URL Endpoint Polling (`get_data.php`)
                  </span>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      type="url"
                      value={endpointDraft}
                      onChange={(e) => setEndpointDraft(e.target.value)}
                      className="gcui-focus gcui-control h-11 flex-1 rounded-[4px] bg-[var(--gc-surface)] px-3 gcui-mono text-xs text-[var(--gc-ink)] lg:h-9"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setApiUrl(endpointDraft.trim());
                        toast.success("Endpoint API diperbarui");
                      }}
                      className="gcui-focus gcui-btn-secondary min-h-[44px] rounded-[4px] px-3.5 text-xs font-medium lg:min-h-[36px]"
                    >
                      Terapkan URL
                    </button>
                  </div>
                </label>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] px-3.5 py-2.5">
                  <div>
                    <p className="font-medium text-[var(--gc-ink)]">Status: {apiStatus}</p>
                    <p className="gcui-mono text-xs text-[var(--gc-ink-muted)]">
                      Sinkronisasi terakhir: {lastSyncTime ?? "Belum ada"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={pollNow}
                    className="gcui-focus gcui-btn-primary inline-flex min-h-[44px] items-center gap-1.5 rounded-[4px] px-3 text-xs font-medium lg:min-h-[36px]"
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
                      className="gcui-focus gcui-btn-secondary min-h-[44px] rounded-[4px] px-3 text-xs font-medium lg:min-h-[36px]"
                    >
                      Tambah Antrean Burst
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        flushBuffer(selected.unit_id);
                        toast.success(`Antrean buffer ${selected.unit_id} dikosongkan`);
                      }}
                      className="gcui-focus gcui-btn-primary min-h-[44px] rounded-[4px] px-3 text-xs font-medium lg:min-h-[36px]"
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
                            disabled={isPrimary || isSavingUi}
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
                              "min-h-[44px] rounded-[4px] px-3.5 text-xs font-medium lg:min-h-[36px]",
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
                            className="gcui-focus gcui-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[4px] px-3 text-xs font-medium lg:min-h-[36px]"
                          >
                            <span>Buka {opt.shortLabel}</span>
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] px-3.5 py-2.5 gcui-mono text-xs text-[var(--gc-ink-muted)]">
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
      </m.div>
    </div>
  );
}
