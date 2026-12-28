import { useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Download,
  History,
  Info,
  ShieldCheck,
} from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { LiveNumber } from "@/components/shared/LiveNumber";
import { ObdDiagnosticsDrilldownPanel } from "@/components/shared/ObdDiagnosticsDrilldownPanel";
import { findMetricRegistryItem } from "@/lib/obd-metrics";
import { TelemetryChartTooltip } from "@/components/shared/TelemetryChartTooltip";
import { useTelemetry } from "@/context/TelemetryContext";
import { getUnitConnectionState, type SimState } from "@/data/mockTelemetry";
import { formatCompactCategoryTick } from "@/lib/chart-time-series";
import {
  buildDiagnosticsReportCsv,
  buildFleetDtcSummary,
  copyTextToClipboard,
  downloadCsvFile,
  toLocalIsoDate,
} from "@/lib/log-filters";
import {
  buildDiagnosticsTrendSeries,
  formatRunTimeCompact,
  resolveObdDisplayState,
  resolveWiringRows,
} from "@/lib/obd-diagnostics";
import { resolveUnitVinMetadata } from "@/lib/vin-decoder";
import { describeDtcCode, formatGcuiRssi } from "./gcui-formatters";
import {
  GcuiCard,
  GcuiEmptyState,
  GcuiNoticeBanner,
  GcuiPageHeader,
  GcuiProgressBar,
  GcuiStatusPill,
} from "./GcuiPrimitives";

const SIM_DTC_SAMPLES = ["P0102", "P0115", "P0562", "U0100"];

