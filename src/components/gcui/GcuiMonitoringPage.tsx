import { useMemo, useState } from "react";
import { Activity, Cpu, Flame, SlidersHorizontal } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { useTelemetry } from "@/context/TelemetryContext";
import { ALT_VERIFY_V, getUnitConnectionState, voltageHistory } from "@/data/mockTelemetry";
import { VehicleTopologyMap } from "@/components/hmi/VehicleTopologyMap";
import { computeBatteryPrediction } from "@/lib/battery-analytics";
import {
  formatSleepInterval,
  getVehicleElectricalProfile,
  type TopologyNodeId,
} from "@/lib/vehicle-topology";
import type { GcuiViewId } from "./gcui-types";
import { GcuiCard, GcuiPageHeader, GcuiStatusPill } from "./GcuiPrimitives";
import { cn } from "@/lib/utils";

interface GcuiMonitoringPageProps {
  onNavigateView: (view: GcuiViewId, unitId?: string) => void;
}

type MonitoringTab = "metrics" | "topology" | "specs";

const NODE_LABELS: Record<TopologyNodeId, string> = {
  all: "Seluruh Jalur Kelistrikan",
  battery: "Aki 12V & Shunt / MOSFET Q2",
  alternator: "Alternator & Pengisian",
  powertrain: "ECU Mesin & Starter",
  can_obd: "Transceiver CAN SN65HVD230",
  esp32_core: "Mikrokontroler ESP32 + RTC DS3231",
  rf_network: "Wi-Fi Dual-SSID & Cloud Sync",
};

