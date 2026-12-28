import { useState } from "react";
import {
  getUnitConnectionState,
  type VehicleUnit,
  type PiggybackConfig,
} from "@/data/mockTelemetry";
import { fmtV, Led, type Tone } from "./primitives";
import { cn } from "@/lib/utils";
import { formatRssiSafe } from "@/lib/telemetry-formatters";
import {
  formatDurationCompact,
  formatSleepInterval,
  getVehicleElectricalProfile,
  type TopologyNodeId,
  type VehicleElectricalProfile,
} from "@/lib/vehicle-topology";

export type { TopologyNodeId, VehicleElectricalProfile };

const NODE_SEQUENCE: TopologyNodeId[] = [
  "all",
  "battery",
  "alternator",
  "powertrain",
  "can_obd",
  "esp32_core",
  "rf_network",
];

interface VehicleTopologyMapProps {
  unit: VehicleUnit;
  activeNode: TopologyNodeId;
  onSelectNode: (node: TopologyNodeId) => void;
  config?: PiggybackConfig | undefined;
  isLiveApi?: boolean | undefined;
  className?: string;
}

export function VehicleTopologyMap({
  unit,
  activeNode,
  onSelectNode,
  config,
  isLiveApi,
  className,
}: VehicleTopologyMapProps) {
  const [focusedNode, setFocusedNode] = useState<TopologyNodeId | null>(null);

  const t = unit.telemetry;
  const profile = getVehicleElectricalProfile(unit.model);
  const critV = config?.crit_v ?? 11.8;
  const isCharging = t.engine_on && t.v_bat >= 13.2;
  const isBatteryCrit = t.crit_alert || t.v_bat < critV;
  const isBatteryLow = !isBatteryCrit && t.v_bat < 12.3;
  const isCanFault = t.can_ok === false || t.dtc_cnt > 0;
  const conn = getUnitConnectionState(unit, Boolean(isLiveApi));
  const isOutOfYard =
    unit.net_zone === "OFFLINE" || (!unit.in_yard && unit.net_zone !== "TECH_HOTSPOT");
  const isLinkOffline = !conn.isOnline;
  const resolvedSsid = (t.sync_ssid || unit.sync_ssid || "").trim();

  // OLS Calibration status check (Finding #3)
  const calSlope = config?.cal_slope ?? 0.005412;
  const calOffset = config?.cal_offset ?? 0.069;
  const vCalculated = t.adc_raw_mv * calSlope + calOffset;
  const vDelta = Math.abs(t.v_bat - vCalculated);
  const isCalibrated = vDelta < 0.08;

  const altVoltage = t.ecu_v && t.ecu_v > 0 ? t.ecu_v : t.v_bat;

  const batteryTone: Tone = isBatteryCrit
    ? "crimson"
    : isBatteryLow || !isCalibrated
      ? "amber"
      : "emerald";
  const alternatorTone: Tone = isCharging ? "emerald" : t.engine_on ? "amber" : "dim";
  const powertrainTone: Tone = t.engine_on ? (t.temp_c > 105 ? "crimson" : "emerald") : "dim";
  const canTone: Tone = isCanFault ? "crimson" : "emerald";
  const espTone: Tone = isLinkOffline ? "dim" : "emerald";
  const rfTone: Tone =
    isOutOfYard || isLinkOffline ? "dim" : unit.net_zone === "TECH_HOTSPOT" ? "amber" : "emerald";
  const overallTone: Tone =
    isBatteryCrit || isCanFault
      ? "crimson"
      : isBatteryLow || !isCalibrated || (t.engine_on && !isCharging)
        ? "amber"
        : isLinkOffline
          ? "dim"
          : "emerald";

  const cycleNextNode = () => {
    const idx = NODE_SEQUENCE.indexOf(activeNode);
    const nextNode = NODE_SEQUENCE[(idx + 1) % NODE_SEQUENCE.length] ?? "battery";
    onSelectNode(nextNode);
  };

  // Helper to determine node opacity based on active selection (C-1 Visual Hierarchy)
  const getNodeOpacityClass = (nodeId: TopologyNodeId) => {
    if (activeNode === "all" || activeNode === nodeId) {
      return "opacity-100 transition-opacity duration-200";
    }
    return "opacity-60 hover:opacity-95 transition-opacity duration-200";
  };

  // Active node metadata for high-legibility mobile summary card (R-03 / R-25)
  const probeSummaries: Record<
    TopologyNodeId,
    { title: string; location: string; reading: string; tone: Tone }
  > = {
    all: {
      title: "SELURUH HARNESS KELISTRIKAN",
      location: `Chassis Mitsubishi ${unit.model} (${profile.chassisLabel})`,
      reading: `${fmtV(t.v_bat)}V · ${t.engine_on ? `${t.rpm} RPM` : "Mesin Mati"} · ${t.can_ok === false ? "CAN ERR" : "CAN OK"}`,
      tone: overallTone,
    },
    battery: {
      title: `PROBE 01: AKI 12V ${profile.batteryAh} & SHUNT RESISTOR`,
      location: "Ruang Mesin Sisi Kiri (Dekat Box Filter Udara)",
      reading: !isCalibrated
        ? `${fmtV(t.v_bat)} V (${t.adc_raw_mv} mV) | KALIBRASI DRIFT (Δ=${vDelta.toFixed(3)}V)`
        : t.engine_on
          ? `${fmtV(t.v_bat)} V (${t.adc_raw_mv} mV) | Shunt: BYPASSED (RUN)`
          : `${fmtV(t.v_bat)} V (${t.adc_raw_mv} mV) | Arus Tidur: ${t.shunt_sleep_ua} µA`,
      tone: batteryTone,
    },
    alternator: {
      title: `PROBE 02: ALTERNATOR ${profile.alternatorAmps} & REGULATOR`,
      location: "Ruang Mesin Depan Tengah (Belt-Driven Pulley)",
      reading: isCharging
        ? `${fmtV(altVoltage)} V (Pengisian Aktif ${profile.alternatorSpec})`
        : `${fmtV(t.v_bat)} V B+ (Standby / Kontak Mati)`,
      tone: alternatorTone,
    },
    powertrain: {
      title: "PROBE 03: TRANSDUSER MESIN (RPM & COOLANT)",
      location: `Blok Mesin ${profile.engineCode}`,
      reading: `${!t.engine_on || t.rpm <= 0 ? "0 RPM" : `${t.rpm} RPM`} | Suhu: ${!t.engine_on || t.temp_c <= 0 ? "--" : `${t.temp_c}°C`}`,
      tone: powertrainTone,
    },
    can_obd: {
      title: "PROBE 04: PORT OBD-II J1962 & CAN BUS",
      location: "Bawah Kolom Setir Pengemudi (Kanan / RHD)",
      reading: `${t.can_ok === false ? "CAN FAULT" : "TWAI 500 kbps (OK)"} | DTC: ${t.dtc} (${t.dtc_cnt} Kode)`,
      tone: canTone,
    },
    esp32_core: {
      title: "PROBE 05: ORION IOT GATEWAY v1.0 & RTC",
      location: "Konsol Tengah Dashboard / Glovebox",
      reading: `RTC DS3231: ${t.rtc_temp_c.toFixed(1)}°C | Boot #${t.boot} · Seq #${t.seq ?? t.boot} | Sleep: ${formatSleepInterval(t.sleep_cfg)}`,
      tone: espTone,
    },
    rf_network: {
      title: "PROBE 06: ANTENA RF DUAL-BAND & GEOFENCE",
      location: "Pilar A Atap Kabin Interior",
      reading: `Zona: ${unit.net_zone ?? "YARD"}${resolvedSsid ? ` (${resolvedSsid})` : ""} · ${formatRssiSafe(t.rssi, conn.isOnline).value} | ${conn.badgeText} | Buffer: ${unit.buffer_used} rec`,
      tone: rfTone,
    },
  };

  const activeProbeMeta = probeSummaries[activeNode] ?? probeSummaries.all;

  return (
    <div
      className={cn(
        "relative flex w-full flex-col rounded-[6px] border border-hairline bg-card/70 p-3",
        className,
      )}
    >
      <div className="mb-3 flex flex-col gap-2 border-b border-hairline pb-2 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="flex items-center gap-2 rounded-[4px] border border-hairline bg-background px-3 py-1 num text-xs font-medium text-foreground">
            {overallTone !== "emerald" && <Led tone={overallTone} />}
            <span>Topologi Kelistrikan Mitsubishi {unit.model}</span>
          </div>
          <span className="num hidden text-xs text-muted-foreground sm:inline truncate">
            {profile.chassisLabel} ({profile.engineCode})
          </span>
        </div>

        <div className="card-scroll flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible sm:pb-0 num text-xs">
          <span className="mr-0.5 shrink-0 text-muted-foreground text-xs hidden sm:inline">
            Probe:
          </span>
          {[
            { id: "all", label: "Semua" },
            { id: "battery", label: "Aki 12V", tone: batteryTone },
            { id: "alternator", label: "Alternator", tone: alternatorTone },
            { id: "powertrain", label: "Mesin / RPM", tone: powertrainTone },
            { id: "can_obd", label: "CAN Bus", tone: canTone },
            { id: "esp32_core", label: "ESP32", tone: espTone },
            { id: "rf_network", label: "Gateway RF", tone: rfTone },
          ].map((item) => {
            const on = activeNode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectNode(item.id as TopologyNodeId)}
                className={cn(
                  "flex min-h-[44px] sm:min-h-[34px] shrink-0 items-center gap-1.5 rounded-[4px] border px-2.5 py-1 font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
                  on
                    ? "border-foreground/70 bg-secondary text-foreground"
                    : "border-input text-muted-foreground hover:bg-card hover:text-foreground",
                )}
              >
                {item.tone && item.tone !== "dim" && item.tone !== "emerald" && (
                  <Led tone={item.tone} />
                )}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="relative rounded-[4px] border border-hairline bg-background/95 p-2 flex items-center justify-center">
        <svg
          viewBox="0 0 960 400"
          className="w-full h-auto aspect-[2.4/1] max-h-[240px] xl:max-h-[280px] select-none"
          role="group"
          aria-label={`Topologi potongan chassis kendaraan Mitsubishi ${unit.model} dengan letak fisik komponen sensor`}
        >
          {/* High-Contrast Technical Dimension Axis / Centerline */}
          <line
            x1="40"
            y1="200"
            x2="920"
            y2="200"
            stroke="var(--topo-centerline)"
            strokeDasharray="8 4 2 4"
            strokeWidth="0.85"
          />
          <text
            x="42"
            y="194"
            fill="var(--topo-label)"
            fontSize="10"
            fontFamily="monospace"
            fontWeight="600"
          >
            CL
          </text>
          <text
            x="904"
            y="194"
            fill="var(--topo-label)"
            fontSize="10"
            fontFamily="monospace"
            fontWeight="600"
          >
            CL
          </text>

          {/* Chassis silhouette */}
          <g className="chassis-geometry" stroke="var(--topo-stroke)" fill="none" strokeWidth="1.5">
            {/* Outer Vehicle Body Shell */}
            <path
              d="
                M 120 130
                C 140 100, 180 80, 240 80
                L 700 80
                C 760 80, 800 100, 830 130
                C 850 150, 855 180, 855 200
                C 855 220, 850 250, 830 270
                C 800 300, 760 320, 700 320
                L 240 320
                C 180 320, 140 300, 120 270
                C 105 250, 100 220, 100 200
                C 100 180, 105 150, 120 130
                Z
              "
              fill="var(--topo-chassis)"
              stroke="var(--topo-stroke)"
              strokeWidth="2"
            />

            {/* Front Bumper / Skid Plate Contour */}
            <path
              d="M 98 175 C 95 185, 95 215, 98 225 L 115 235 L 115 165 Z"
              fill="var(--topo-surface-elevated)"
              stroke="var(--topo-wire-idle)"
            />

            {/* Hood / Engine Bay Divider (Bulkhead Firewall) */}
            <line
              x1="280"
              y1="82"
              x2="280"
              y2="318"
              stroke="var(--topo-stroke-mid)"
              strokeWidth="1.5"
            />
            <text
              x="200"
              y="98"
              fill="var(--topo-label)"
              fontSize="10"
              fontFamily="monospace"
              fontWeight="500"
            >
              FRONT ENGINE BAY (RUANG MESIN)
            </text>

            {/* Windshield Contour & A-Pillars */}
            <path
              d="M 285 105 L 340 115 L 340 285 L 285 295 Z"
              fill="var(--topo-surface-mid)"
              stroke="var(--topo-stroke-muted)"
            />

            {/* Cabin Green-House / Roof Rails */}
            <rect
              x="350"
              y="110"
              width="340"
              height="180"
              rx="4"
              fill="var(--topo-cabin)"
              stroke="var(--topo-stroke-subtle)"
              strokeWidth="1"
            />
            <text
              x="440"
              y="125"
              fill="var(--topo-label)"
              fontSize="10"
              fontFamily="monospace"
              fontWeight="500"
            >
              PASSENGER CABIN & CARGO (KABIN)
            </text>

            {/* Tailgate / Rear Bumper Contour */}
            <line
              x1="720"
              y1="85"
              x2="720"
              y2="315"
              stroke="var(--topo-stroke-muted)"
              strokeWidth="1.2"
            />

            {/* 4 Wheels (Orthographic Tires & Rims) */}
            <rect
              x="200"
              y="48"
              width="80"
              height="28"
              rx="2"
              fill="var(--topo-wheel)"
              stroke="var(--topo-stroke)"
            />
            <rect
              x="200"
              y="324"
              width="80"
              height="28"
              rx="2"
              fill="var(--topo-wheel)"
              stroke="var(--topo-stroke)"
            />
            <rect
              x="640"
              y="48"
              width="80"
              height="28"
              rx="2"
              fill="var(--topo-wheel)"
              stroke="var(--topo-stroke)"
            />
            <rect
              x="640"
              y="324"
              width="80"
              height="28"
              rx="2"
              fill="var(--topo-wheel)"
              stroke="var(--topo-stroke)"
            />

            {/* Axle Lines */}
            <line
              x1="240"
              y1="76"
              x2="240"
              y2="324"
              stroke="var(--topo-stroke-subtle)"
              strokeDasharray="3 3"
            />
            <line
              x1="680"
              y1="76"
              x2="680"
              y2="324"
              stroke="var(--topo-stroke-subtle)"
              strokeDasharray="3 3"
            />
          </g>

          {/* Electrical harness wiring */}
          <g className="wiring-harness">
            {/* Alternator to Battery B+ Wire */}
            <path
              d="M 160 185 L 160 140 L 210 140"
              fill="none"
              stroke={isCharging ? "var(--emerald)" : "var(--topo-wire-idle)"}
              strokeWidth={isCharging ? "2.5" : "1.5"}
            />

            {/* Battery B+ Wire to Cabin ORION Node (Firewall pass-through) */}
            <path
              d="M 240 140 L 290 140 L 290 180 L 490 180 L 490 190"
              fill="none"
              stroke={isBatteryCrit ? "var(--crimson)" : "var(--amber)"}
              strokeWidth="2"
            />

            {/* Engine Sensors to OBD-II Harness */}
            <path
              d="M 230 230 L 320 230 L 320 250 L 370 250"
              fill="none"
              stroke={t.engine_on ? "var(--emerald)" : "var(--topo-wire-idle)"}
              strokeWidth="1.5"
            />

            {/* OBD-II to ORION TWAI CAN Differential Pair */}
            <path
              d="M 390 240 L 450 240 L 450 215 L 490 215"
              fill="none"
              stroke={isCanFault ? "var(--crimson)" : "var(--emerald)"}
              strokeWidth="2"
              strokeDasharray={isCanFault ? "4 2" : "none"}
            />
          </g>

          {/* Component probe hotspots */}

          {/* PROBE 1: 12V BATTERY & SHUNT SENSOR (Ruang Mesin Kiri) */}
          <g
            className={cn(
              "orion-topo-probe cursor-pointer focus-visible:outline-none",
              getNodeOpacityClass("battery"),
            )}
            onClick={() => onSelectNode("battery")}
            onFocus={() => setFocusedNode("battery")}
            onBlur={() => setFocusedNode(null)}
            tabIndex={0}
            role="button"
            aria-label="Probe Aki 12V dan Resistor Shunt"
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelectNode("battery");
              }
            }}
          >
            {/* Keyboard Focus Ring */}
            {focusedNode === "battery" && (
              <rect
                x="195"
                y="110"
                width="60"
                height="50"
                rx="3"
                fill="none"
                stroke="var(--foreground)"
                strokeWidth="2.5"
                strokeDasharray="4 2"
              />
            )}

            {/* Physical Battery Box */}
            <rect
              x="200"
              y="115"
              width="50"
              height="40"
              rx="1.5"
              fill={
                activeNode === "battery" ? "var(--topo-badge-bg)" : "var(--topo-surface-elevated)"
              }
              stroke={
                activeNode === "battery"
                  ? "var(--foreground)"
                  : isBatteryCrit
                    ? "var(--crimson)"
                    : isBatteryLow
                      ? "var(--amber)"
                      : "var(--emerald)"
              }
              strokeWidth={activeNode === "battery" ? "2" : "1.5"}
            />
            {/* Battery Terminals */}
            <rect x="206" y="110" width="8" height="5" fill="var(--crimson)" />
            <rect x="236" y="110" width="8" height="5" fill="var(--muted-foreground)" />
            <text
              x="210"
              y="138"
              fill="var(--foreground)"
              fontSize="10"
              fontWeight="bold"
              fontFamily="monospace"
            >
              12V
            </text>

            {/* Probe Number Badge (Always Visible on Mobile & Desktop) */}
            <circle cx="200" cy="115" r="9" fill="var(--emerald)" />
            <text
              x="196"
              y="118.5"
              fill="var(--background)"
              fontSize="9.5"
              fontWeight="bold"
              fontFamily="monospace"
            >
              01
            </text>

            {/* Live Readout Callout Tag (Shown on sm+ Screens) */}
            <g transform="translate(140, 20)" className="hidden sm:inline">
              <rect
                x="0"
                y="0"
                width="160"
                height="32"
                rx="1"
                fill="var(--topo-surface)"
                stroke={
                  activeNode === "battery" ? "var(--foreground)" : "var(--topo-stroke-subtle)"
                }
                strokeWidth={activeNode === "battery" ? "1.5" : "1"}
              />
              <line
                x1="85"
                y1="32"
                x2="85"
                y2="92"
                stroke="var(--topo-wire-idle)"
                strokeDasharray="2 2"
              />
              <text
                x="8"
                y="14"
                fill="var(--topo-label)"
                fontSize="10"
                fontFamily="monospace"
                fontWeight="600"
              >
                PROBE 01: AKI 12V {profile.batteryAh}
              </text>
              <text
                x="8"
                y="26"
                fill={
                  isBatteryCrit
                    ? "var(--crimson)"
                    : isBatteryLow || !isCalibrated
                      ? "var(--amber)"
                      : "var(--emerald)"
                }
                fontSize="11"
                fontWeight="bold"
                fontFamily="monospace"
              >
                {fmtV(t.v_bat)} V{" "}
                <tspan fill="var(--topo-label)" fontSize="10">
                  ({t.adc_raw_mv} mV)
                </tspan>
                {!isCalibrated && (
                  <tspan fill="var(--amber)" fontSize="10" fontWeight="bold">
                    {" "}
                    [DRIFT]
                  </tspan>
                )}
              </text>
            </g>
          </g>

          {/* PROBE 2: ALTERNATOR & REGULATOR (Ruang Mesin Depan) */}
          <g
            className={cn(
              "orion-topo-probe cursor-pointer focus-visible:outline-none",
              getNodeOpacityClass("alternator"),
            )}
            onClick={() => onSelectNode("alternator")}
            onFocus={() => setFocusedNode("alternator")}
            onBlur={() => setFocusedNode(null)}
            tabIndex={0}
            role="button"
            aria-label="Probe Alternator dan Regulator"
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelectNode("alternator");
              }
            }}
          >
            {/* Keyboard Focus Ring */}
            {focusedNode === "alternator" && (
              <circle
                cx="160"
                cy="200"
                r="26"
                fill="none"
                stroke="var(--foreground)"
                strokeWidth="2.5"
                strokeDasharray="4 2"
              />
            )}

            {/* Alternator Pulley & Body */}
            <circle
              cx="160"
              cy="200"
              r="22"
              fill={
                activeNode === "alternator"
                  ? "var(--topo-badge-bg)"
                  : "var(--topo-surface-elevated)"
              }
              stroke={
                activeNode === "alternator"
                  ? "var(--foreground)"
                  : isCharging
                    ? "var(--emerald)"
                    : "var(--topo-stroke-subtle)"
              }
              strokeWidth={activeNode === "alternator" ? "2" : "1.5"}
            />
            <circle
              cx="160"
              cy="200"
              r="10"
              fill="var(--topo-surface-solid)"
              stroke="var(--topo-wire-idle)"
            />
            <text
              x="146"
              y="203"
              fill="var(--foreground)"
              fontSize="9.5"
              fontWeight="bold"
              fontFamily="monospace"
            >
              ALT
            </text>

            {/* Probe Number Badge */}
            <circle cx="140" cy="185" r="9" fill={isCharging ? "var(--emerald)" : "var(--amber)"} />
            <text
              x="136"
              y="188.5"
              fill="var(--background)"
              fontSize="9.5"
              fontWeight="bold"
              fontFamily="monospace"
            >
              02
            </text>

            {/* Live Readout Callout Tag */}
            <g transform="translate(60, 245)" className="hidden sm:inline">
              <rect
                x="0"
                y="0"
                width="165"
                height="32"
                rx="1"
                fill="var(--topo-surface)"
                stroke={
                  activeNode === "alternator" ? "var(--foreground)" : "var(--topo-stroke-subtle)"
                }
                strokeWidth={activeNode === "alternator" ? "1.5" : "1"}
              />
              <line
                x1="100"
                y1="0"
                x2="145"
                y2="-25"
                stroke="var(--topo-wire-idle)"
                strokeDasharray="2 2"
              />
              <text
                x="8"
                y="14"
                fill="var(--topo-label)"
                fontSize="10"
                fontFamily="monospace"
                fontWeight="600"
              >
                PROBE 02: ALTERNATOR {profile.alternatorAmps}
              </text>
              <text
                x="8"
                y="26"
                fill={isCharging ? "var(--emerald)" : "var(--topo-label-bright)"}
                fontSize="10.5"
                fontWeight="bold"
                fontFamily="monospace"
              >
                {isCharging
                  ? `${fmtV(altVoltage)}V (PENGISIAN AKTIF)`
                  : `${fmtV(t.v_bat)}V B+ (STANDBY OFF)`}
              </text>
            </g>
          </g>

          {/* PROBE 3: ENGINE TRANSDUCERS (RPM & COOLANT SENSOR) */}
          <g
            className={cn(
              "orion-topo-probe cursor-pointer focus-visible:outline-none",
              getNodeOpacityClass("powertrain"),
            )}
            onClick={() => onSelectNode("powertrain")}
            onFocus={() => setFocusedNode("powertrain")}
            onBlur={() => setFocusedNode(null)}
            tabIndex={0}
            role="button"
            aria-label="Probe Sensor Putaran Mesin dan Coolant"
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelectNode("powertrain");
              }
            }}
          >
            {/* Keyboard Focus Ring */}
            {focusedNode === "powertrain" && (
              <rect
                x="210"
                y="175"
                width="55"
                height="50"
                rx="3"
                fill="none"
                stroke="var(--foreground)"
                strokeWidth="2.5"
                strokeDasharray="4 2"
              />
            )}

            {/* Engine Block Visual */}
            <rect
              x="215"
              y="180"
              width="45"
              height="40"
              rx="1.5"
              fill={
                activeNode === "powertrain"
                  ? "var(--topo-badge-bg)"
                  : "var(--topo-surface-elevated)"
              }
              stroke={
                activeNode === "powertrain" ? "var(--foreground)" : "var(--topo-stroke-subtle)"
              }
              strokeWidth={activeNode === "powertrain" ? "2" : "1"}
            />
            <text
              x="221"
              y="204"
              fill="var(--foreground)"
              fontSize="9.5"
              fontWeight="bold"
              fontFamily="monospace"
            >
              ENGINE
            </text>

            {/* Probe Number Badge */}
            <circle cx="215" cy="180" r="9" fill="var(--emerald)" />
            <text
              x="211"
              y="183.5"
              fill="var(--background)"
              fontSize="9.5"
              fontWeight="bold"
              fontFamily="monospace"
            >
              03
            </text>

            {/* Live Readout Callout Tag */}
            <g transform="translate(180, 290)" className="hidden sm:inline">
              <rect
                x="0"
                y="0"
                width="155"
                height="32"
                rx="1"
                fill="var(--topo-surface)"
                stroke={
                  activeNode === "powertrain" ? "var(--foreground)" : "var(--topo-stroke-subtle)"
                }
                strokeWidth={activeNode === "powertrain" ? "1.5" : "1"}
              />
              <line
                x1="60"
                y1="0"
                x2="45"
                y2="-70"
                stroke="var(--topo-wire-idle)"
                strokeDasharray="2 2"
              />
              <text
                x="8"
                y="14"
                fill="var(--topo-label)"
                fontSize="10"
                fontFamily="monospace"
                fontWeight="600"
              >
                PROBE 03: TRANSDUSER MESIN
              </text>
              <text
                x="8"
                y="26"
                fill="var(--foreground)"
                fontSize="10.5"
                fontWeight="bold"
                fontFamily="monospace"
              >
                {!t.engine_on || t.rpm <= 0 ? "0 RPM" : `${t.rpm} RPM`} |{" "}
                {!t.engine_on || t.temp_c <= 0 ? "--" : `${t.temp_c}°C`}
              </text>
            </g>
          </g>

          {/* PROBE 4: OBD-II PORT J1962 & CAN BUS (Bawah Setir Kabin) */}
          <g
            className={cn(
              "orion-topo-probe cursor-pointer focus-visible:outline-none",
              getNodeOpacityClass("can_obd"),
            )}
            onClick={() => onSelectNode("can_obd")}
            onFocus={() => setFocusedNode("can_obd")}
            onBlur={() => setFocusedNode(null)}
            tabIndex={0}
            role="button"
            aria-label="Probe Port OBD-II dan CAN Bus"
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelectNode("can_obd");
              }
            }}
          >
            {/* Keyboard Focus Ring */}
            {focusedNode === "can_obd" && (
              <rect
                x="362"
                y="230"
                width="42"
                height="32"
                rx="3"
                fill="none"
                stroke="var(--foreground)"
                strokeWidth="2.5"
                strokeDasharray="4 2"
              />
            )}

            {/* Trapezoidal OBD-II Connector Icon */}
            <path
              d="M 370 235 L 395 235 L 398 255 L 367 255 Z"
              fill={
                activeNode === "can_obd" ? "var(--topo-badge-bg)" : "var(--topo-surface-elevated)"
              }
              stroke={
                activeNode === "can_obd"
                  ? "var(--foreground)"
                  : isCanFault
                    ? "var(--crimson)"
                    : "var(--emerald)"
              }
              strokeWidth={activeNode === "can_obd" ? "2" : "1.5"}
            />
            <text
              x="372"
              y="248"
              fill="var(--foreground)"
              fontSize="9.5"
              fontWeight="bold"
              fontFamily="monospace"
            >
              OBD
            </text>

            {/* Probe Number Badge */}
            <circle
              cx="367"
              cy="235"
              r="9"
              fill={isCanFault ? "var(--crimson)" : "var(--emerald)"}
            />
            <text
              x="363"
              y="238.5"
              fill="var(--background)"
              fontSize="9.5"
              fontWeight="bold"
              fontFamily="monospace"
            >
              04
            </text>

            {/* Live Readout Callout Tag */}
            <g transform="translate(340, 290)" className="hidden sm:inline">
              <rect
                x="0"
                y="0"
                width="165"
                height="32"
                rx="1"
                fill="var(--topo-surface)"
                stroke={
                  activeNode === "can_obd" ? "var(--foreground)" : "var(--topo-stroke-subtle)"
                }
                strokeWidth={activeNode === "can_obd" ? "1.5" : "1"}
              />
              <line
                x1="45"
                y1="0"
                x2="45"
                y2="-35"
                stroke="var(--topo-wire-idle)"
                strokeDasharray="2 2"
              />
              <text
                x="8"
                y="14"
                fill="var(--topo-label)"
                fontSize="10"
                fontFamily="monospace"
                fontWeight="600"
              >
                PROBE 04: OBD-II / CAN BUS
              </text>
              <text
                x="8"
                y="26"
                fill={isCanFault ? "var(--crimson)" : "var(--emerald)"}
                fontSize="10.5"
                fontWeight="bold"
                fontFamily="monospace"
              >
                {t.can_ok === false ? "CAN FAULT" : "CAN OK"} | DTC: {t.dtc}
              </text>
            </g>
          </g>

          {/* PROBE 5: ORION ESP32 GATEWAY (Laci Kabin / Konsol Tengah) */}
          <g
            className={cn(
              "orion-topo-probe cursor-pointer focus-visible:outline-none",
              getNodeOpacityClass("esp32_core"),
            )}
            onClick={() => onSelectNode("esp32_core")}
            onFocus={() => setFocusedNode("esp32_core")}
            onBlur={() => setFocusedNode(null)}
            tabIndex={0}
            role="button"
            aria-label="Probe Gateway ORION ESP32 dan RTC"
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelectNode("esp32_core");
              }
            }}
          >
            {/* Keyboard Focus Ring */}
            {focusedNode === "esp32_core" && (
              <rect
                x="485"
                y="175"
                width="70"
                height="50"
                rx="3"
                fill="none"
                stroke="var(--foreground)"
                strokeWidth="2.5"
                strokeDasharray="4 2"
              />
            )}

            {/* PCB Module Silhouette */}
            <rect
              x="490"
              y="180"
              width="60"
              height="40"
              rx="1.5"
              fill={
                activeNode === "esp32_core"
                  ? "var(--topo-badge-bg)"
                  : "var(--topo-surface-elevated)"
              }
              stroke={
                activeNode === "esp32_core"
                  ? "var(--foreground)"
                  : isLinkOffline
                    ? "var(--muted-foreground)"
                    : "var(--emerald)"
              }
              strokeWidth={activeNode === "esp32_core" ? "2" : "1.5"}
            />
            {/* IC Chip on PCB */}
            <rect
              x="508"
              y="190"
              width="24"
              height="20"
              fill="var(--topo-surface-deep)"
              stroke={isLinkOffline ? "var(--muted-foreground)" : "var(--emerald)"}
              strokeWidth="0.8"
            />
            <text
              x="496"
              y="202"
              fill="var(--foreground)"
              fontSize="7.5"
              fontWeight="bold"
              fontFamily="monospace"
            >
              ESP32
            </text>

            {/* Probe Number Badge */}
            <circle
              cx="490"
              cy="180"
              r="9"
              fill={isLinkOffline ? "var(--muted-foreground)" : "var(--emerald)"}
            />
            <text
              x="486"
              y="183.5"
              fill="var(--background)"
              fontSize="9.5"
              fontWeight="bold"
              fontFamily="monospace"
            >
              05
            </text>

            {/* Live Readout Callout Tag */}
            <g transform="translate(470, 25)" className="hidden sm:inline">
              <rect
                x="0"
                y="0"
                width="180"
                height="32"
                rx="1"
                fill="var(--topo-surface)"
                stroke={
                  activeNode === "esp32_core" ? "var(--foreground)" : "var(--topo-stroke-subtle)"
                }
                strokeWidth={activeNode === "esp32_core" ? "1.5" : "1"}
              />
              <line
                x1="50"
                y1="32"
                x2="50"
                y2="155"
                stroke="var(--topo-wire-idle)"
                strokeDasharray="2 2"
              />
              <text
                x="8"
                y="14"
                fill="var(--topo-label)"
                fontSize="10"
                fontFamily="monospace"
                fontWeight="600"
              >
                PROBE 05: ORION GATEWAY v1.0
              </text>
              <text
                x="8"
                y="26"
                fill={isLinkOffline ? "var(--topo-label)" : "var(--emerald)"}
                fontSize="10"
                fontWeight="bold"
                fontFamily="monospace"
              >
                RTC: {t.rtc_temp_c.toFixed(1)}°C | Boot #{t.boot} #{t.seq ?? t.boot}
              </text>
            </g>
          </g>

          {/* PROBE 6: RF ANTENNA & GEOFENCE (Pilar Atap Kabin) */}
          <g
            className={cn(
              "orion-topo-probe cursor-pointer focus-visible:outline-none",
              getNodeOpacityClass("rf_network"),
            )}
            onClick={() => onSelectNode("rf_network")}
            onFocus={() => setFocusedNode("rf_network")}
            onBlur={() => setFocusedNode(null)}
            tabIndex={0}
            role="button"
            aria-label="Probe Antena RF dan Geofence Gateway"
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelectNode("rf_network");
              }
            }}
          >
            {/* Keyboard Focus Ring */}
            {focusedNode === "rf_network" && (
              <circle
                cx="680"
                cy="200"
                r="22"
                fill="none"
                stroke="var(--foreground)"
                strokeWidth="2.5"
                strokeDasharray="4 2"
              />
            )}

            {/* Antenna Symbol */}
            <circle
              cx="680"
              cy="200"
              r="12"
              fill="var(--topo-surface-elevated)"
              stroke={
                activeNode === "rf_network" ? "var(--foreground)" : "var(--topo-stroke-subtle)"
              }
              strokeWidth="1"
            />
            <path
              d="M 674 195 A 8 8 0 0 1 686 195 M 671 190 A 13 13 0 0 1 689 190"
              stroke={isOutOfYard || isLinkOffline ? "var(--topo-label-muted)" : "var(--emerald)"}
              fill="none"
              strokeWidth="1.2"
            />
            <circle
              cx="680"
              cy="200"
              r="2.5"
              fill={isOutOfYard || isLinkOffline ? "var(--muted-foreground)" : "var(--emerald)"}
            />

            {/* Probe Number Badge */}
            <circle
              cx="680"
              cy="188"
              r="9"
              fill={isOutOfYard || isLinkOffline ? "var(--muted-foreground)" : "var(--emerald)"}
            />
            <text
              x="676"
              y="191.5"
              fill="var(--background)"
              fontSize="9.5"
              fontWeight="bold"
              fontFamily="monospace"
            >
              06
            </text>

            {/* Live Readout Callout Tag */}
            <g transform="translate(680, 25)" className="hidden sm:inline">
              <rect
                x="0"
                y="0"
                width="190"
                height="32"
                rx="1"
                fill="var(--topo-surface)"
                stroke={
                  activeNode === "rf_network" ? "var(--foreground)" : "var(--topo-stroke-subtle)"
                }
                strokeWidth={activeNode === "rf_network" ? "1.5" : "1"}
              />
              <line
                x1="0"
                y1="20"
                x2="-20"
                y2="175"
                stroke="var(--topo-wire-idle)"
                strokeDasharray="2 2"
              />
              <text
                x="8"
                y="14"
                fill="var(--topo-label)"
                fontSize="10"
                fontFamily="monospace"
                fontWeight="600"
              >
                PROBE 06: RF &amp; GEOFENCE
              </text>
              <text
                x="8"
                y="26"
                fill={
                  isOutOfYard || isLinkOffline
                    ? "var(--topo-label)"
                    : unit.net_zone === "TECH_HOTSPOT"
                      ? "var(--amber)"
                      : "var(--emerald)"
                }
                fontSize="10"
                fontWeight="bold"
                fontFamily="monospace"
              >
                {unit.net_zone ?? "YARD"} ({formatRssiSafe(t.rssi, !isLinkOffline).value}){" "}
                {isLinkOffline ? "[SLEEP]" : "[LIVE]"}
              </text>
            </g>
          </g>
        </svg>
      </div>

      <div className="mt-3 flex items-center justify-between gap-2 rounded-[4px] border border-hairline bg-background/90 px-3 py-2 sm:hidden num">
        <div className="flex items-center gap-2 min-w-0">
          {activeProbeMeta.tone !== "dim" && activeProbeMeta.tone !== "emerald" && (
            <Led tone={activeProbeMeta.tone} />
          )}
          <div className="min-w-0">
            <div className="text-xs font-medium text-foreground truncate">
              {activeProbeMeta.title}
            </div>
            <div className="text-xs text-muted-foreground truncate">{activeProbeMeta.reading}</div>
          </div>
        </div>
        <button
          type="button"
          onClick={cycleNextNode}
          className="min-h-[44px] shrink-0 cursor-pointer rounded-[4px] border border-input bg-card px-3 py-1 text-xs font-medium text-foreground transition-colors hover:border-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Probe Berikutnya
        </button>
      </div>
    </div>
  );
}
