import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Database, Search, X } from "lucide-react";
import {
  formatMetricDelta,
  formatMetricValue,
  type DiagnosticMetricDetailFilters,
  type DiagnosticMetricDetailResponse,
} from "@/lib/obd-metrics";
import { cn } from "@/lib/utils";

export interface ObdMetricLogTableProps {
  detail: DiagnosticMetricDetailResponse;
  filters: DiagnosticMetricDetailFilters;
  selectedLogId: number | null;
  onSelectLogId: (id: number | null) => void;
  onChangeLogQuery: (patch: Partial<DiagnosticMetricDetailFilters>) => void;
  isLoading?: boolean | undefined;
  variant?: "gcui" | "classic" | undefined;
}

export function ObdMetricLogTable({
  detail,
  filters,
  selectedLogId,
  onSelectLogId,
  onChangeLogQuery,
  isLoading = false,
  variant = "gcui",
}: ObdMetricLogTableProps) {
  const isGcui = variant === "gcui";
  const [searchDraft, setSearchDraft] = useState(filters.search ?? "");

  useEffect(() => {
    setSearchDraft(filters.search ?? "");
  }, [filters.search]);

  const metric = detail.metric;
  const compare = detail.compare_metric;
  const logs = detail.logs;
  const sortDir = filters.sort ?? detail.filters_applied.sort ?? "desc";
  const perPage = (filters.per_page ?? detail.filters_applied.per_page ?? 25) as 25 | 50 | 100;

  const panelClass = isGcui
    ? "rounded-[2px] border border-[var(--gc-border)] bg-[var(--gc-surface)]"
    : "rounded-[2px] border border-hairline bg-card";
  const controlClass = isGcui
    ? "h-9 rounded-[2px] border border-[var(--gc-border-strong)] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--gc-focus)]"
    : "h-9 rounded-[2px] border border-input bg-background px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

  const submitSearch = () => {
    onChangeLogQuery({ search: searchDraft.trim(), page: 1 });
  };

  const clearSearch = () => {
    setSearchDraft("");
    onChangeLogQuery({ search: "", page: 1 });
  };

  return (
    <section aria-label={`Tabel Log ${metric.label}`} className={cn(panelClass, "overflow-hidden")}>
      {/* Compact Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b p-3 border-current/10">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <h3
            className={cn(
              "text-xs font-semibold uppercase tracking-[0.06em]",
              isGcui ? "text-[var(--gc-ink)]" : "font-display text-foreground",
            )}
          >
            Log Mentah Parameter
          </h3>
          <span
            className={cn(
              "text-xs tabular-nums",
              isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground",
            )}
          >
            Total {logs.total} rekaman (paginasi penuh, tidak terpotong downsampling grafik)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <div className="relative">
              <Search
                className={cn(
                  "pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2",
                  isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground",
                )}
                aria-hidden="true"
              />
              <input
                type="text"
                aria-label="Cari seq, boot, atau kode DTC"
                placeholder="Cari seq, boot, DTC..."
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") submitSearch();
                }}
                className={cn(controlClass, "w-[175px] pl-8 pr-7")}
              />
              {searchDraft && (
                <button
                  type="button"
                  aria-label="Bersihkan pencarian log"
                  onClick={clearSearch}
                  className={cn(
                    "absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer p-0.5",
                    isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground",
                  )}
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={submitSearch}
              className={cn(controlClass, "cursor-pointer font-medium")}
            >
              Cari
            </button>
          </div>

          <button
            type="button"
            onClick={() => onChangeLogQuery({ sort: sortDir === "desc" ? "asc" : "desc", page: 1 })}
            className={cn(
              controlClass,
              "inline-flex cursor-pointer items-center gap-1.5 font-medium",
            )}
          >
            {sortDir === "desc" ? (
              <>
                <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Terbaru dulu</span>
              </>
            ) : (
              <>
                <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Terlama dulu</span>
              </>
            )}
          </button>

          <label className="inline-flex items-center gap-1.5 text-xs">
            <span className="sr-only">Baris per halaman</span>
            <select
              aria-label="Baris per halaman"
              value={perPage}
              onChange={(e) =>
                onChangeLogQuery({
                  per_page: Number(e.target.value) as 25 | 50 | 100,
                  page: 1,
                })
              }
              className={cn(controlClass, "cursor-pointer tabular-nums")}
            >
              <option value={25}>25 / hal</option>
              <option value={50}>50 / hal</option>
              <option value={100}>100 / hal</option>
            </select>
          </label>
        </div>
      </div>

      {/* Table Body */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs tabular-nums">
          <thead>
            <tr
              className={cn(
                "border-b border-current/10",
                isGcui
                  ? "bg-[var(--gc-surface-alt)] text-[var(--gc-ink-secondary)]"
                  : "bg-secondary/40 text-muted-foreground",
              )}
            >
              <th scope="col" className="px-3 py-2 font-semibold whitespace-nowrap">
                #
              </th>
              <th scope="col" className="px-3 py-2 font-semibold whitespace-nowrap">
                Waktu WIB
              </th>
              <th scope="col" className="px-3 py-2 font-semibold whitespace-nowrap">
                Boot / Seq
              </th>
              <th scope="col" className="px-3 py-2 font-semibold whitespace-nowrap">
                Fase
              </th>
              <th scope="col" className="px-3 py-2 font-semibold whitespace-nowrap text-right">
                Nilai {metric.label} ({metric.unit})
              </th>
              <th scope="col" className="px-3 py-2 font-semibold whitespace-nowrap text-right">
                Delta
              </th>
              {compare && (
                <th scope="col" className="px-3 py-2 font-semibold whitespace-nowrap text-right">
                  {compare.label} ({compare.unit})
                </th>
              )}
              <th scope="col" className="px-3 py-2 font-semibold whitespace-nowrap">
                CAN / DTC
              </th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={compare ? 8 : 7} className="px-4 py-8 text-center text-xs opacity-70">
                  Memuat baris log...
                </td>
              </tr>
            )}

            {!isLoading && logs.data.length === 0 && (
              <tr>
                <td colSpan={compare ? 8 : 7} className="px-4 py-10 text-center">
                  <div className="flex flex-col items-center justify-center gap-2 opacity-75">
                    <Database className="h-5 w-5" aria-hidden="true" />
                    <span className="text-xs font-medium">
                      Tidak ada baris log yang cocok dengan filter aktif.
                    </span>
                  </div>
                </td>
              </tr>
            )}

            {!isLoading &&
              logs.data.map((row, idx) => {
                const rowNum = (logs.current_page - 1) * logs.per_page + idx + 1;
                const isSelected = selectedLogId === row.id;
                const hasDtc =
                  row.mil_on || row.dtc_cnt > 0 || (row.dtc !== "" && row.dtc !== "NONE");
                const deltaPos = row.delta !== null && row.delta > 0;
                const deltaNeg = row.delta !== null && row.delta < 0;

                return (
                  <tr
                    key={row.id}
                    data-selected={isSelected ? "true" : "false"}
                    className={cn(
                      "orion-interactive-row border-b border-current/10",
                      isSelected
                        ? isGcui
                          ? "bg-[#E8F0FE] text-[#174EA6] outline-1 outline-[#1A73E8]"
                          : "bg-secondary/80 text-foreground outline-1 outline-foreground"
                        : isGcui
                          ? "hover:bg-[var(--gc-surface-alt)]"
                          : "hover:bg-secondary/30",
                    )}
                  >
                    <td className="px-3 py-2 font-mono opacity-75 whitespace-nowrap">{rowNum}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onSelectLogId(isSelected ? null : row.id)}
                        className="cursor-pointer font-mono font-medium underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2"
                      >
                        {row.created_at}
                      </button>
                    </td>
                    <td className="px-3 py-2 font-mono whitespace-nowrap">
                      {row.boot} / {row.seq}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <span
                        className={cn(
                          "inline-block rounded-[2px] border px-1.5 py-0.5 text-xs font-medium",
                          row.engine_on
                            ? isGcui
                              ? "border-[#137333]/35 bg-[#E6F4EA] text-[#137333]"
                              : "border-emerald/40 bg-emerald/15 text-emerald"
                            : isGcui
                              ? "border-[var(--gc-border)] bg-[var(--gc-surface-alt)] text-[var(--gc-ink-secondary)]"
                              : "border-hairline bg-secondary/50 text-muted-foreground",
                        )}
                      >
                        {row.engine_on ? "Mesin Hidup" : "Standby"}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <span
                          className={cn(
                            "font-mono font-semibold",
                            row.is_anomaly ? (isGcui ? "text-[#C5221F]" : "text-crimson") : "",
                          )}
                        >
                          {formatMetricValue(row.value, metric.decimals)}
                        </span>
                        {row.is_anomaly && (
                          <span
                            className={cn(
                              "rounded-[2px] border px-1 py-0.5 text-xs font-semibold",
                              isGcui
                                ? "border-[#C5221F]/40 bg-[#FCE8E6] text-[#B31412]"
                                : "border-crimson/50 bg-crimson/15 text-crimson",
                            )}
                          >
                            Anomali
                          </span>
                        )}
                      </div>
                    </td>
                    <td
                      className={cn(
                        "px-3 py-2 text-right font-mono whitespace-nowrap",
                        deltaPos
                          ? isGcui
                            ? "text-[#137333]"
                            : "text-emerald"
                          : deltaNeg
                            ? isGcui
                              ? "text-[#B06000]"
                              : "text-amber"
                            : "opacity-65",
                      )}
                    >
                      {formatMetricDelta(row.delta, metric.decimals)}
                    </td>
                    {compare && (
                      <td className="px-3 py-2 text-right font-mono whitespace-nowrap">
                        {formatMetricValue(row.compare_value, compare.decimals)}
                      </td>
                    )}
                    <td className="px-3 py-2 whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <span
                          className={cn(
                            "rounded-[2px] border px-1.5 py-0.5 text-xs font-medium",
                            row.can_ok
                              ? isGcui
                                ? "border-[var(--gc-border)] text-[var(--gc-ink-secondary)]"
                                : "border-hairline text-muted-foreground"
                              : isGcui
                                ? "border-[#C5221F]/40 bg-[#FCE8E6] text-[#B31412]"
                                : "border-crimson/50 bg-crimson/15 text-crimson",
                          )}
                        >
                          {row.can_ok ? "CAN OK" : "CAN ERR"}
                        </span>
                        {hasDtc && (
                          <span
                            className={cn(
                              "rounded-[2px] border px-1.5 py-0.5 font-mono text-xs font-semibold",
                              isGcui
                                ? "border-[#B06000]/40 bg-[#FEF7E0] text-[#7A4200]"
                                : "border-amber/50 bg-amber/15 text-amber",
                            )}
                          >
                            {row.mil_on ? "MIL" : ""}
                            {row.mil_on && row.dtc_cnt > 0 ? " " : ""}
                            {row.dtc !== "NONE" && row.dtc !== "" ? row.dtc : `DTC:${row.dtc_cnt}`}
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2.5 text-xs border-current/10">
        <span className="tabular-nums opacity-80">
          Halaman {logs.current_page} dari {logs.last_page} (Total {logs.total} rekaman)
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={logs.current_page <= 1}
            onClick={() => onChangeLogQuery({ page: logs.current_page - 1 })}
            className={cn(
              controlClass,
              "inline-flex cursor-pointer items-center gap-1 disabled:cursor-not-allowed disabled:opacity-50",
            )}
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sebelumnya</span>
          </button>
          <button
            type="button"
            disabled={logs.current_page >= logs.last_page}
            onClick={() => onChangeLogQuery({ page: logs.current_page + 1 })}
            className={cn(
              controlClass,
              "inline-flex cursor-pointer items-center gap-1 disabled:cursor-not-allowed disabled:opacity-50",
            )}
          >
            <span>Berikutnya</span>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
}
