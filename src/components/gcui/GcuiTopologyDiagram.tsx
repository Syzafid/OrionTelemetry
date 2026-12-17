import { useRef, type KeyboardEvent } from "react";
import { useAnime } from "@/hooks/useAnime";
import {
  getUnitConnectionState,
  type PiggybackConfig,
  type VehicleUnit,
} from "@/data/mockTelemetry";
import {
  formatSleepInterval,
  getVehicleElectricalProfile,
  type TopologyNodeId,
} from "@/lib/vehicle-topology";
import { cn } from "@/lib/utils";
import { GcuiStatusPill, type GcuiTone } from "./GcuiPrimitives";

interface GcuiTopologyDiagramProps {
  unit: VehicleUnit;
  activeNode: TopologyNodeId;
  onSelectNode: (node: TopologyNodeId) => void;
  config?: PiggybackConfig | undefined;
  isLiveApi?: boolean | undefined;
}

const PROBE_BUTTONS: ReadonlyArray<{ id: TopologyNodeId; label: string }> = [
  { id: "all", label: "Semua" },
  { id: "battery", label: "Aki 12V" },
  { id: "alternator", label: "Alternator" },
  { id: "powertrain", label: "Mesin" },
  { id: "can_obd", label: "Bus CAN" },
  { id: "esp32_core", label: "ESP32" },
  { id: "rf_network", label: "Wi-Fi RF" },
];

const TONE_COLOR: Record<GcuiTone, string> = {
  neutral: "var(--gc-ink-muted)",
  info: "var(--gc-primary)",
  success: "var(--gc-success)",
  warning: "var(--gc-warning)",
  danger: "var(--gc-danger)",
};

const TONE_SURFACE: Record<GcuiTone, string> = {
  neutral: "var(--gc-surface-alt)",
  info: "var(--gc-info-bg)",
  success: "var(--gc-success-bg)",
  warning: "var(--gc-warning-bg)",
  danger: "var(--gc-danger-bg)",
};

/**
 * Clean Google Cloud Console vector vehicle electrical schematic synced with 6 ORION subsystems.
 */
