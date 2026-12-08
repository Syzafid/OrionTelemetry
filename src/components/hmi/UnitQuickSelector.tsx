import { useMemo, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { VehicleUnit } from "@/data/mockTelemetry";
import { computeZoneCounts, extractBayZone } from "@/lib/pagination";
import { cn } from "@/lib/utils";

export interface UnitQuickSelectorProps {
  units: readonly VehicleUnit[];
  selectedId: string;
  onSelect: (unitId: string) => void;
  renderPillContent: (unit: VehicleUnit, isSelected: boolean) => ReactNode;
  getPillClassName?: (unit: VehicleUnit, isSelected: boolean) => string;
  getOptionLabel: (unit: VehicleUnit) => string;
  label?: string;
  largeFleetThreshold?: number;
  emptyContent?: ReactNode;
  guideTarget?: string;
  ariaLabel?: string;
  className?: string;
}

export function UnitQuickSelector({
  units,
  selectedId,
  onSelect,
  renderPillContent,
  getPillClassName,
  getOptionLabel,
  label,
  largeFleetThreshold = 12,
  emptyContent,
  guideTarget,
  ariaLabel = "Pilih unit kendaraan",
  className,
}: UnitQuickSelectorProps) {
  const [zoneFilter, setZoneFilter] = useState<string>("ALL");

  const zoneCounts = useMemo(() => computeZoneCounts(units), [units]);

  const effectiveZone = useMemo(() => {
    if (zoneFilter === "ALL") return "ALL";
    return zoneCounts.some((z) => z.zone === zoneFilter) ? zoneFilter : "ALL";
  }, [zoneFilter, zoneCounts]);

  const zoneUnits = useMemo(() => {
    if (effectiveZone === "ALL") return units;
    return units.filter((u) => extractBayZone(u.bay) === effectiveZone);
  }, [units, effectiveZone]);

  if (units.length === 0) {
    return emptyContent ? <>{emptyContent}</> : null;
  }

  if (units.length <= largeFleetThreshold) {
    return (
      <div
        data-guide-target={guideTarget}
        className={cn(
          "scrollbar-none flex items-center gap-1.5 overflow-x-auto py-0.5 min-w-0",
          className,
        )}
      >
        {label && <span className="label-hmi mr-1 shrink-0 text-[11px]">{label}</span>}
        {units.map((u) => {
          const isSelected = u.unit_id === selectedId;
          return (
            <button
              key={u.unit_id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onSelect(u.unit_id)}
              className={cn(
                "num inline-flex min-h-[44px] md:min-h-[34px] shrink-0 cursor-pointer items-center gap-1.5 rounded-[4px] border px-2.5 py-1 text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                getPillClassName
                  ? getPillClassName(u, isSelected)
                  : isSelected
                    ? "border-foreground/70 bg-foreground/10 font-semibold text-foreground"
                    : "border-input bg-background/50 text-muted-foreground hover:border-muted-foreground hover:text-foreground",
              )}
            >
              {renderPillContent(u, isSelected)}
            </button>
          );
        })}
      </div>
    );
  }

  const activeIdx = zoneUnits.findIndex((u) => u.unit_id === selectedId);
  const currentIdx = activeIdx >= 0 ? activeIdx : 0;
  const currentUnit = zoneUnits[currentIdx] ?? units[0]!;

  const handleZoneChange = (nextZone: string) => {
    setZoneFilter(nextZone);
    const nextList =
      nextZone === "ALL" ? units : units.filter((u) => extractBayZone(u.bay) === nextZone);
    if (nextList.length > 0 && !nextList.some((u) => u.unit_id === selectedId)) {
      onSelect(nextList[0]!.unit_id);
    }
  };

  return (
    <div
      data-guide-target={guideTarget}
      className={cn("flex flex-wrap items-center justify-between gap-2 min-w-0", className)}
    >
      <div className="scrollbar-none flex items-center gap-1 overflow-x-auto max-w-full">
        {label && <span className="label-hmi mr-1 shrink-0 text-[11px]">{label}</span>}
        {zoneCounts.length > 1 && (
          <>
            <button
              type="button"
              aria-pressed={effectiveZone === "ALL"}
              onClick={() => handleZoneChange("ALL")}
              className={cn(
                "num inline-flex min-h-[44px] md:min-h-[32px] shrink-0 cursor-pointer items-center rounded-[4px] border px-2 py-1 text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                effectiveZone === "ALL"
                  ? "border-foreground/70 bg-foreground/10 font-semibold text-foreground"
                  : "border-input bg-background/50 text-muted-foreground hover:border-foreground/50 hover:text-foreground",
              )}
            >
              Semua ({units.length})
            </button>
            {zoneCounts.map((z) => (
              <button
                key={z.zone}
                type="button"
                aria-pressed={effectiveZone === z.zone}
                onClick={() => handleZoneChange(z.zone)}
                className={cn(
                  "num inline-flex min-h-[44px] md:min-h-[32px] shrink-0 cursor-pointer items-center rounded-[4px] border px-2 py-1 text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  effectiveZone === z.zone
                    ? "border-foreground/70 bg-foreground/10 font-semibold text-foreground"
                    : "border-input bg-background/50 text-muted-foreground hover:border-foreground/50 hover:text-foreground",
                )}
              >
                Zona {z.zone} ({z.count})
              </button>
            ))}
          </>
        )}
      </div>

      <div className="flex items-center gap-1.5 min-w-0 flex-1 sm:flex-initial sm:justify-end">
        <select
          value={currentUnit.unit_id}
          onChange={(e) => onSelect(e.target.value)}
          aria-label={ariaLabel}
          className="min-h-[44px] md:min-h-[32px] min-w-[180px] flex-1 sm:flex-initial sm:max-w-[280px] cursor-pointer rounded-[4px] border border-input bg-background px-2.5 py-1 num text-[11px] font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {zoneUnits.map((u) => (
            <option key={u.unit_id} value={u.unit_id}>
              {getOptionLabel(u)}
            </option>
          ))}
        </select>

        <button
          type="button"
          aria-label="Unit sebelumnya"
          disabled={zoneUnits.length <= 1 || currentIdx <= 0}
          onClick={() => {
            const prev = zoneUnits[currentIdx - 1];
            if (prev) onSelect(prev.unit_id);
          }}
          className="inline-flex min-h-[44px] min-w-[44px] md:min-h-[32px] md:min-w-[32px] shrink-0 cursor-pointer items-center justify-center rounded-[4px] border border-input bg-secondary/50 text-foreground transition-colors hover:border-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronLeft size={14} strokeWidth={1.6} aria-hidden="true" />
        </button>
        <span className="num shrink-0 text-[11px] text-muted-foreground">
          {currentIdx + 1}/{zoneUnits.length}
        </span>
        <button
          type="button"
          aria-label="Unit berikutnya"
          disabled={zoneUnits.length <= 1 || currentIdx >= zoneUnits.length - 1}
          onClick={() => {
            const next = zoneUnits[currentIdx + 1];
            if (next) onSelect(next.unit_id);
          }}
          className="inline-flex min-h-[44px] min-w-[44px] md:min-h-[32px] md:min-w-[32px] shrink-0 cursor-pointer items-center justify-center rounded-[4px] border border-input bg-secondary/50 text-foreground transition-colors hover:border-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronRight size={14} strokeWidth={1.6} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
