import * as m from "motion/react-m";
import { GCUI_TIME_RANGE_OPTIONS, type GcuiTimeRange } from "@/lib/chart-time-series";
import { SPRING_PILL } from "@/lib/motion-tokens";
import { cn } from "@/lib/utils";

export interface TimeRangeSelectorProps {
  value: GcuiTimeRange;
  onChange: (next: GcuiTimeRange) => void;
  layoutId: string;
  ariaLabel: string;
  variant?: "gcui" | "classic";
  options?: ReadonlyArray<{ id: GcuiTimeRange; label: string }>;
  compact?: boolean;
  className?: string;
}

/**
 * Shared spring-animated time-range pill rail for both Google Cloud Console UI and Classic HMI.
 */
export function TimeRangeSelector({
  value,
  onChange,
  layoutId,
  ariaLabel,
  variant = "gcui",
  options = GCUI_TIME_RANGE_OPTIONS,
  compact = false,
  className,
}: TimeRangeSelectorProps) {
  const isGcui = variant === "gcui";

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn(
        "inline-flex flex-wrap items-center",
        isGcui
          ? compact
            ? "rounded-[4px] border border-[var(--gc-control-border)] bg-[var(--gc-surface-alt)] p-0.5"
            : "rounded-[6px] border border-[var(--gc-control-border)] bg-[var(--gc-surface-alt)] p-0.5"
          : "rounded-[4px] border border-hairline bg-background/60 p-0.5 num text-xs",
        className,
      )}
    >
      {options.map((opt) => {
        const isActive = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            aria-pressed={isActive}
            onClick={() => onChange(opt.id)}
            className={cn(
              "relative inline-flex cursor-pointer items-center justify-center text-xs font-medium transition-transform duration-150 active:scale-[0.96]",
              isGcui
                ? cn(
                    "gcui-focus",
                    compact
                      ? "min-h-[44px] min-w-[44px] rounded-[3px] px-2 lg:min-h-[24px] lg:min-w-0 lg:px-1.5"
                      : "min-h-[44px] min-w-[44px] rounded-[4px] px-2.5 lg:min-h-[28px] lg:min-w-0 lg:px-2",
                    isActive
                      ? "text-[var(--gc-primary)]"
                      : "text-[var(--gc-ink-secondary)] hover:text-[var(--gc-ink)]",
                  )
                : cn(
                    "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                    compact
                      ? "min-h-[44px] min-w-[44px] rounded-[3px] px-2 md:min-h-[24px] md:min-w-0 md:px-1.5"
                      : "min-h-[44px] min-w-[44px] rounded-[3px] px-2 md:min-h-[26px] md:min-w-0 md:px-1.5",
                    isActive
                      ? "font-semibold text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  ),
            )}
          >
            {isActive && (
              <m.span
                layoutId={layoutId}
                transition={SPRING_PILL}
                aria-hidden="true"
                className={cn(
                  "pointer-events-none absolute inset-0",
                  isGcui
                    ? cn(
                        "bg-[var(--gc-surface)] shadow-sm",
                        compact ? "rounded-[3px]" : "rounded-[4px]",
                      )
                    : "rounded-[3px] bg-foreground/15",
                )}
              />
            )}
            <span className="relative z-10">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
