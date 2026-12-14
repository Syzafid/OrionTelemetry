import { useMemo, useState } from "react";
import { MapPin, Radio, Search, ShieldAlert, ShieldCheck, WifiOff } from "lucide-react";
import { toast } from "sonner";
import { useTelemetry } from "@/context/TelemetryContext";
import { OPERATIONAL_TAGS, type AuditSeverity, type OperationalTag } from "@/data/mockTelemetry";
import { filterAuditLogs } from "@/lib/config-validation";
import { buildMovementTripRows, evaluateMassDisconnectGuard } from "@/lib/presence-analytics";
import { formatGcuiDuration } from "./gcui-formatters";
import {
  GcuiCard,
  GcuiEmptyState,
  GcuiKpiCard,
  GcuiNoticeBanner,
  GcuiPageHeader,
  GcuiStatusPill,
} from "./GcuiPrimitives";
import { useGcuiIsCompact } from "./use-gcui-media";
import { cn } from "@/lib/utils";

type PresenceTab = "trips" | "logs";

export function GcuiPresencePage() {
  const {
    units,
    movement,
    movementPairs,
    massDisconnectGuard,
    auditLogs,
    dataSource,
    tagMovement,
  } = useTelemetry();

  const [activeTab, setActiveTab] = useState<PresenceTab>("trips");
  const [logQuery, setLogQuery] = useState("");
  const [logSeverity, setLogSeverity] = useState<AuditSeverity | "ALL">("ALL");
  const isCompact = useGcuiIsCompact();

  const guardEval = useMemo(
    () => evaluateMassDisconnectGuard(units, dataSource === "LIVE_API", massDisconnectGuard),
    [units, dataSource, massDisconnectGuard],
  );

  const tripRows = useMemo(
    () => buildMovementTripRows(movement, movementPairs, dataSource === "LIVE_API"),
    [movement, movementPairs, dataSource],
  );

  const filteredLogs = useMemo(
    () => filterAuditLogs(auditLogs, logQuery, logSeverity),
    [auditLogs, logQuery, logSeverity],
  );

  return (
    <div className="flex flex-col">
      <GcuiPageHeader
        groupLabel="Operasional"
        title="Kehadiran Gerbang & Log Audit"
        subtitle="Pantauan keluar-masuk area Wi-Fi gudang, proteksi outage AP massal, dan jejak log sistem"
      />

      <div className="space-y-5 p-4 sm:p-6">
        <GcuiNoticeBanner
          tone={guardEval.active ? "warning" : "info"}
          title={
            guardEval.active
              ? "Proteksi Gangguan AP Massal Aktif"
              : "Pemantauan Zona Jaringan Normal"
          }
          message={guardEval.reasonText}
          action={
            <GcuiStatusPill
              label={guardEval.active ? "Guard Aktif" : "Siaga Normal"}
              tone={guardEval.active ? "warning" : "success"}
              icon={guardEval.active ? "warn" : "check"}
            />
          }
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <GcuiKpiCard
            label="Di Dalam Gudang (YARD)"
            value={guardEval.inYardCount}
            unit={`/ ${guardEval.totalUnits} unit`}
            deltaText="Terdeteksi di SSID utama gudang stok"
            tone="success"
            icon={<MapPin className="h-4 w-4" aria-hidden="true" />}
          />
          <GcuiKpiCard
            label="Hotspot Teknisi (TECH)"
            value={guardEval.techHotspotCount}
            unit="unit"
            deltaText="Unit sedang road-test bersama teknisi"
            tone="info"
            icon={<Radio className="h-4 w-4" aria-hidden="true" />}
          />
          <GcuiKpiCard
            label="Di Luar / Buffer Offline"
            value={guardEval.awayCount}
            unit="unit"
            deltaText={`${guardEval.burstCount} unit memiliki antrean burst LittleFS`}
            tone={guardEval.awayCount > 0 ? "warning" : "neutral"}
            icon={<WifiOff className="h-4 w-4" aria-hidden="true" />}
          />
        </div>

        {/* GCP Tabs */}
        <div
          role="tablist"
          aria-label="Bagian kehadiran dan log audit"
          className="gcui-tablist flex overflow-x-auto border-b border-[var(--gc-border)]"
        >
          {(
            [
              { id: "trips", label: `Riwayat Gerbang (${tripRows.length})` },
              { id: "logs", label: `Log Audit Sistem (${auditLogs.length})` },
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
                  "gcui-focus gcui-tab-item shrink-0 px-4 py-3 text-xs font-medium transition-colors whitespace-nowrap",
                  isActive
                    ? "text-[var(--gc-primary)]"
                    : "text-[var(--gc-ink-muted)] hover:text-[var(--gc-ink)]",
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {activeTab === "trips" && (
          <GcuiCard
            title="Riwayat Keluar-Masuk Area Gudang"
            subtitle="Setiap perpindahan zona telah melewati filter debounce agar tahan fluktuasi sinyal Wi-Fi"
            noPadding
          >
            {tripRows.length === 0 ? (
              <div className="p-6">
                <GcuiEmptyState
                  icon={<ShieldCheck className="h-7 w-7 text-[var(--gc-success)]" />}
                  title="Belum ada pergerakan keluar gudang"
                  description="Semua unit kendaraan masih terdeteksi berada di area parkiran gudang"
                />
              </div>
            ) : isCompact ? (
              <ul
                aria-label="Daftar riwayat keluar-masuk gerbang"
                className="divide-y divide-[var(--gc-border)]"
              >
                {tripRows.map((row) => (
                  <li key={row.id} className="space-y-2.5 p-4 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="gcui-mono text-sm font-medium text-[var(--gc-ink)]">
                          {row.unit_id}
                        </p>
                        <p className="gcui-mono text-[var(--gc-ink-secondary)]">
                          {row.zoneRoute} · {row.debounceText}
                        </p>
                      </div>
                      {row.isStillAway ? (
                        <GcuiStatusPill label="Masih di luar" tone="warning" />
                      ) : (
                        <span className="gcui-mono font-medium text-[var(--gc-ink)]">
                          {formatGcuiDuration(row.durationLabel)}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2 rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] p-2.5">
                      <div>
                        <span className="text-[var(--gc-ink-muted)]">Keluar</span>
                        <p className="gcui-mono font-medium text-[var(--gc-ink)]">{row.exitTime}</p>
                      </div>
                      <div>
                        <span className="text-[var(--gc-ink-muted)]">Kembali</span>
                        <p className="gcui-mono font-medium text-[var(--gc-ink)]">
                          {row.returnTime ?? "--"}
                        </p>
                      </div>
                    </div>
                    <select
                      aria-label={`Tag operasional untuk perjalanan ${row.id}`}
                      value={row.tag ?? ""}
                      onChange={(e) => {
                        const next = e.target.value as OperationalTag;
                        if (!next) return;
                        tagMovement(row.id, next, row.pairedId ?? undefined);
                        toast.success(`Tag "${next}" disimpan untuk ${row.unit_id}`);
                      }}
                      className="gcui-focus gcui-control h-11 w-full rounded-[4px] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)]"
                    >
                      <option value="">Pilih kategori aktivitas...</option>
                      {OPERATIONAL_TAGS.map((tag) => (
                        <option key={tag} value={tag}>
                          {tag}
                        </option>
                      ))}
                    </select>
                  </li>
                ))}
              </ul>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-label="Tabel riwayat gerbang"
                className="gcui-table-region overflow-x-auto"
              >
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-[var(--gc-border)] bg-[var(--gc-surface-alt)] text-xs font-medium text-[var(--gc-ink-secondary)]">
                    <tr>
                      <th className="px-4 py-2.5">Unit ID</th>
                      <th className="px-4 py-2.5">Transisi Zona</th>
                      <th className="px-4 py-2.5">Waktu Keluar</th>
                      <th className="px-4 py-2.5">Waktu Kembali</th>
                      <th className="px-4 py-2.5 text-right">Durasi</th>
                      <th className="px-4 py-2.5">Klasifikasi Aktivitas</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--gc-border)]">
                    {tripRows.map((row) => (
                      <tr key={row.id} className="hover:bg-[var(--gc-hover)]">
                        <td className="px-4 py-2.5 gcui-mono font-medium text-[var(--gc-ink)] whitespace-nowrap">
                          {row.unit_id}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <span className="gcui-mono text-[var(--gc-ink-secondary)]">
                            {row.zoneRoute}
                          </span>
                          <span className="ml-2 text-xs text-[var(--gc-ink-muted)]">
                            ({row.debounceText})
                          </span>
                        </td>
                        <td className="px-4 py-2.5 gcui-mono whitespace-nowrap">{row.exitTime}</td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          {row.isStillAway ? (
                            <GcuiStatusPill label="Masih di luar" tone="warning" />
                          ) : (
                            <span className="gcui-mono text-[var(--gc-ink)]">
                              {row.returnTime ?? "--"}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right gcui-mono whitespace-nowrap">
                          {formatGcuiDuration(row.durationLabel)}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <select
                            aria-label={`Tag operasional untuk perjalanan ${row.id}`}
                            value={row.tag ?? ""}
                            onChange={(e) => {
                              const next = e.target.value as OperationalTag;
                              if (!next) return;
                              tagMovement(row.id, next, row.pairedId ?? undefined);
                              toast.success(`Tag "${next}" disimpan untuk ${row.unit_id}`);
                            }}
                            className="gcui-focus gcui-control h-11 rounded-[4px] bg-[var(--gc-surface)] px-2 text-xs text-[var(--gc-ink)] lg:h-8"
                          >
                            <option value="">Pilih kategori...</option>
                            {OPERATIONAL_TAGS.map((tag) => (
                              <option key={tag} value={tag}>
                                {tag}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </GcuiCard>
        )}

        {activeTab === "logs" && (
          <GcuiCard
            title="Cloud Audit & Event Logging"
            subtitle="Catatan burst sync, kalibrasi ADC, perubahan konfigurasi, dan peringatan kritis"
            noPadding
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-3 h-3.5 w-3.5 text-[var(--gc-ink-muted)] lg:top-2"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={logQuery}
                    onChange={(e) => setLogQuery(e.target.value)}
                    placeholder="Cari log..."
                    aria-label="Cari catatan log sistem"
                    className="gcui-focus gcui-control h-11 w-44 rounded-[4px] bg-[var(--gc-surface)] pl-8 pr-2.5 text-xs text-[var(--gc-ink)] lg:h-8"
                  />
                </div>
                <div className="flex items-center gap-1" role="group" aria-label="Filter level log">
                  {(["ALL", "INFO", "WARN", "CRITICAL"] as const).map((sev) => (
                    <button
                      key={sev}
                      type="button"
                      onClick={() => setLogSeverity(sev)}
                      className={cn(
                        "gcui-focus min-h-[44px] rounded-[4px] border px-2.5 text-xs font-medium lg:min-h-[32px]",
                        logSeverity === sev
                          ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
                          : "border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]",
                      )}
                    >
                      {sev}
                    </button>
                  ))}
                </div>
              </div>
            }
          >
            {filteredLogs.length === 0 ? (
              <div className="p-6">
                <GcuiEmptyState
                  icon={<ShieldAlert className="h-7 w-7 text-[var(--gc-ink-muted)]" />}
                  title="Tidak ada catatan log yang sesuai"
                  description="Coba ubah kata kunci pencarian atau pilih tingkat keparahan ALL"
                />
              </div>
            ) : isCompact ? (
              <ul
                aria-label="Daftar log audit sistem"
                className="divide-y divide-[var(--gc-border)]"
              >
                {filteredLogs.slice(0, 60).map((log) => (
                  <li key={log.id} className="space-y-1.5 p-4 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <GcuiStatusPill
                        label={log.severity}
                        tone={
                          log.severity === "CRITICAL"
                            ? "danger"
                            : log.severity === "WARN"
                              ? "warning"
                              : "info"
                        }
                        icon="none"
                      />
                      <span className="gcui-mono text-[var(--gc-ink-muted)]">{log.created_at}</span>
                    </div>
                    <p className="gcui-mono font-medium text-[var(--gc-ink)]">
                      {log.unit_id} · {log.event_type}
                    </p>
                    <p className="text-[var(--gc-ink-secondary)]">{log.message}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-label="Tabel log audit sistem"
                className="gcui-table-region overflow-x-auto"
              >
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-[var(--gc-border)] bg-[var(--gc-surface-alt)] text-xs font-medium text-[var(--gc-ink-secondary)]">
                    <tr>
                      <th className="px-4 py-2.5">Waktu</th>
                      <th className="px-4 py-2.5">Level</th>
                      <th className="px-4 py-2.5">Unit & Tipe</th>
                      <th className="px-4 py-2.5">Pesan Kejadian</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--gc-border)]">
                    {filteredLogs.slice(0, 60).map((log) => (
                      <tr key={log.id} className="hover:bg-[var(--gc-hover)]">
                        <td className="px-4 py-2.5 gcui-mono text-xs text-[var(--gc-ink-muted)] whitespace-nowrap">
                          {log.created_at}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <GcuiStatusPill
                            label={log.severity}
                            tone={
                              log.severity === "CRITICAL"
                                ? "danger"
                                : log.severity === "WARN"
                                  ? "warning"
                                  : "info"
                            }
                            icon="none"
                          />
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <span className="gcui-mono font-medium text-[var(--gc-ink)]">
                            {log.unit_id}
                          </span>
                          <span className="ml-2 text-xs text-[var(--gc-ink-muted)]">
                            {log.event_type}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-[var(--gc-ink-secondary)]">
                          {log.message}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </GcuiCard>
        )}
      </div>
    </div>
  );
}