export function GcuiTopologyDiagram({
  unit,
  activeNode,
  onSelectNode,
  config,
  isLiveApi,
}: GcuiTopologyDiagramProps) {
  const t = unit.telemetry;
  const profile = getVehicleElectricalProfile(unit.model);
  const critV = config?.crit_v ?? 11.8;
  const conn = getUnitConnectionState(unit, Boolean(isLiveApi));

  const isCharging = t.engine_on && t.v_bat >= 13.2;
  const isBatteryCrit = t.crit_alert || t.v_bat < critV;
  const isBatteryLow = !isBatteryCrit && t.v_bat < 12.3;
  const isCanFault = t.can_ok === false || t.dtc_cnt > 0;

  const batteryTone: GcuiTone = isBatteryCrit ? "danger" : isBatteryLow ? "warning" : "success";
  const altTone: GcuiTone = isCharging ? "success" : t.engine_on ? "warning" : "neutral";
  const engineTone: GcuiTone = t.engine_on ? (t.temp_c > 105 ? "danger" : "success") : "neutral";
  const canTone: GcuiTone = isCanFault ? "danger" : "success";
  const espTone: GcuiTone = conn.isOnline ? "success" : "info";
  const rfTone: GcuiTone = conn.isOnline
    ? unit.net_zone === "TECH_HOTSPOT"
      ? "warning"
      : "success"
    : "neutral";

  const resolvedSsid = (t.sync_ssid || unit.sync_ssid || "").trim();

  const probeSummaries: Record<
    TopologyNodeId,
    { title: string; location: string; reading: string; tone: GcuiTone }
  > = {
    all: {
      title: `Seluruh Jalur Kelistrikan · ${unit.model} (${profile.engineCode})`,
      location: profile.chassisLabel,
      reading: `${t.v_bat.toFixed(2)} V · ${t.engine_on ? `${t.rpm} RPM` : "Mesin mati"} · ${t.can_ok === false ? "CAN Gangguan" : "CAN OK"}`,
      tone: isBatteryCrit || isCanFault ? "danger" : isBatteryLow ? "warning" : "success",
    },
    battery: {
      title: `01 · Aki 12V ${profile.batteryAh} & Pembagi Tegangan Q2`,
      location: "Ruang Mesin Sisi Kiri (Dekat Box Filter Udara)",
      reading: `${t.v_bat.toFixed(2)} V (ADC ${t.adc_raw_mv} mV) · Sleep ${t.shunt_sleep_ua} µA`,
      tone: batteryTone,
    },
    alternator: {
      title: `02 · Alternator ${profile.alternatorAmps} & Regulator`,
      location: "Ruang Mesin Depan Tengah (Belt-Driven Pulley)",
      reading: isCharging
        ? `${(t.ecu_v && t.ecu_v > 0 ? t.ecu_v : t.v_bat).toFixed(2)} V · Pengisian aktif`
        : "Mesin mati / siaga kontak OFF",
      tone: altTone,
    },
    powertrain: {
      title: `03 · Transduser Mesin & Pendingin (${profile.engineCode})`,
      location: "Blok Mesin & Sensor Coolant",
      reading: t.engine_on
        ? `${t.rpm} RPM · Suhu coolant ${t.temp_c} °C`
        : "Mesin mati (0 RPM · data suhu siaga)",
      tone: engineTone,
    },
    can_obd: {
      title: "04 · Port OBD-II J1962 & Transceiver SN65HVD230",
      location: "Bawah Kolom Setir Pengemudi (RHD)",
      reading: `${t.can_ok === false ? "Gangguan Bus CAN" : "ISO 15765-4 500 kbps (Read-Only)"} · ${t.dtc_cnt} DTC`,
      tone: canTone,
    },
    esp32_core: {
      title: "05 · Modul Gateway ESP32 + RTC DS3231SN",
      location: "Konsol Tengah Dashboard / Glovebox Tersembunyi",
      reading: `Suhu RTC ${t.rtc_temp_c.toFixed(1)} °C · Boot #${t.boot} · Sleep ${formatSleepInterval(t.sleep_cfg)}`,
      tone: espTone,
    },
    rf_network: {
      title: "06 · Antena Wi-Fi & Zona Parkir Gudang",
      location: "Interior Pilar A Kanan",
      reading: `${unit.net_zone ?? "YARD"}${resolvedSsid ? ` (${resolvedSsid})` : ""} · ${conn.badgeText} · Buffer ${unit.buffer_used}`,
      tone: rfTone,
    },
  };

  const activeMeta = probeSummaries[activeNode];

  const handleSvgKeyDown = (e: KeyboardEvent<SVGGElement>, id: Exclude<TopologyNodeId, "all">) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onSelectNode(activeNode === id ? "all" : id);
    }
  };

  const isHighlighted = (id: Exclude<TopologyNodeId, "all">) =>
    activeNode === "all" || activeNode === id;

  const svgRef = useRef<SVGSVGElement>(null);

  useAnime(
    svgRef,
    (anime, el) => {
      const wires = el.querySelectorAll<SVGGeometryElement>('[data-topo-active-wire="true"]');
      if (wires.length === 0) return;
      return anime.animate(wires, {
        strokeWidth: [3.2, 2.2],
        opacity: [1, 0.72, 1],
        duration: 420,
        ease: "outCubic",
      });
    },
    [activeNode],
    { enabled: activeNode !== "all" },
  );

  const nodes: ReadonlyArray<{
    id: Exclude<TopologyNodeId, "all">;
    x: number;
    y: number;
    w: number;
    h: number;
    code: string;
    title: string;
    sub: string;
    tone: GcuiTone;
  }> = [
    {
      id: "alternator",
      x: 112,
      y: 122,
      w: 118,
      h: 54,
      code: "02 ALT",
      title: profile.alternatorAmps,
      sub: isCharging ? "Mengisi" : "Siaga",
      tone: altTone,
    },
    {
      id: "battery",
      x: 112,
      y: 196,
      w: 118,
      h: 54,
      code: "01 AKI 12V",
      title: `${t.v_bat.toFixed(2)} V`,
      sub: `ADC ${t.adc_raw_mv} mV`,
      tone: batteryTone,
    },
    {
      id: "powertrain",
      x: 266,
      y: 158,
      w: 132,
      h: 56,
      code: "03 MESIN",
      title: t.engine_on ? `${t.rpm} RPM` : "Mesin Mati",
      sub: t.engine_on ? `${t.temp_c} °C` : "Siaga 0 RPM",
      tone: engineTone,
    },
    {
      id: "can_obd",
      x: 438,
      y: 230,
      w: 132,
      h: 54,
      code: "04 CAN/OBD",
      title: t.can_ok === false ? "Gangguan" : "ISO 15765-4",
      sub: `${t.dtc_cnt} DTC`,
      tone: canTone,
    },
    {
      id: "esp32_core",
      x: 438,
      y: 124,
      w: 138,
      h: 56,
      code: "05 ESP32",
      title: `${t.rtc_temp_c.toFixed(1)} °C RTC`,
      sub: `Boot #${t.boot}`,
      tone: espTone,
    },
    {
      id: "rf_network",
      x: 616,
      y: 158,
      w: 126,
      h: 56,
      code: "06 WI-FI RF",
      title: unit.net_zone ?? "YARD",
      sub: conn.isOnline ? "Terhubung" : "Deep Sleep",
      tone: rfTone,
    },
  ];

  return (
    <div className="space-y-3">
      {/* Probe Filter Chips */}
      <div
        role="group"
        aria-label="Filter jalur subsistem kelistrikan"
        className="flex flex-wrap items-center gap-1.5"
      >
        {PROBE_BUTTONS.map((btn) => {
          const selected = activeNode === btn.id;
          return (
            <button
              key={btn.id}
              type="button"
              aria-pressed={selected}
              onClick={() => onSelectNode(btn.id)}
              className={cn(
                "gcui-focus min-h-[44px] rounded-[6px] border px-3 text-xs font-medium transition-colors lg:min-h-[32px]",
                selected
                  ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
                  : "border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]",
              )}
            >
              {btn.label}
            </button>
          );
        })}
      </div>

      {/* Crisp Vector Schematic Canvas */}
      <div className="overflow-hidden rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] p-2 sm:p-3">
        <svg
          ref={svgRef}
          viewBox="0 0 840 340"
          role="img"
          aria-label={`Skema kelistrikan ${unit.model} (${unit.unit_id})`}
          className="block h-auto w-full select-none"
        >
          {/* Vehicle Outer Silhouette with Generous Margins (zero clipped text) */}
          <path
            d="M 96 108 C 118 68, 174 52, 244 52 L 664 52 C 724 52, 764 78, 780 120 L 780 248 C 764 290, 724 316, 664 316 L 244 316 C 174 316, 118 300, 96 260 C 80 232, 80 136, 96 108 Z"
            fill="var(--gc-surface)"
            stroke="var(--gc-border-strong)"
            strokeWidth={1.75}
          />

          {/* Wheels */}
          <rect
            x={168}
            y={36}
            width={78}
            height={16}
            rx={4}
            fill="var(--gc-surface-alt)"
            stroke="var(--gc-border-strong)"
          />
          <rect
            x={168}
            y={316}
            width={78}
            height={16}
            rx={4}
            fill="var(--gc-surface-alt)"
            stroke="var(--gc-border-strong)"
          />
          <rect
            x={612}
            y={36}
            width={78}
            height={16}
            rx={4}
            fill="var(--gc-surface-alt)"
            stroke="var(--gc-border-strong)"
          />
          <rect
            x={612}
            y={316}
            width={78}
            height={16}
            rx={4}
            fill="var(--gc-surface-alt)"
            stroke="var(--gc-border-strong)"
          />

          {/* Firewall & Cabin Zones */}
          <line
            x1={250}
            y1={58}
            x2={250}
            y2={310}
            stroke="var(--gc-border)"
            strokeWidth={1.25}
            strokeDasharray="4 4"
          />
          <rect
            x={414}
            y={74}
            width={344}
            height={224}
            rx={10}
            fill="var(--gc-surface-alt)"
            fillOpacity={0.55}
            stroke="var(--gc-border)"
            strokeWidth={1}
          />

          <text
            x={124}
            y={74}
            fill="var(--gc-ink-muted)"
            fontSize={11}
            fontWeight={600}
            fontFamily="Inter, system-ui, sans-serif"
          >
            RUANG MESIN
          </text>
          <text
            x={428}
            y={94}
            fill="var(--gc-ink-muted)"
            fontSize={11}
            fontWeight={600}
            fontFamily="Inter, system-ui, sans-serif"
          >
            KABIN & NODE TELEMETRI ORION
          </text>

          {/* Harness Connections */}
          {/* Battery <-> Alternator */}
          <line
            data-topo-active-wire={
              activeNode === "battery" || activeNode === "alternator" ? "true" : undefined
            }
            x1={171}
            y1={176}
            x2={171}
            y2={196}
            stroke={isCharging ? "var(--gc-success)" : "var(--gc-border-strong)"}
            strokeWidth={2.25}
            className={isCharging ? "gcui-topo-flow" : undefined}
          />
          {/* Battery -> Engine */}
          <path
            data-topo-active-wire={
              activeNode === "battery" || activeNode === "powertrain" ? "true" : undefined
            }
            d="M 230 223 L 248 223 L 248 186 L 266 186"
            fill="none"
            stroke={TONE_COLOR[batteryTone]}
            strokeWidth={2}
            strokeOpacity={0.75}
          />
          {/* Battery Sense Line -> ESP32 (Divider Q2 + GPIO34) */}
          <path
            data-topo-active-wire={
              activeNode === "battery" || activeNode === "esp32_core" ? "true" : undefined
            }
            d="M 230 236 L 420 236 L 420 162 L 438 162"
            fill="none"
            stroke="var(--gc-primary)"
            strokeWidth={1.75}
            strokeDasharray="4 3"
          />
          {/* Engine <-> CAN OBD */}
          <path
            data-topo-active-wire={
              activeNode === "powertrain" || activeNode === "can_obd" ? "true" : undefined
            }
            d="M 398 186 L 414 186 L 414 257 L 438 257"
            fill="none"
            stroke={TONE_COLOR[canTone]}
            strokeWidth={2}
            className={!isCanFault ? "gcui-topo-flow" : undefined}
          />
          {/* CAN OBD <-> ESP32 */}
          <line
            data-topo-active-wire={
              activeNode === "can_obd" || activeNode === "esp32_core" ? "true" : undefined
            }
            x1={504}
            y1={180}
            x2={504}
            y2={230}
            stroke={TONE_COLOR[canTone]}
            strokeWidth={2.25}
            className={!isCanFault ? "gcui-topo-flow" : undefined}
          />
          {/* ESP32 -> Wi-Fi RF */}
          <path
            data-topo-active-wire={
              activeNode === "esp32_core" || activeNode === "rf_network" ? "true" : undefined
            }
            d="M 576 152 L 596 152 L 596 186 L 616 186"
            fill="none"
            stroke={TONE_COLOR[rfTone]}
            strokeWidth={2}
            className={conn.isOnline ? "gcui-topo-flow" : undefined}
          />

          {/* Interactive 6 Subsystem Nodes */}
          {nodes.map((node) => {
            const selected = activeNode === node.id;
            const visible = isHighlighted(node.id);
            const accent = TONE_COLOR[node.tone];
            const badgeBg = TONE_SURFACE[node.tone];

            return (
              <g
                key={node.id}
                role="button"
                tabIndex={0}
                aria-label={`${node.code}: ${node.title}`}
                aria-pressed={selected}
                onClick={() => onSelectNode(selected ? "all" : node.id)}
                onKeyDown={(e) => handleSvgKeyDown(e, node.id)}
                className="cursor-pointer outline-none transition-opacity duration-150"
                style={{ opacity: visible ? 1 : 0.42 }}
              >
                <rect
                  x={node.x}
                  y={node.y}
                  width={node.w}
                  height={node.h}
                  rx={6}
                  fill="var(--gc-surface)"
                  stroke={selected ? "var(--gc-primary)" : accent}
                  strokeWidth={selected ? 2.25 : 1.35}
                />
                <rect x={node.x} y={node.y} width={4} height={node.h} rx={2} fill={accent} />
                <text
                  x={node.x + 12}
                  y={node.y + 16}
                  fill={accent}
                  fontSize={10.5}
                  fontWeight={700}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {node.code}
                </text>
                <text
                  x={node.x + 12}
                  y={node.y + 32}
                  fill="var(--gc-ink)"
                  fontSize={12}
                  fontWeight={600}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {node.title}
                </text>
                <rect
                  x={node.x + 10}
                  y={node.y + 37}
                  width={node.w - 18}
                  height={13}
                  rx={3}
                  fill={badgeBg}
                />
                <text
                  x={node.x + 14}
                  y={node.y + 47}
                  fill="var(--gc-ink-secondary)"
                  fontSize={9.5}
                  fontWeight={500}
                  fontFamily="Inter, system-ui, sans-serif"
                >
                  {node.sub}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Selected Probe Detail Strip */}
      <div className="flex flex-col gap-1.5 rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface)] px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-medium text-[var(--gc-ink)]">{activeMeta.title}</p>
          <p className="text-xs text-[var(--gc-ink-muted)]">{activeMeta.location}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span className="gcui-mono text-xs font-medium text-[var(--gc-ink)]">
            {activeMeta.reading}
          </span>
          <GcuiStatusPill label={profile.fuelType} tone="neutral" icon="none" />
        </div>
      </div>
    </div>
  );
}
