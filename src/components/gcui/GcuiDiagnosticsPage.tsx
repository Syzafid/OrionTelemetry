import { AlertCircle, CheckCircle2, Info, ShieldCheck } from "lucide-react";
import { useTelemetry } from "@/context/TelemetryContext";
import type { SimState } from "@/data/mockTelemetry";
import { formatRunTimeCompact } from "@/lib/obd-diagnostics";
import { describeDtcCode } from "./gcui-formatters";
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
  const { units, selected, selectUnit, dataSource, simulate, injectDtc } = useTelemetry();

  const t = selected.telemetry;
  const isMirage = selected.model.toUpperCase().includes("MIRAGE");
  const engineOff = !t.engine_on;

  const metricGroups: ReadonlyArray<{
    title: string;
    items: ReadonlyArray<{
      label: string;
      value: string;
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
          value: engineOff ? "--" : `${t.rpm}`,
          unit: engineOff ? "Mesin mati" : "rpm",
        },
        {
          label: "Suhu Coolant",
          value: engineOff ? "--" : `${t.temp_c}`,
          unit: engineOff ? "Mesin mati" : "°C",
        },
        {
          label: "Tekanan Intake (MAP)",
          value: engineOff ? "--" : `${t.map_kpa ?? 0}`,
          unit: engineOff ? "Mesin mati" : "kPa",
        },
        {
          label: "Suhu Udara Masuk (IAT)",
          value: engineOff ? "--" : `${t.iat_c ?? 0}`,
          unit: engineOff ? "Mesin mati" : "°C",
        },
      ],
    },
    {
      title: "Beban, Throttle & Bahan Bakar",
      items: [
        {
          label: "Beban Mesin",
          value: engineOff ? "--" : `${(t.load_pct ?? 0).toFixed(1)}`,
          unit: engineOff ? "Mesin mati" : "%",
          pct: engineOff ? undefined : (t.load_pct ?? 0),
          tone: (t.load_pct ?? 0) > 80 ? "warning" : "info",
        },
        {
          label: "Posisi Throttle (TPS)",
          value: engineOff ? "--" : `${(t.tps_pct ?? 0).toFixed(1)}`,
          unit: engineOff ? "Mesin mati" : "%",
          pct: engineOff ? undefined : (t.tps_pct ?? 0),
          tone: "info",
        },
        {
          label: "Level Tangki BBM",
          value: engineOff && (t.fuel_pct ?? 0) === 0 ? "--" : `${(t.fuel_pct ?? 0).toFixed(1)}`,
          unit: engineOff && (t.fuel_pct ?? 0) === 0 ? "Mesin mati" : "%",
          pct:
            engineOff && (t.fuel_pct ?? 0) === 0
              ? undefined
              : Math.min(100, Math.max(0, t.fuel_pct ?? 0)),
          tone: (t.fuel_pct ?? 0) < 20 ? "warning" : "success",
        },
        {
          label: "Laju BBM (Estimasi)",
          value: engineOff ? "--" : `${(t.fuel_rate_lh ?? 0).toFixed(2)}`,
          unit: engineOff ? "Mesin mati" : "L/jam",
        },
      ],
    },
    {
      title: "Kelistrikan ECU & Pengapian",
      items: [
        {
          label: "Tegangan ECU (PID 42)",
          value: engineOff ? "--" : `${(t.ecu_v ?? 0).toFixed(2)}`,
          unit: engineOff ? "Mesin mati" : "V",
        },
        {
          label: "Sudut Pengapian",
          value: engineOff ? "--" : `${(t.ign_deg ?? 0).toFixed(1)}`,
          unit: engineOff ? "Mesin mati" : "°",
        },
        {
          label: "Kecepatan Kendaraan",
          value: engineOff ? "--" : `${t.speed_kmh ?? 0}`,
          unit: engineOff ? "Mesin mati" : "km/jam",
        },
        {
          label: "Durasi Mesin Hidup",
          value: engineOff ? "--" : formatRunTimeCompact(t.run_time_s ?? 0),
          unit: engineOff ? "Mesin mati" : "",
        },
      ],
    },
  ];

  const dtcCodes =
    t.dtc && t.dtc !== "NONE"
      ? t.dtc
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
          <select
            aria-label="Pilih unit diagnostik OBD-II"
            value={selected.unit_id}
            onChange={(e) => selectUnit(e.target.value)}
            className="gcui-focus gcui-control h-11 rounded-[4px] bg-[var(--gc-surface)] px-3 text-xs font-medium text-[var(--gc-ink)] lg:h-9"
          >
            {units.map((u) => (
              <option key={u.unit_id} value={u.unit_id}>
                {u.bay} · {u.model} {u.trim} ({u.unit_id})
              </option>
            ))}
          </select>
        }
      />

      <div className="space-y-5 p-4 sm:p-6">
        <GcuiNoticeBanner
          tone={t.can_ok === false ? "danger" : t.engine_on ? "success" : "info"}
          title={
            t.can_ok === false
              ? "Komunikasi CAN Transceiver Bermasalah"
              : t.engine_on
                ? "Bus CAN Aktif · Mesin Menyala"
                : "Bus CAN Siaga (Read-Only · Kunci Kontak OFF)"
          }
          message={
            isMirage
              ? "Profil Mesin 3A92 1.2L aktif: menggunakan estimasi Speed-Density (MAP + IAT) dan penguncian alamat fisik ECU 0x7E8 agar aman terhadap modul ETACS Mirage."
              : "Transceiver SN65HVD230 menggunakan filter perangkat keras ISO 15765-4 khusus respons ECU tanpa perintah tulis ke bus kendaraan."
          }
        />

        {/* Status Summary Badges */}
        <div className="flex flex-wrap items-center gap-2">
          <GcuiStatusPill
            label={t.can_ok ? "CAN Transceiver: OK" : "CAN Transceiver: Gangguan"}
            tone={t.can_ok ? "success" : "danger"}
            icon={t.can_ok ? "check" : "danger"}
          />
          <GcuiStatusPill
            label={t.mil_on ? "Check Engine MIL: MENYALA" : "Check Engine MIL: MATI"}
            tone={t.mil_on ? "danger" : "neutral"}
          />
          <GcuiStatusPill
            label={`Jumlah DTC: ${t.dtc_cnt}`}
            tone={t.dtc_cnt > 0 ? "danger" : "success"}
            mono
          />
          <GcuiStatusPill
            label={`Jarak Sejak Reset: ${t.dist_clr_km ?? 0} km`}
            tone="neutral"
            mono
          />
        </div>

        {/* 3 Grouped Parameter Sub-Sections */}
        <GcuiCard
          title="Parameter Mesin Real-Time (OBD-II Mode 01)"
          subtitle={`${selected.model} ${selected.trim} · VIN ${selected.vin}`}
        >
          <div className="space-y-5">
            {metricGroups.map((grp) => (
              <div key={grp.title} className="space-y-2.5">
                <h3 className="text-xs font-medium text-[var(--gc-ink-secondary)]">{grp.title}</h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {grp.items.map((m) => (
                    <div
                      key={m.label}
                      className="rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] p-3 space-y-1.5"
                    >
                      <p className="text-xs font-medium text-[var(--gc-ink-muted)]">{m.label}</p>
                      <p className="flex items-baseline gap-1.5">
                        <span className="gcui-mono text-lg font-medium text-[var(--gc-ink)]">
                          {m.value}
                        </span>
                        {m.unit && (
                          <span className="text-xs text-[var(--gc-ink-muted)]">{m.unit}</span>
                        )}
                      </p>
                      {typeof m.pct === "number" && (
                        <GcuiProgressBar value={m.pct} tone={m.tone ?? "info"} label={m.label} />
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
          subtitle="Pemeriksaan read-only tanpa menghapus riwayat ECU secara paksa"
          noPadding
        >
          {dtcCodes.length === 0 ? (
            <div className="p-6">
              <GcuiEmptyState
                icon={<ShieldCheck className="h-7 w-7 text-[var(--gc-success)]" />}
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
                        <td className="px-4 py-3 text-[var(--gc-ink-secondary)]">{desc.action}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </GcuiCard>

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
                      className={`gcui-focus min-h-[44px] rounded-[4px] border px-3 text-xs font-medium lg:min-h-[34px] ${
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
                      className="gcui-focus gcui-btn-secondary min-h-[44px] rounded-[4px] px-2.5 gcui-mono text-xs lg:min-h-[34px]"
                    >
                      +{code}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => injectDtc(selected.unit_id, null)}
                    className="gcui-focus gcui-btn-secondary inline-flex min-h-[44px] items-center gap-1 rounded-[4px] px-2.5 text-xs lg:min-h-[34px]"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-[var(--gc-success)]" />
                    <span>Bersihkan</span>
                  </button>
                </div>
              </div>
            </div>
            <p className="mt-3 flex items-center gap-1.5 text-xs text-[var(--gc-ink-muted)]">
              <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Panel simulator ini otomatis tersembunyi saat terhubung ke Live API MySQL</span>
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
    </div>
  );
}