export function GcuiMonitoringPage({ onNavigateView }: GcuiMonitoringPageProps) {
  const { units, selected, selectUnit, configs, history, dataSource, dispatchWarmup } =
    useTelemetry();

  const [activeTab, setActiveTab] = useState<MonitoringTab>("metrics");
  const [activeNode, setActiveNode] = useState<TopologyNodeId>("all");

  const cfg = configs[selected.unit_id];
  const critV = cfg?.crit_v ?? 11.8;
  const t = selected.telemetry;
  const conn = getUnitConnectionState(selected, dataSource === "LIVE_API");
  const profile = getVehicleElectricalProfile(selected.model);

  const series = useMemo(() => {
    const h = history[selected.unit_id];
    if (h && h.length >= 2) return h;
    return voltageHistory(t.v_bat, t.engine_on);
  }, [history, selected.unit_id, t.v_bat, t.engine_on]);

  const pred = useMemo(
    () => computeBatteryPrediction(series, t.v_bat, critV, t.engine_on, t.rtc_temp_c),
    [series, t.v_bat, critV, t.engine_on, t.rtc_temp_c],
  );

  return (
    <div className="flex flex-col">
      <GcuiPageHeader
        groupLabel="Pemantauan"
        title="Monitoring & Topologi Unit"
        subtitle={`${selected.model} ${selected.trim} · Bay ${selected.bay} · ${selected.unit_id}`}
        actions={
          <>
            <select
              aria-label="Pilih unit untuk monitoring detail"
              value={selected.unit_id}
              onChange={(e) => selectUnit(e.target.value)}
              className="gcui-focus h-9 rounded-[4px] border border-[var(--gc-border)] bg-[var(--gc-surface)] px-3 text-xs font-medium text-[var(--gc-ink)]"
            >
              {units.map((u) => (
                <option key={u.unit_id} value={u.unit_id}>
                  {u.bay} · {u.model} ({u.telemetry.v_bat.toFixed(2)} V)
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                dispatchWarmup(selected.unit_id);
                toast.success(`Instruksi pemanasan dikirim ke ${selected.unit_id}`);
              }}
              className="gcui-focus gcui-btn-secondary inline-flex min-h-[36px] items-center gap-1.5 rounded-[4px] px-3 text-xs font-medium"
            >
              <Flame className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Pemanasan</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateView("config", selected.unit_id)}
              className="gcui-focus gcui-btn-primary inline-flex min-h-[36px] items-center gap-1.5 rounded-[4px] px-3 text-xs font-medium"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Kalibrasi Node</span>
            </button>
          </>
        }
      />

      {/* GCP Sub-Tabs Bar */}
      <div
        role="tablist"
        aria-label="Tampilan detail monitoring"
        className="flex border-b border-[var(--gc-border)] bg-[var(--gc-surface)] px-4 sm:px-6 overflow-x-auto"
      >
        {(
          [
            { id: "metrics", label: "Metrik & Grafik" },
            { id: "topology", label: "Topologi Kelistrikan" },
            { id: "specs", label: "Spesifikasi Node & Kendaraan" },
          ] as const
        ).map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              role="tab"
              type="button"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "gcui-focus relative shrink-0 border-b-2 px-4 py-3 text-xs font-medium transition-colors whitespace-nowrap",
                isActive
                  ? "border-[var(--gc-primary)] text-[var(--gc-primary)]"
                  : "border-transparent text-[var(--gc-ink-muted)] hover:text-[var(--gc-ink)]",
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div className="space-y-5 p-4 sm:p-6">
        {activeTab === "metrics" && (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <div className="gcui-card p-3.5">
                <p className="text-[11px] font-medium text-[var(--gc-ink-muted)]">
                  Tegangan Terminal
                </p>
                <p className="mt-1 gcui-mono text-xl font-medium text-[var(--gc-ink)]">
                  {t.v_bat.toFixed(2)} V
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--gc-ink-muted)]">
                  Komp. 25°C: {pred.compensatedV25.toFixed(2)} V
                </p>
              </div>
              <div className="gcui-card p-3.5">
                <p className="text-[11px] font-medium text-[var(--gc-ink-muted)]">ADC Raw GPIO34</p>
                <p className="mt-1 gcui-mono text-xl font-medium text-[var(--gc-ink)]">
                  {t.adc_raw_mv} mV
                </p>
                <p className="mt-0.5 gcui-mono text-[11px] text-[var(--gc-ink-muted)]">
                  m={cfg?.cal_slope?.toFixed(6) ?? "0.004704"}
                </p>
              </div>
              <div className="gcui-card p-3.5">
                <p className="text-[11px] font-medium text-[var(--gc-ink-muted)]">
                  Suhu RTC DS3231
                </p>
                <p className="mt-1 gcui-mono text-xl font-medium text-[var(--gc-ink)]">
                  {t.rtc_temp_c.toFixed(1)} °C
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--gc-ink-muted)]">
                  Termal {pred.thermalFactor.toFixed(2)}x
                </p>
              </div>
              <div className="gcui-card p-3.5">
                <p className="text-[11px] font-medium text-[var(--gc-ink-muted)]">Energi Harian</p>
                <p className="mt-1 gcui-mono text-xl font-medium text-[var(--gc-ink)]">
                  {t.daily_mah.toFixed(2)} mAh
                </p>
                <p className="mt-0.5 gcui-mono text-[11px] text-[var(--gc-ink-muted)]">
                  Sleep {t.shunt_sleep_ua} uA
                </p>
              </div>
              <div className="gcui-card p-3.5">
                <p className="text-[11px] font-medium text-[var(--gc-ink-muted)]">Siklus Aktif</p>
                <p className="mt-1 gcui-mono text-xl font-medium text-[var(--gc-ink)]">
                  {t.active_ms} ms
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--gc-ink-muted)]">
                  Sleep: {formatSleepInterval(t.sleep_cfg)}
                </p>
              </div>
              <div className="gcui-card p-3.5">
                <p className="text-[11px] font-medium text-[var(--gc-ink-muted)]">Koneksi Wi-Fi</p>
                <p className="mt-1 gcui-mono text-xl font-medium text-[var(--gc-ink)]">
                  {t.rssi} dBm
                </p>
                <p className="mt-0.5 truncate text-[11px] text-[var(--gc-ink-muted)]">
                  {t.sync_ssid || conn.badgeText}
                </p>
              </div>
            </div>

            <GcuiCard
              title="Deret Waktu Tegangan Aki (Cloud Monitoring)"
              subtitle={`Ambang kritis ${critV.toFixed(2)} V · Target pengisian alternator ${ALT_VERIFY_V.toFixed(1)} V`}
              actions={
                <GcuiStatusPill
                  label={pred.statusText}
                  tone={
                    pred.tone === "crimson"
                      ? "danger"
                      : pred.tone === "amber"
                        ? "warning"
                        : "success"
                  }
                />
              }
            >
              <div className="h-[300px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={series} margin={{ top: 12, right: 16, left: 0, bottom: 0 }}>
                    <CartesianGrid
                      stroke="var(--chart-grid)"
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="t"
                      tick={{ fontSize: 11, fill: "var(--gc-ink-muted)" }}
                      axisLine={{ stroke: "var(--gc-border)" }}
                      tickLine={false}
                    />
                    <YAxis
                      width={54}
                      domain={[
                        (dataMin: number) => Number((dataMin - 0.3).toFixed(1)),
                        (dataMax: number) => Number((dataMax + 0.3).toFixed(1)),
                      ]}
                      tickFormatter={(val: number) => `${Number(val).toFixed(1)} V`}
                      tick={{ fontSize: 11, fill: "var(--gc-ink-muted)" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "var(--gc-surface)",
                        borderColor: "var(--gc-border)",
                        borderRadius: "6px",
                        fontSize: "12px",
                        color: "var(--gc-ink)",
                      }}
                    />
                    <ReferenceLine
                      y={critV}
                      stroke="var(--gc-danger)"
                      strokeDasharray="4 4"
                      label={{
                        value: `Kritis ${critV.toFixed(2)} V`,
                        position: "insideBottomRight",
                        fill: "var(--gc-danger)",
                        fontSize: 11,
                      }}
                    />
                    <ReferenceLine
                      y={ALT_VERIFY_V}
                      stroke="var(--gc-success)"
                      strokeDasharray="4 4"
                      label={{
                        value: `Pengisian ${ALT_VERIFY_V.toFixed(1)} V`,
                        position: "insideTopRight",
                        fill: "var(--gc-success)",
                        fontSize: 11,
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="v"
                      name="Tegangan Aki (V)"
                      stroke="var(--gc-primary)"
                      strokeWidth={2}
                      fill="var(--gc-primary)"
                      fillOpacity={0.12}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </GcuiCard>
          </>
        )}

        {activeTab === "topology" && (
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <GcuiCard
              title="Skema Jalur Kelistrikan & Node ORION"
              subtitle="Klik subsistem pada diagram untuk menginspeksi tegangan dan status jalur"
              className="xl:col-span-8"
              actions={
                <span className="inline-flex items-center gap-1.5 text-xs text-[var(--gc-ink-muted)]">
                  <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{NODE_LABELS[activeNode]}</span>
                </span>
              }
            >
              <VehicleTopologyMap
                unit={selected}
                activeNode={activeNode}
                onSelectNode={setActiveNode}
                config={cfg}
                isLiveApi={dataSource === "LIVE_API"}
                className="min-h-[340px]"
              />
            </GcuiCard>

            <GcuiCard
              title="Profil Elektrikal OEM"
              subtitle={`${selected.model} ${selected.trim}`}
              className="xl:col-span-4"
            >
              <dl className="divide-y divide-[var(--gc-border)] text-xs">
                {[
                  { k: "Mesin", v: profile.engineCode },
                  { k: "Spesifikasi Aki", v: profile.batterySpec },
                  { k: "Alternator", v: profile.alternatorSpec },
                  { k: "Kisaran Idle RPM", v: profile.idleRpmRange },
                  { k: "Cut-In Pengisian", v: profile.cutInRpm },
                  { k: "Kapasitas Tangki", v: `${profile.fuelTankLiters} L (${profile.fuelType})` },
                  { k: "Fokus Node Aktif", v: NODE_LABELS[activeNode] },
                ].map((row) => (
                  <div key={row.k} className="flex items-start justify-between gap-3 py-2.5">
                    <dt className="text-[var(--gc-ink-muted)]">{row.k}</dt>
                    <dd className="text-right font-medium text-[var(--gc-ink)]">{row.v}</dd>
                  </div>
                ))}
              </dl>
            </GcuiCard>
          </div>
        )}

        {activeTab === "specs" && (
          <GcuiCard
            title="Metadata Identitas & Telemetri Terakhir"
            subtitle="Data identifikasi kendaraan dan paket terakhir yang tersimpan di server"
            actions={<Cpu className="h-4 w-4 text-[var(--gc-ink-muted)]" aria-hidden="true" />}
          >
            <dl className="grid grid-cols-1 gap-x-8 gap-y-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
              {[
                { k: "Unit ID Node", v: selected.unit_id, mono: true },
                { k: "Nomor Rangka (VIN)", v: selected.vin, mono: true },
                { k: "Model & Trim", v: `${selected.model} ${selected.trim}` },
                { k: "Warna", v: selected.color },
                { k: "Lokasi Bay", v: selected.bay, mono: true },
                { k: "Status Koneksi", v: conn.badgeText },
                { k: "Nomor Urut Paket (Seq)", v: String(t.seq ?? 0), mono: true },
                { k: "Jumlah Boot", v: String(t.boot), mono: true },
                { k: "Buffer Antrean Flash", v: `${selected.buffer_used} rekaman`, mono: true },
                {
                  k: "SSID Sinkronisasi",
                  v: t.sync_ssid || selected.sync_ssid || "--",
                  mono: true,
                },
                { k: "Slope Kalibrasi (m)", v: String(cfg?.cal_slope ?? 0.0047037), mono: true },
                { k: "Offset Kalibrasi (c)", v: String(cfg?.cal_offset ?? 0.16), mono: true },
              ].map((item) => (
                <div key={item.k} className="border-b border-[var(--gc-border)] pb-2">
                  <dt className="text-[11px] font-medium text-[var(--gc-ink-muted)]">{item.k}</dt>
                  <dd
                    className={cn(
                      "mt-0.5 text-[13px] font-medium text-[var(--gc-ink)]",
                      item.mono && "gcui-mono",
                    )}
                  >
                    {item.v}
                  </dd>
                </div>
              ))}
            </dl>
          </GcuiCard>
        )}
      </div>
    </div>
  );
}
