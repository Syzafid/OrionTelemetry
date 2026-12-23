import { useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw, Search, X } from "lucide-react";
import { useTelemetry } from "@/context/TelemetryContext";
import { isLaravelApiUrl } from "@/lib/orion-auth";
import { getUnitConnectionState } from "@/data/mockTelemetry";
import { matchesFleetSearch } from "@/lib/fleet-filter";
import { Led, Panel, Stat, unitTone, fmtV } from "./primitives";
import { cn } from "@/lib/utils";
import { formatRssiSafe, formatUnitStatusLabel } from "@/lib/telemetry-formatters";
import { resolveUnitVinMetadata } from "@/lib/vin-decoder";
import {
  formatDurationCompact,
  formatSleepInterval,
  type TopologyNodeId,
} from "@/lib/vehicle-topology";
import { VehicleTopologyMap } from "./VehicleTopologyMap";
import { ComponentNodeInspector } from "./ComponentNodeInspector";

export function ShowroomModule({ active: _active }: { active: boolean }) {
  const {
    units,
    selected,
    selectUnit,
    configs,
    dataSource,
    setActiveModule,
    history,
    pollNow,
    lastSyncTime,
    apiUrl,
    apiStatus,
    isOfflineSnapshot,
  } = useTelemetry();
  const [sidebarQuery, setSidebarQuery] = useState("");
  const [activeTopologyNode, setActiveTopologyNode] = useState<TopologyNodeId>("battery");
  const activeUnitRef = useRef<HTMLButtonElement>(null);
  const t = selected.telemetry;
  const resolvedSsid = (t.sync_ssid || selected.sync_ssid || "").trim();
  const selectedConfig = configs[selected.unit_id];
  const tone = unitTone(selected, selectedConfig?.crit_v ?? 11.8);
  const conn = getUnitConnectionState(selected, dataSource === "LIVE_API");
  const vinMeta = resolveUnitVinMetadata(selected);

  const filteredSidebarUnits = useMemo(
    () => units.filter((u) => matchesFleetSearch(u, sidebarQuery)),
    [units, sidebarQuery],
  );

  // Auto-scroll the active unit card into view inside the horizontal mobile strip
  useEffect(() => {
    if (activeUnitRef.current && typeof activeUnitRef.current.scrollIntoView === "function") {
      activeUnitRef.current.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
        inline: "center",
      });
    }
  }, [selected.unit_id]);

  return (
    <div className="module-showroom grid h-full min-h-0 gap-4 [&>*]:min-w-0 lg:grid-cols-[290px_1fr]">
      {/* Main Telemetry & Electrical Topology Workbench */}
      <section className="showroom-stage panel relative order-1 flex min-h-[400px] flex-col overflow-hidden rounded-[6px] lg:order-2 lg:min-h-0">
        <div
          data-guide-target="m01-header"
          className="stage-heading relative z-10 flex shrink-0 flex-col border-b border-hairline px-4 py-3"
        >
          {/* Compact mobile jump-to selector when fleet exceeds 6 units */}
          {units.length > 6 && (
            <div className="mb-2 flex items-center gap-2 lg:hidden">
              <label htmlFor="showroom-mobile-jump" className="label-hmi shrink-0 text-xs">
                Pilih Cepat:
              </label>
              <select
                id="showroom-mobile-jump"
                aria-label="Lompat cepat ke unit"
                value={selected.unit_id}
                onChange={(e) => selectUnit(e.target.value)}
                className="min-h-[44px] w-full min-w-0 rounded-[4px] border border-input bg-background px-2.5 text-xs text-foreground num focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {units.map((u) => (
                  <option key={u.unit_id} value={u.unit_id}>
                    Bay {u.bay} · {u.model} ({fmtV(u.telemetry.v_bat)}V)
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Quick unit switcher pill row for mobile screens */}
          <div
            data-guide-target="m01-unit-list"
            className="card-scroll mb-2 flex items-center gap-2 overflow-x-auto pb-1 lg:hidden"
          >
            <span className="label-hmi mr-0.5 shrink-0">Unit:</span>
            {units.map((u) => {
              const on = u.unit_id === selected.unit_id;
              const tn = unitTone(u, configs[u.unit_id]?.crit_v ?? 11.8);
              return (
                <button
                  key={u.unit_id}
                  onClick={() => selectUnit(u.unit_id)}
                  type="button"
                  className={cn(
                    "flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 rounded-[4px] border px-3 py-1 num text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    on
                      ? "border-foreground/70 bg-secondary text-foreground"
                      : "border-input text-muted-foreground hover:bg-card/60 hover:text-foreground",
                  )}
                >
                  <span>{u.bay}</span>
                  <span
                    className={cn(
                      "text-xs",
                      tn === "crimson"
                        ? "text-crimson"
                        : tn === "amber"
                          ? "text-amber"
                          : "text-muted-foreground",
                    )}
                  >
                    ({fmtV(u.telemetry.v_bat)}V)
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="num text-xs font-medium text-muted-foreground">
                Bay {selected.bay} · {selected.unit_id}
              </div>
              <h1 className="mt-0.5 truncate font-display text-base font-medium sm:text-lg text-foreground">
                Mitsubishi {selected.model}{" "}
                <span className="font-normal text-muted-foreground">{selected.trim}</span>
              </h1>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {dataSource === "LIVE_API" && (
                <button
                  type="button"
                  onClick={pollNow}
                  title={
                    isOfflineSnapshot || apiStatus === "FALLBACK_ERROR"
                      ? "Koneksi bermasalah (Offline Cache). Klik untuk sinkronisasi ulang."
                      : isLaravelApiUrl(apiUrl)
                        ? "Sinkronisasi paksa endpoint /api/v1/fleet/live sekarang"
                        : "Sinkronisasi paksa endpoint get_data.php sekarang"
                  }
                  className={cn(
                    "num inline-flex min-h-[44px] sm:min-h-[36px] cursor-pointer items-center gap-1.5 rounded-[4px] border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    apiStatus === "FALLBACK_ERROR" || isOfflineSnapshot
                      ? "border-amber/60 bg-amber/15 text-amber hover:bg-amber/25"
                      : "border-input bg-card text-foreground hover:border-foreground/60",
                  )}
                >
                  <RefreshCw
                    size={16}
                    strokeWidth={1.5}
                    className={cn(
                      apiStatus === "CONNECTING" && "animate-spin motion-reduce:animate-none",
                    )}
                    aria-hidden="true"
                  />
                  <span>Segarkan Data ({lastSyncTime ?? "--"})</span>
                </button>
              )}
              <div className="hidden shrink-0 rounded-[4px] border border-hairline bg-background/80 px-3 py-1 text-right sm:block">
                <div className="label-hmi text-xs">
                  VIN · {selected.color}
                  {vinMeta
                    ? ` · ${vinMeta.chassis_code ?? vinMeta.brand ?? "ISO 3779"}${vinMeta.year ? ` (${vinMeta.year})` : ""}`
                    : ""}
                </div>
                <div className="num text-xs font-medium text-foreground">{selected.vin}</div>
              </div>
            </div>
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-2">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <div className="flex items-center gap-1.5">
                {tone !== "emerald" && <Led tone={tone} />}
                <span
                  className={cn(
                    "num text-xs font-medium",
                    tone === "crimson"
                      ? "text-crimson"
                      : tone === "amber"
                        ? "text-amber"
                        : "text-foreground",
                  )}
                >
                  {formatUnitStatusLabel(
                    selected.status_label,
                    t.v_bat,
                    selectedConfig?.crit_v ?? 11.8,
                    t.engine_on,
                  )}
                </span>
              </div>
              <span
                className={cn(
                  "num inline-flex items-center gap-1.5 rounded-[4px] border px-2 py-0.5 text-xs font-medium",
                  conn.isOnline
                    ? "border-emerald/50 bg-emerald/15 text-emerald"
                    : "border-hairline bg-secondary/80 text-muted-foreground",
                )}
              >
                {conn.isOnline && <Led tone="emerald" />}
                {conn.lastSeenSec !== null && conn.isOnline
                  ? `LIVE / ONLINE (${conn.lastSeenSec}s)`
                  : conn.badgeText}
              </span>
              {(selected.last_seen || (conn.lastSeenSec !== null && !conn.isOnline)) && (
                <span className="num text-xs text-muted-foreground">
                  Terakhir:{" "}
                  <strong className="font-medium text-foreground">
                    {selected.last_seen ?? formatDurationCompact(conn.lastSeenSec)}
                  </strong>
                  {selected.last_seen && conn.lastSeenSec !== null
                    ? ` (${formatDurationCompact(conn.lastSeenSec)})`
                    : ""}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {tone === "crimson" && (
                <button
                  type="button"
                  onClick={() => setActiveModule("03")}
                  className="num inline-flex min-h-[44px] sm:min-h-[34px] cursor-pointer items-center rounded-[4px] border border-crimson/60 bg-crimson/15 px-3 py-1 text-xs font-medium text-crimson transition-colors hover:bg-crimson/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Antrean Pemanasan (03)
                </button>
              )}
              {(t.dtc_cnt > 0 || t.can_ok === false) && (
                <button
                  type="button"
                  onClick={() => setActiveModule("04")}
                  className="num inline-flex min-h-[44px] sm:min-h-[34px] cursor-pointer items-center rounded-[4px] border border-crimson/60 bg-crimson/15 px-3 py-1 text-xs font-medium text-crimson transition-colors hover:bg-crimson/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Diagnostik OBD (04)
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveModule("06")}
                className="num inline-flex min-h-[44px] sm:min-h-[34px] cursor-pointer items-center rounded-[4px] border border-input bg-card px-3 py-1 text-xs font-medium text-foreground transition-colors hover:border-foreground/60 hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Pengaturan &amp; Kalibrasi (06)
              </button>
            </div>
          </div>
          {dataSource === "LIVE_API" && (apiStatus === "FALLBACK_ERROR" || isOfflineSnapshot) && (
            <div
              role="alert"
              className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-amber/60 bg-amber/10 px-3 py-2 num text-xs text-amber"
            >
              <span>
                Koneksi server terputus. Menampilkan data cache terakhir ({lastSyncTime ?? "--"}).
              </span>
              <button
                type="button"
                onClick={pollNow}
                className="min-h-[44px] sm:min-h-[34px] cursor-pointer rounded-[4px] border border-amber/60 bg-background px-3 py-1 text-xs font-medium text-amber hover:bg-amber/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Coba Muat Ulang
              </button>
            </div>
          )}
        </div>

        {/* Viewport: Orthographic Topology Blueprint & Component Diagnostic Inspector */}
        <div className="card-scroll relative flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-2 sm:p-3">
          <div data-guide-target="m01-stage" className="shrink-0">
            <VehicleTopologyMap
              unit={selected}
              activeNode={activeTopologyNode}
              onSelectNode={setActiveTopologyNode}
              config={selectedConfig}
              isLiveApi={dataSource === "LIVE_API"}
              className="shrink-0"
            />
          </div>
          <div data-guide-target="m01-inspector" className="shrink-0">
            <ComponentNodeInspector
              unit={selected}
              activeNode={activeTopologyNode}
              onSelectNode={setActiveTopologyNode}
              config={selectedConfig}
              historyPoints={history[selected.unit_id]}
              isLiveApi={dataSource === "LIVE_API"}
              className="shrink-0"
            />
          </div>
        </div>

        <div className="relative z-10 flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-hairline bg-card/95 px-4 py-2.5 num text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5">
              {t.engine_on && <Led tone="emerald" />}
              <span className="font-medium text-foreground">
                Mesin: {t.engine_on ? "Menyala" : "Mati (Standby)"}
              </span>
            </div>
            <div className="flex items-center gap-1.5 border-l border-hairline pl-3 text-muted-foreground">
              <span>Lokasi:</span>
              <span
                className={cn(
                  "font-medium",
                  selected.in_yard ||
                    selected.telemetry?.net_zone === "TECH_HOTSPOT" ||
                    selected.net_zone === "TECH_HOTSPOT"
                    ? "text-foreground"
                    : "text-amber",
                )}
              >
                {selected.in_yard
                  ? `Di Gudang (Bay ${selected.bay}${resolvedSsid ? ` · SSID: ${resolvedSsid}` : ""})`
                  : selected.telemetry?.net_zone === "TECH_HOTSPOT" ||
                      selected.net_zone === "TECH_HOTSPOT"
                    ? `Hotspot: ${resolvedSsid || "Lapangan"}`
                    : "Di Luar Area (Offline)"}
              </span>
            </div>
            <div className="flex items-center gap-1.5 border-l border-hairline pl-3 text-muted-foreground">
              <span>Status Data:</span>
              <span
                className={cn(
                  "font-medium",
                  selected.buffer_used > 0
                    ? "text-amber"
                    : !conn.isOnline
                      ? "text-muted-foreground"
                      : "text-emerald",
                )}
              >
                {selected.buffer_used > 0
                  ? `Antrean Offline (${selected.buffer_used} data)`
                  : !conn.isOnline
                    ? `Mode Tidur (${selected.last_seen ? selected.last_seen.slice(11, 19) : formatDurationCompact(conn.lastSeenSec) || "Offline"})`
                    : `Tersambung Langsung (${lastSyncTime ?? "Aktif"})`}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 text-muted-foreground">
            <span>
              Protokol: <strong className="font-medium text-foreground">ORION v1.6.2</strong>
            </span>
            <span className="border-l border-hairline pl-3">
              Sinyal:{" "}
              <strong className="font-medium text-foreground">
                {formatRssiSafe(t.rssi, conn.isOnline).value}
              </strong>
            </span>
            <span className="border-l border-hairline pl-3">
              Boot #{t.boot} · Seq:{" "}
              <strong className="font-medium text-foreground">#{t.seq ?? t.boot}</strong>
            </span>
          </div>
        </div>
      </section>

      <div className="showroom-sidebar order-2 flex min-h-0 flex-col gap-3 lg:order-1">
        <section
          aria-label="Unit Stock Yard"
          data-guide-target="m01-unit-list"
          className="panel hidden lg:flex min-h-0 flex-1 flex-col overflow-hidden rounded-[6px]"
        >
          <header className="shrink-0 border-b border-hairline p-3 space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-medium text-foreground">Unit Stock Yard</h2>
              <span className="num text-xs text-muted-foreground">
                {filteredSidebarUnits.length}/{units.length} Unit
              </span>
            </div>
            {units.length > 3 && (
              <div className="relative">
                <Search
                  size={16}
                  strokeWidth={1.5}
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={sidebarQuery}
                  onChange={(e) => setSidebarQuery(e.target.value)}
                  placeholder="Filter Bay, Model, VIN..."
                  aria-label="Filter unit stock yard"
                  className="min-h-[44px] w-full rounded-[4px] border border-input bg-background pl-9 pr-11 py-2 num text-xs text-foreground placeholder:text-dim focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                {sidebarQuery && (
                  <button
                    type="button"
                    onClick={() => setSidebarQuery("")}
                    aria-label="Bersihkan filter unit"
                    className="absolute right-0.5 top-1/2 -translate-y-1/2 inline-flex min-h-[44px] min-w-[44px] sm:min-h-[38px] sm:min-w-[38px] cursor-pointer items-center justify-center rounded-[4px] text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X size={16} strokeWidth={1.5} aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
          </header>

          <div
            role="region"
            aria-label="Daftar unit stock yard"
            className="unit-list card-scroll flex flex-1 min-h-0 flex-col overflow-y-auto gap-3 p-3"
            tabIndex={0}
          >
            {filteredSidebarUnits.map((u) => {
              const on = u.unit_id === selected.unit_id;
              const tn = unitTone(u, configs[u.unit_id]?.crit_v ?? 11.8);
              const uConn = getUnitConnectionState(u, dataSource === "LIVE_API");
              return (
                <button
                  key={u.unit_id}
                  ref={on ? activeUnitRef : undefined}
                  onClick={() => selectUnit(u.unit_id)}
                  type="button"
                  className={cn(
                    "shrink-0 rounded-[4px] border bg-card/85 cursor-pointer p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring w-full",
                    on ? "border-foreground/70 bg-secondary" : "border-hairline hover:border-input",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="num shrink-0 whitespace-nowrap text-xs text-muted-foreground">
                      Bay {u.bay}
                    </span>
                    <span
                      className={cn(
                        "num inline-flex shrink-0 items-center gap-1 rounded-[4px] border px-1.5 py-0.5 text-xs font-medium whitespace-nowrap",
                        uConn.isOnline
                          ? "border-emerald/45 bg-emerald/15 text-emerald"
                          : "border-hairline bg-secondary/70 text-muted-foreground",
                      )}
                    >
                      {uConn.isOnline && <Led tone="emerald" />}
                      {uConn.badgeText}
                    </span>
                  </div>
                  <div className="mt-1 font-display text-sm font-medium text-foreground">
                    {u.model}
                  </div>
                  <div className="text-xs text-muted-foreground">{u.trim}</div>
                  <div className="mt-2 flex flex-col gap-1 border-t border-hairline/60 pt-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={cn(
                          "num text-xs font-medium",
                          tn === "emerald" ? "text-foreground" : `text-${tn}`,
                        )}
                      >
                        {formatUnitStatusLabel(
                          u.status_label,
                          u.telemetry.v_bat,
                          configs[u.unit_id]?.crit_v ?? 11.8,
                          u.telemetry.engine_on,
                        )}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 num text-xs">
                      <span className="font-medium text-foreground">
                        {fmtV(u.telemetry.v_bat)} V
                      </span>
                      <span className="text-muted-foreground">
                        ({u.telemetry.adc_raw_mv}mV ADC)
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
            {dataSource === "LIVE_API" && filteredSidebarUnits.length === 1 && (
              <div className="rounded-[4px] border border-hairline bg-background/50 p-3 num text-xs text-muted-foreground space-y-1">
                <div className="flex items-center justify-between text-foreground font-medium">
                  <span>Node Live API Aktif</span>
                  <span className="text-emerald">Poll 3d</span>
                </div>
                <p className="leading-relaxed">
                  Terhubung ke node tunggal{" "}
                  <strong className="font-medium text-foreground">{selected.unit_id}</strong>.
                  Sinkronisasi terakhir: {selected.last_seen ?? (lastSyncTime || "--")}.
                </p>
              </div>
            )}
            {filteredSidebarUnits.length === 0 && (
              <div className="py-6 text-center num text-xs text-muted-foreground">
                Tidak ada unit cocok dengan &ldquo;{sidebarQuery}&rdquo;.
              </div>
            )}
          </div>
        </section>

        <Panel
          title="Ringkasan OBD-II & Node"
          code="PID"
          guideTarget="m01-summary"
          className="shrink-0"
        >
          <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 sm:gap-y-2">
            <Stat
              compact
              label="Kecepatan / Beban"
              value={!t.engine_on ? "----" : (t.speed_kmh ?? 0)}
              unit={!t.engine_on ? "" : `km/h · ${(t.load_pct ?? 0).toFixed(0)}%`}
              tone="dim"
            />
            <Stat
              compact
              label="BBM / Laju"
              value={!t.engine_on ? "STANDBY" : `${(t.fuel_pct ?? 0).toFixed(0)}%`}
              unit={!t.engine_on ? "CAN Off" : `/ ${(t.fuel_rate_lh ?? 0).toFixed(2)} L/h`}
              tone={t.engine_on && (t.fuel_pct ?? 100) < 20 ? "amber" : "dim"}
            />
            <Stat
              compact
              label="ECU V / MIL"
              value={!t.engine_on || !t.ecu_v || t.ecu_v <= 0 ? "OFF" : t.ecu_v.toFixed(2)}
              unit={`${!t.engine_on || !t.ecu_v || t.ecu_v <= 0 ? "" : "V · "}${t.mil_on || t.dtc_cnt > 0 ? "MIL ON" : "MIL OFF"}`}
              tone={t.mil_on || t.dtc_cnt > 0 ? "crimson" : "dim"}
            />
            <Stat
              compact
              label="Jarak Reset (0131)"
              value={!t.engine_on ? "----" : (t.dist_clr_km ?? 0).toLocaleString("id-ID")}
              unit={!t.engine_on ? "CAN Off" : "km"}
              tone="dim"
            />
            <Stat
              compact
              label="Anggaran Harian"
              value={t.daily_mah.toFixed(2)}
              unit="mAh"
              tone={t.daily_mah > 65 ? "amber" : "dim"}
            />
            <Stat
              compact
              label="Antrean Burst"
              value={
                selected.buffer_used > 0
                  ? `${selected.buffer_used} Rek`
                  : conn.isOnline
                    ? "LIVE (0)"
                    : "KOSONG (0)"
              }
              tone={selected.buffer_used > 0 ? "amber" : conn.isOnline ? "emerald" : "dim"}
            />
          </div>
          <div className="mt-2 flex items-center justify-between gap-2 border-t border-hairline pt-2 num text-xs text-muted-foreground">
            <span className="truncate">
              Siklus:{" "}
              <strong className="font-medium text-foreground">
                {formatSleepInterval(selectedConfig?.sleep_cfg ?? t.sleep_cfg)}
              </strong>
            </span>
            <span className="truncate text-right">
              Jaringan:{" "}
              <strong className="font-medium text-foreground">
                {resolvedSsid || selected.net_zone || "YARD"}
              </strong>
            </span>
          </div>
        </Panel>
      </div>
    </div>
  );
}
