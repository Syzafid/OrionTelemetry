import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { VehicleUnit } from "@/data/mockTelemetry";

export type Tone = "emerald" | "crimson" | "amber" | "dim";

const toneText: Record<Tone, string> = {
  emerald: "text-emerald",
  crimson: "text-crimson",
  amber: "text-amber",
  dim: "text-dim",
};

export function Led({
  tone = "emerald",
  pulse: _pulse = false,
  className,
}: {
  tone?: Tone;
  pulse?: boolean;
  className?: string;
}) {
  return <span aria-hidden="true" className={cn("led", toneText[tone], className)} />;
}

export function Panel({
  title,
  code,
  right,
  children,
  className,
  guideTarget,
}: {
  title: string;
  code?: string;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
  guideTarget?: string;
}) {
  return (
    <section
      className={cn("hmi-panel panel relative flex min-w-0 flex-col rounded-[6px]", className)}
      aria-label={title}
      data-guide-target={guideTarget}
    >
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-hairline px-4 py-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          {code && <span className="num text-xs font-medium text-muted-foreground">{code}</span>}
          <h2 className="font-display text-sm font-medium text-foreground">{title}</h2>
        </div>
        {right}
      </header>
      <div
        role="region"
        aria-label={code ? `Area gulir modul ${code}` : "Area gulir panel"}
        className="panel-body flex-1 p-4"
        tabIndex={0}
      >
        {children}
      </div>
    </section>
  );
}

export function Stat({
  label,
  value,
  unit,
  tone = "dim",
  compact = false,
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  tone?: Tone;
  compact?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1 min-w-0">
      <span className="label-hmi">{label}</span>
      <span
        className={cn(
          "num inline-flex flex-wrap items-baseline gap-x-1 gap-y-0.5 leading-tight font-medium",
          compact ? "text-base" : "text-lg leading-none",
          tone === "dim" ? "text-foreground" : toneText[tone],
        )}
      >
        <span>{value}</span>
        {unit && (
          <span className="text-xs text-muted-foreground font-normal whitespace-nowrap">
            {unit}
          </span>
        )}
      </span>
    </div>
  );
}

export function unitTone(u: VehicleUnit, critV = 11.8): Tone {
  if (u.telemetry.crit_alert || u.telemetry.v_bat < critV || u.telemetry.dtc_cnt > 0)
    return "crimson";
  if (u.state === "DEPARTED" || !u.in_yard || u.telemetry.v_bat < 12.3) return "amber";
  return "emerald";
}

export const fmtV = (v: number) => v.toFixed(2);