export function GcuiDiagnosticsPage() {
  const { units, selected, selectUnit, configs, history, dataSource, simulate, injectDtc } =
    useTelemetry();
  const [diagTab, setDiagTab] = useState<"overview" | "timelapse">(() => {
    if (typeof window === "undefined") return "overview";
    const rawMetric = new URLSearchParams(window.location.search).get("metric")?.trim() ?? "";
    return rawMetric && findMetricRegistryItem(rawMetric) ? "timelapse" : "overview";
  });

  const t = selected.telemetry;
  const isLiveApi = dataSource === "LIVE_API";
  const critV = configs[selected.unit_id]?.crit_v ?? 11.8;
  const conn = getUnitConnectionState(selected, isLiveApi);
  const obd = resolveObdDisplayState(selected);
  const obdVals = obd.values;
  const isLastKnown = obd.mode === "LAST_KNOWN";
  const isMirage = selected.model.toUpperCase().includes("MIRAGE");
  const rssiInfo = formatGcuiRssi(t.rssi, conn.isOnline);
  const vinMeta = resolveUnitVinMetadata(selected);
  const fleetDtc = useMemo(() => buildFleetDtcSummary(units), [units]);
  const trendSeries = useMemo(
    () =>
      buildDiagnosticsTrendSeries({
        historyPoints: history[selected.unit_id],
        unit: selected,
        isLiveApi,
        liveSamples: [],
      }),
    [history, selected, isLiveApi],
  );
  const wiringRows = useMemo(
    () => resolveWiringRows(selected, critV, configs[selected.unit_id]),
    [selected, critV, configs],
  );

  const liveNodeMetrics: ReadonlyArray<{
    label: string;
    numericValue?: number | undefined;
    decimals?: number | undefined;
    staticValue?: string | undefined;
    unit: string;
    note: string;
  }> = [
    {
      label: "V_BAT Terminal Aki",
      numericValue: t.v_bat,
      decimals: 2,
      unit: "V",
      note: "Langsung dari pin aki · 24/7",
    },
    {
      label: "ADC Mentah GPIO34",
      numericValue: t.adc_raw_mv,
      decimals: 0,
      unit: "mV",
      note: "Pembagi tegangan presisi",
    },
    {
      label: "Suhu RTC DS3231",
      numericValue: t.rtc_temp_c,
      decimals: 1,
      unit: "°C",
      note: "Kompensasi termal 24/7",
    },
    {
      label: "Arus Siaga Shunt R5",
      numericValue: t.shunt_sleep_ua,
      decimals: 0,
      unit: "µA",
      note: "Konsumsi tidur node",
    },
    {
      label: "Sinyal Wi-Fi RSSI",
      staticValue: rssiInfo.value,
      unit: "",
      note: rssiInfo.note,
    },
  ];

  const metricGroups: ReadonlyArray<{
    title: string;
    items: ReadonlyArray<{
      label: string;
      numericValue?: number | undefined;
      decimals?: number | undefined;
      staticValue?: string | undefined;
      unit: string;
      pct?: number | undefined;
      tone?: "info" | "warning" | "success" | undefined;
    }>;
  }> = [
    {
      title: "Mesin & Pembakaran",
      items: [
        {
          label: "Putaran Mesin (RPM)",
          numericValue: obdVals ? obdVals.rpm : undefined,
          decimals: 0,
          staticValue: obdVals ? undefined : "--",
          unit: obdVals ? "rpm" : "Mesin mati",
        },
        {
          label: "Suhu Coolant",
          numericValue: obdVals ? obdVals.temp_c : undefined,
          decimals: 0,
          staticValue: obdVals ? undefined : "--",
          unit: obdVals ? "°C" : "Mesin mati",
        },
        {
          label: "Tekanan Intake (MAP)",
          numericValue: obdVals ? obdVals.map_kpa : undefined,
          decimals: 0,
          staticValue: obdVals ? undefined : "--",
          unit: obdVals ? "kPa" : "Mesin mati",
        },
        {
          label: "Suhu Udara Masuk (IAT)",
          numericValue: obdVals ? obdVals.iat_c : undefined,
          decimals: 0,
          staticValue: obdVals ? undefined : "--",
          unit: obdVals ? "°C" : "Mesin mati",
        },
      ],
    },
    {
      title: "Beban, Throttle & Bahan Bakar",
      items: [
        {
          label: "Beban Mesin",
          numericValue: obdVals ? obdVals.load_pct : undefined,
          decimals: 1,
          staticValue: obdVals ? undefined : "--",
          unit: obdVals ? "%" : "Mesin mati",
          pct: obdVals ? obdVals.load_pct : undefined,
          tone: obdVals && obdVals.load_pct > 80 ? "warning" : "info",
        },
        {
          label: "Posisi Throttle (TPS)",
          numericValue: obdVals ? obdVals.tps_pct : undefined,
          decimals: 1,
          staticValue: obdVals ? undefined : "--",
          unit: obdVals ? "%" : "Mesin mati",
          pct: obdVals ? obdVals.tps_pct : undefined,
          tone: "info",
        },
        {
          label: "Level Tangki BBM",
          numericValue: obdVals ? obdVals.fuel_pct : undefined,
          decimals: 1,
          staticValue: obdVals ? undefined : "--",
          unit: obdVals ? "%" : "Mesin mati",
          pct: obdVals ? Math.min(100, Math.max(0, obdVals.fuel_pct)) : undefined,
          tone: obdVals && obdVals.fuel_pct < 20 ? "warning" : "success",
        },
        {
          label: "Laju BBM (Estimasi)",
          numericValue: obdVals ? obdVals.fuel_rate_lh : undefined,
          decimals: 2,
          staticValue: obdVals ? undefined : "--",
          unit: obdVals ? "L/jam" : "Mesin mati",
        },
      ],
    },
    {
      title: "Kelistrikan ECU & Pengapian",
      items: [
        {
          label: "Tegangan ECU (PID 42)",
          numericValue: obdVals ? obdVals.ecu_v : undefined,
          decimals: 2,
          staticValue: obdVals ? undefined : "--",
          unit: obdVals ? "V" : "Mesin mati",
        },
        {
          label: "Sudut Pengapian",
          numericValue: obdVals ? obdVals.ign_deg : undefined,
          decimals: 1,
          staticValue: obdVals ? undefined : "--",
          unit: obdVals ? "°" : "Mesin mati",
        },
        {
          label: "Kecepatan Kendaraan",
          numericValue: obdVals ? obdVals.speed_kmh : undefined,
          decimals: 0,
          staticValue: obdVals ? undefined : "--",
          unit: obdVals ? "km/jam" : "Mesin mati",
        },
        {
          label: "Durasi Mesin Hidup",
          staticValue: obdVals ? formatRunTimeCompact(obdVals.run_time_s) : "--",
          unit: obdVals ? "" : "Mesin mati",
        },
      ],
    },
  ];

  const effectiveMilOn = Boolean(t.mil_on) || t.dtc_cnt > 0 || Boolean(obdVals?.mil_on);
  const effectiveDtcCnt = t.dtc_cnt > 0 ? t.dtc_cnt : (obdVals?.dtc_cnt ?? 0);
  const effectiveDistClr = obdVals ? obdVals.dist_clr_km : (t.dist_clr_km ?? 0);
  const effectiveDtcRaw =
    t.dtc && t.dtc !== "NONE" ? t.dtc : obdVals?.dtc && obdVals.dtc !== "NONE" ? obdVals.dtc : "";
  const dtcCodes = effectiveDtcRaw
    ? effectiveDtcRaw
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean)
    : [];

  return (
    <div className="flex flex-col">
      <GcuiPageHeader
        groupLabel="Operasional"
        title="Diagnostik OBD-II"
        subtitle="Pembacaan parameter mesin CAN bus Mode 01 & kode gangguan Mode 03 (Read-Only aman bagi ECU)"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Pilih unit diagnostik OBD-II"
              value={selected.unit_id}
              onChange={(e) => selectUnit(e.target.value)}
              className="gcui-focus gcui-control h-11 rounded-[6px] bg-[var(--gc-surface)] px-3 text-xs font-medium text-[var(--gc-ink)] lg:h-9"
            >
              {units.map((u) => (
                <option key={u.unit_id} value={u.unit_id}>
                  {u.bay} · {u.model} {u.trim} ({u.unit_id})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                const csv = buildDiagnosticsReportCsv(selected, obd, dtcCodes);
                downloadCsvFile(
                  csv,
                  `orion-obd-${selected.unit_id}-${toLocalIsoDate(new Date())}.csv`,
                );
                toast.success(`Laporan diagnostik CSV ${selected.unit_id} diunduh.`);
              }}
              className="gcui-focus gcui-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-3 text-xs font-medium lg:min-h-[36px]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ekspor CSV</span>
            </button>
          </div>
        }
      />

      <div
        role="tablist"
        aria-label="Tampilan Diagnostik OBD-II"
        className="gcui-tablist flex overflow-x-auto border-b border-[var(--gc-border)] bg-[var(--gc-surface)] px-4 sm:px-6"
      >
        <button
          id="gcui-diag-tab-overview"
          role="tab"
          type="button"
          aria-selected={diagTab === "overview"}
          onClick={() => setDiagTab("overview")}
          className={`gcui-focus inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 border-b-2 px-4 text-xs font-medium transition-colors lg:min-h-[40px] ${
            diagTab === "overview"
              ? "border-[var(--gc-primary)] text-[var(--gc-primary)]"
              : "border-transparent text-[var(--gc-ink-secondary)] hover:text-[var(--gc-ink)]"
          }`}
        >
          <span>Ringkasan &amp; Diagnostik</span>
        </button>
        <button
          id="gcui-diag-tab-timelapse"
          role="tab"
          type="button"
          aria-selected={diagTab === "timelapse"}
          onClick={() => setDiagTab("timelapse")}
          className={`gcui-focus inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 border-b-2 px-4 text-xs font-medium transition-colors lg:min-h-[40px] ${
            diagTab === "timelapse"
              ? "border-[var(--gc-primary)] text-[var(--gc-primary)]"
              : "border-transparent text-[var(--gc-ink-secondary)] hover:text-[var(--gc-ink)]"
          }`}
        >
          <History className="h-3.5 w-3.5" aria-hidden="true" />
          <span>04. Detail &amp; Log Parameter OBD-II</span>
        </button>
      </div>

      {diagTab === "timelapse" ? (
        <div
          id="gcui-diag-panel-timelapse"
          role="tabpanel"
          aria-labelledby="gcui-diag-tab-timelapse"
          className="p-4 sm:p-6"
        >
          <ObdDiagnosticsDrilldownPanel variant="gcui" />
        </div>
      ) : (
        <div
          id="gcui-diag-panel-overview"
          role="tabpanel"
          aria-labelledby="gcui-diag-tab-overview"
          className="space-y-6 p-4 sm:p-6"
        >
          <GcuiNoticeBanner
            tone={t.can_ok === false ? "danger" : t.engine_on ? "success" : "info"}
            title={
              t.can_ok === false
                ? "Komunikasi CAN Transceiver Bermasalah"
                : t.engine_on
                  ? "Bus CAN Aktif · Mesin Menyala"
                  : isLastKnown
                    ? "Mesin OFF · Menampilkan Data Terakhir ECU"
                    : "Bus CAN Siaga (Read-Only · Kunci Kontak OFF)"
            }
            message={
              t.can_ok === false
                ? isLastKnown
                  ? `Periksa sambungan jalur pin CAN-H (GPIO21) / CAN-L (GPIO22) atau transceiver SN65HVD230 di slot OBD-II. Data terakhir ECU (${obd.recordedAtLabel}) tetap ditampilkan.`
                  : "Periksa sambungan jalur pin CAN-H (GPIO21) / CAN-L (GPIO22) atau transceiver SN65HVD230 di slot OBD-II."
                : t.engine_on
                  ? isMirage
                    ? "Profil Mesin 3A92 1.2L aktif: menggunakan estimasi Speed-Density (MAP + IAT) dan penguncian alamat fisik ECU 0x7E8 agar aman terhadap modul ETACS Mirage."
                    : "Transceiver SN65HVD230 menggunakan filter perangkat keras ISO 15765-4 khusus respons ECU tanpa perintah tulis ke bus kendaraan."
                  : isLastKnown
                    ? `Kunci kontak saat ini OFF. Seluruh 12 parameter OBD-II Mode 01 mempertahankan pembacaan terakhir ECU (${obd.recordedAtLabel}), sedangkan sensor node PCB tetap diperbarui secara real-time.`
                    : isMirage
                      ? "Profil Mesin 3A92 1.2L siaga (kunci OFF): Mode 01 menampilkan tanda pisah (--) hingga kontak ON, sedangkan sensor node PCB tetap aktif 24/7."
                      : "ECU dalam kondisi siaga (kunci OFF): Mode 01 menampilkan tanda pisah (--) hingga kontak ON, sedangkan sensor node PCB tetap aktif 24/7."
            }
          />

          {/* Status Summary Badges */}
          <div className="flex flex-wrap items-center gap-2">
            <GcuiStatusPill
              label={t.can_ok ? "CAN Transceiver: OK" : "CAN Transceiver: Gangguan"}
              tone={t.can_ok ? "neutral" : "danger"}
              icon={t.can_ok ? "none" : "danger"}
            />
            <GcuiStatusPill
              label={effectiveMilOn ? "Check Engine MIL: MENYALA" : "Check Engine MIL: MATI"}
              tone={effectiveMilOn ? "danger" : "neutral"}
            />
            <GcuiStatusPill
              label={`Jumlah DTC: ${effectiveDtcCnt}`}
              tone={effectiveDtcCnt > 0 ? "danger" : "neutral"}
              mono
            />
            <GcuiStatusPill
              label={`Jarak Sejak Reset: ${obdVals ? `${effectiveDistClr} km` : "--"}`}
              tone="neutral"
              mono
            />
            {vinMeta && (
              <GcuiStatusPill
                label={`Mode 0x09 VIN: ${vinMeta.chassis_code ?? vinMeta.brand ?? "Valid"}${vinMeta.year ? ` (${vinMeta.year})` : ""}`}
                tone="neutral"
                mono
              />
            )}
          </div>

          {fleetDtc.unitsWithDtc.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] px-3.5 py-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-[var(--gc-danger)]">
                  DTC Armada Terdeteksi ({fleetDtc.unitsWithDtc.length} unit ·{" "}
                  {fleetDtc.totalDtcCodes} kode):
                </span>
                {fleetDtc.unitsWithDtc.map((item) => {
                  const isActive = item.unit_id === selected.unit_id;
                  return (
                    <button
                      key={item.unit_id}
                      type="button"
                      onClick={() => selectUnit(item.unit_id)}
                      className={`gcui-focus orion-chip-interactive min-h-[44px] rounded-[6px] border px-2.5 gcui-mono text-xs font-medium sm:min-h-[36px] ${
                        isActive
                          ? "border-[var(--gc-danger)] bg-[var(--gc-danger-bg)] text-[var(--gc-danger)]"
                          : "border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink)] hover:bg-[var(--gc-hover)]"
                      }`}
                    >
                      {item.bay} · {item.dtcCodes.length > 0 ? item.dtcCodes.join(", ") : "MIL ON"}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Independent 24/7 Real-Time Node PCB Sensors */}
          <GcuiCard
            title="Sensor Real-Time Node (Aktif 24/7)"
            subtitle={`Pembacaan langsung PCB ORION meski mesin OFF · Pembaruan terakhir: ${selected.last_seen}`}
            actions={
              <GcuiStatusPill
                label={conn.isOnline ? "Live Real-Time" : conn.badgeText}
                tone={conn.isOnline ? "success" : "neutral"}
                icon={conn.isOnline ? "dot" : "none"}
              />
            }
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {liveNodeMetrics.map((m) => (
                <div
                  key={m.label}
                  className="rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] p-3 space-y-1"
                >
                  <p className="text-xs font-medium text-[var(--gc-ink-muted)]">{m.label}</p>
                  <p className="flex items-baseline gap-1.5">
                    <span className="gcui-mono text-lg font-medium text-[var(--gc-ink)]">
                      {typeof m.numericValue === "number" ? (
                        <LiveNumber value={m.numericValue} decimals={m.decimals ?? 0} />
                      ) : (
                        m.staticValue
                      )}
                    </span>
                    {m.unit && <span className="text-xs text-[var(--gc-ink-muted)]">{m.unit}</span>}
                  </p>
                  <p className="text-xs text-[var(--gc-ink-muted)]">{m.note}</p>
                </div>
              ))}
            </div>
          </GcuiCard>

          {/* 3 Grouped Parameter Sub-Sections */}
          <GcuiCard
            title="Parameter Mesin Real-Time (OBD-II Mode 01)"
            subtitle={`${selected.model} ${selected.trim} · VIN ${selected.vin}`}
            actions={
              <GcuiStatusPill
                label={
                  obd.mode === "LIVE"
                    ? "Live ECU · Real-Time"
                    : isLastKnown
                      ? `Data Terakhir · ${obd.recordedAtLabel}`
                      : "Mesin OFF · Belum Ada Riwayat"
                }
                tone={obd.mode === "LIVE" ? "success" : isLastKnown ? "info" : "neutral"}
                icon={obd.mode === "LIVE" ? "dot" : "none"}
              />
            }
          >
            <div className="space-y-5">
              {metricGroups.map((grp) => (
                <div key={grp.title} className="space-y-2.5">
                  <h3 className="text-xs font-medium text-[var(--gc-ink-secondary)]">
                    {grp.title}
                  </h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {grp.items.map((m) => (
                      <div
                        key={m.label}
                        className="rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] p-3 space-y-1.5"
                      >
                        <p className="text-xs font-medium text-[var(--gc-ink-muted)]">{m.label}</p>
                        <p className="flex items-baseline gap-1.5">
                          <span className="gcui-mono text-lg font-medium text-[var(--gc-ink)]">
                            {typeof m.numericValue === "number" ? (
                              <LiveNumber value={m.numericValue} decimals={m.decimals ?? 0} />
                            ) : (
                              m.staticValue
                            )}
                          </span>
                          {m.unit && (
                            <span className="text-xs text-[var(--gc-ink-muted)]">{m.unit}</span>
                          )}
                        </p>
                        {typeof m.pct === "number" && (
                          <GcuiProgressBar value={m.pct} tone={m.tone ?? "info"} label={m.label} />
                        )}
                        {isLastKnown && (
                          <p className="text-xs text-[var(--gc-ink-muted)]">
                            Terakhir · {obd.recordedTimeShort}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </GcuiCard>

          {/* DTC Table with Localized Descriptor */}
          <GcuiCard
            title="Kode Gangguan Diagnostik (DTC Mode 03)"
            subtitle={
              isLastKnown
                ? `Pembacaan read-only terakhir pada ${obd.recordedAtLabel} tanpa menghapus riwayat ECU secara paksa`
                : "Pemeriksaan read-only tanpa menghapus riwayat ECU secara paksa"
            }
            noPadding
            actions={
              dtcCodes.length > 0 ? (
                <button
                  type="button"
                  onClick={async () => {
                    const text = dtcCodes
                      .map((code) => {
                        const d = describeDtcCode(code);
                        return `${d.code} - ${d.title} (${d.subsystem})`;
                      })
                      .join("\n");
                    const ok = await copyTextToClipboard(text);
                    if (ok) toast.success(`Kode DTC ${selected.unit_id} disalin`);
                    else toast.error("Gagal menyalin kode DTC");
                  }}
                  className="gcui-focus gcui-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-3 text-xs font-medium lg:min-h-[36px]"
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Salin Kode DTC</span>
                </button>
              ) : undefined
            }
          >
            {dtcCodes.length === 0 ? (
              <div className="p-6">
                <GcuiEmptyState
                  icon={<ShieldCheck className="h-7 w-7 text-[var(--gc-ink-muted)]" />}
                  title="Tidak ada kode gangguan DTC aktif"
                  description="ECU melaporkan nol kesalahan mesin pada pembacaan OBD-II terakhir"
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[var(--gc-border)] bg-[var(--gc-surface-alt)] text-xs font-medium text-[var(--gc-ink-muted)]">
                    <tr>
                      <th className="px-4 py-2.5">Kode DTC</th>
                      <th className="px-4 py-2.5">Subsistem & Keterangan</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5">Tindakan Disarankan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--gc-border)]">
                    {dtcCodes.map((code) => {
                      const desc = describeDtcCode(code);
                      return (
                        <tr key={code}>
                          <td className="px-4 py-3 gcui-mono font-medium text-[var(--gc-danger)] whitespace-nowrap">
                            {desc.code}
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-medium text-[var(--gc-ink)]">{desc.title}</p>
                            <p className="text-xs text-[var(--gc-ink-muted)]">{desc.subsystem}</p>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <GcuiStatusPill
                              label="Gangguan Terkonfirmasi"
                              tone="danger"
                              icon="danger"
                            />
                          </td>
                          <td className="px-4 py-3 text-[var(--gc-ink-secondary)]">
                            {desc.action}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </GcuiCard>

          {/* Dual-Axis RPM & Coolant Chart + CAN Bus Pinout Check */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <GcuiCard
              title="Kurva Putaran Mesin (RPM) & Suhu Coolant"
              subtitle={trendSeries.sourceLabel}
              className="xl:col-span-6"
            >
              {!trendSeries.hasEngineActivity ? (
                <GcuiEmptyState
                  icon={<Info className="h-7 w-7 text-[var(--gc-ink-muted)]" />}
                  title={`Mesin Standby (0 RPM) pada ${trendSeries.points.length} rekaman terakhir`}
                  description={
                    isLiveApi
                      ? "Kurva hanya digambar dari aktivitas RPM dan suhu coolant nyata dari MySQL saat kunci kontak ON."
                      : "Pada mode Simulator, klik WARMUP di bawah untuk meninjau kurva beban idle dan suhu kerja."
                  }
                />
              ) : (
                <div className="h-[240px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={trendSeries.points}
                      margin={{ top: 10, right: 16, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid
                        stroke="var(--chart-grid)"
                        strokeDasharray="3 3"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="t"
                        interval="preserveStartEnd"
                        minTickGap={40}
                        padding={{ left: 6, right: 10 }}
                        tickFormatter={(val: string) =>
                          formatCompactCategoryTick(String(val), trendSeries.points.length)
                        }
                        tick={{ fontSize: 12, fill: "var(--gc-ink-muted)" }}
                        axisLine={{ stroke: "var(--gc-border)" }}
                        tickLine={false}
                      />
                      <YAxis
                        yAxisId="rpm"
                        width={44}
                        domain={[0, trendSeries.maxRpmDomain]}
                        tick={{ fontSize: 12, fill: "var(--gc-success)" }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        yAxisId="temp"
                        orientation="right"
                        width={38}
                        domain={[0, 120]}
                        tickFormatter={(val: number) => `${val}°C`}
                        tick={{ fontSize: 12, fill: "var(--gc-warning)" }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip content={<TelemetryChartTooltip variant="gcui" />} />
                      <Line
                        yAxisId="rpm"
                        type="monotone"
                        dataKey="rpm"
                        name="Putaran (RPM)"
                        stroke="var(--gc-success)"
                        strokeWidth={2}
                        dot={false}
                        isAnimationActive={false}
                      />
                      <Line
                        yAxisId="temp"
                        type="monotone"
                        dataKey="temp"
                        name="Coolant (°C)"
                        stroke="var(--gc-warning)"
                        strokeWidth={2}
                        dot={false}
                        isAnimationActive={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </GcuiCard>

            <GcuiCard
              title="Verifikasi Jalur Kelistrikan & Pinout CAN Bus"
              subtitle="Status sensor 24/7 GPIO27/GPIO34 vs referensi jalur OBD-II J1962"
              noPadding
              className="xl:col-span-6"
            >
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[var(--gc-border)] bg-[var(--gc-surface-alt)] text-[var(--gc-ink-muted)]">
                    <tr>
                      <th className="px-3.5 py-2.5 font-medium">Jalur / Sinyal</th>
                      <th className="px-3.5 py-2.5 font-medium">Rute PCB</th>
                      <th className="px-3.5 py-2.5 font-medium">Pembacaan</th>
                      <th className="px-3.5 py-2.5 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--gc-border)]">
                    {wiringRows.map((w) => (
                      <tr key={w.id}>
                        <td className="px-3.5 py-2.5 font-medium text-[var(--gc-ink)]">
                          {w.wire}
                          <span className="block text-[var(--gc-ink-muted)] font-normal">
                            {w.signal}
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 gcui-mono text-[var(--gc-ink-secondary)]">
                          {w.path}
                        </td>
                        <td className="px-3.5 py-2.5 gcui-mono text-[var(--gc-ink-secondary)]">
                          {w.liveReading}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <GcuiStatusPill
                            label={w.statusLabel}
                            tone={
                              w.liveStatus === "FAULT"
                                ? "danger"
                                : w.liveStatus === "WARN"
                                  ? "warning"
                                  : "success"
                            }
                            icon={
                              w.liveStatus === "FAULT"
                                ? "danger"
                                : w.liveStatus === "WARN"
                                  ? "warn"
                                  : "none"
                            }
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </GcuiCard>
          </div>

          {/* Simulator Sandbox Controls (hidden automatically in LIVE_API) */}
          {dataSource === "SIMULATOR" && (
            <GcuiCard
              title="Kontrol Uji Simulator (Khusus Mode Demo)"
              subtitle="Uji perubahan skenario mesin dan injeksi kode DTC tanpa hardware terhubung"
            >
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-[var(--gc-ink-secondary)]">
                    Simulasikan Kondisi Unit ({selected.unit_id})
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {(["STANDBY", "WARMUP", "CRITICAL", "DEPARTED"] as SimState[]).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => simulate(st)}
                        className={`gcui-focus min-h-[44px] rounded-[6px] border px-3 text-xs font-medium lg:min-h-[36px] ${
                          selected.state === st
                            ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
                            : "border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]"
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-[var(--gc-ink-secondary)]">
                    Uji Kode Gangguan (DTC)
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {SIM_DTC_SAMPLES.map((code) => (
                      <button
                        key={code}
                        type="button"
                        onClick={() => injectDtc(selected.unit_id, code)}
                        className="gcui-focus gcui-btn-secondary min-h-[44px] rounded-[6px] px-2.5 gcui-mono text-xs lg:min-h-[36px]"
                      >
                        +{code}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => injectDtc(selected.unit_id, null)}
                      className="gcui-focus gcui-btn-secondary inline-flex min-h-[44px] items-center gap-1 rounded-[6px] px-2.5 text-xs lg:min-h-[36px]"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 text-[var(--gc-ink-muted)]" />
                      <span>Bersihkan</span>
                    </button>
                  </div>
                </div>
              </div>
              <p className="mt-3 flex items-center gap-1.5 text-xs text-[var(--gc-ink-muted)]">
                <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Panel simulator ini otomatis tersembunyi saat terhubung ke Live API MySQL
                </span>
              </p>
            </GcuiCard>
          )}

          {dataSource === "LIVE_API" && t.dtc_cnt > 0 && (
            <p className="flex items-center gap-1.5 text-xs text-[var(--gc-danger)]">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Terdapat kode gangguan aktif pada data langsung server</span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
