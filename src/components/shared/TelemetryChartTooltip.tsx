import { formatWibClock } from "@/lib/chart-time-series";
import { cn } from "@/lib/utils";

export interface TelemetryTooltipEntry {
  name?: string | number | undefined;
  value?: number | string | null | undefined;
  dataKey?: string | number | undefined;
  color?: string | undefined;
  stroke?: string | undefined;
  payload?: { tooltipTime?: string; t?: string; ts?: number } | undefined;
}

export interface TelemetryChartTooltipProps {
  active?: boolean | undefined;
  label?: string | number | undefined;
  payload?: ReadonlyArray<TelemetryTooltipEntry> | undefined;
  variant?: "gcui" | "classic" | undefined;
  critV?: number | undefined;
  altVerifyV?: number | undefined;
  labelPrefix?: string | undefined;
  valueFormatter?: ((dataKey: string, val: number) => string) | undefined;
}

function defaultFormatMetricValue(key: string, val: number): string {
  if (key === "v") return `${val.toFixed(2)} V`;
  if (key === "rpm") return `${Math.round(val)} RPM`;
  if (key === "temp" || key === "rtcTemp" || key === "temp_c") {
    return `${val.toFixed(1)} °C`;
  }
  return val.toFixed(2);
}

/**
 * Shared decision-oriented Recharts tooltip for both Google Cloud Console UI and Classic HMI.
 * Formats tabular figures consistently and computes signed voltage margin against `critV`.
 */
export function TelemetryChartTooltip({
  active,
  label,
  payload,
  variant = "gcui",
  critV,
  altVerifyV,
  labelPrefix = "Pukul",
  valueFormatter = defaultFormatMetricValue,
}: TelemetryChartTooltipProps) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }

  const validItems = payload.filter(
    (item) => typeof item.value === "number" && Number.isFinite(item.value),
  );
  if (validItems.length === 0) {
    return null;
  }

  const voltageItem = validItems.find((item) => String(item.dataKey ?? "") === "v");
  const voltageVal = typeof voltageItem?.value === "number" ? voltageItem.value : null;
  const rawPayload = validItems[0]?.payload;
  let resolvedLabelText = "";
  if (typeof rawPayload?.tooltipTime === "string" && rawPayload.tooltipTime.trim() !== "") {
    resolvedLabelText = rawPayload.tooltipTime.trim();
  } else if (typeof label === "number" && Number.isFinite(label) && label > 1_000_000_000) {
    resolvedLabelText = `${formatWibClock(label, { showSeconds: true })} WIB`;
  } else if (typeof rawPayload?.t === "string" && rawPayload.t.trim() !== "") {
    resolvedLabelText = rawPayload.t.trim();
  } else if (label !== undefined && label !== null) {
    resolvedLabelText = String(label).trim();
  }
  const headerText = resolvedLabelText
    ? labelPrefix
      ? `${labelPrefix} ${resolvedLabelText}`
      : resolvedLabelText
    : "Pembacaan Sampel";

  const isGcui = variant === "gcui";
  const hasCrit = typeof critV === "number" && Number.isFinite(critV) && voltageVal !== null;
  const deltaV = hasCrit ? voltageVal - critV : 0;
  const isCharging =
    typeof altVerifyV === "number" &&
    Number.isFinite(altVerifyV) &&
    voltageVal !== null &&
    voltageVal >= altVerifyV;

  return (
    <div
      className={cn(
        "min-w-[180px] rounded-[6px] border px-3 py-2 text-xs",
        isGcui
          ? "border-[var(--gc-border)] bg-[var(--gc-surface)] text-[var(--gc-ink)] shadow-[var(--gc-shadow-md)]"
          : "border-hairline bg-card text-foreground",
      )}
    >
      <p
        className={cn(
          "border-b pb-1 font-mono text-xs tabular-nums",
          isGcui
            ? "border-[var(--gc-border)] text-[var(--gc-ink-muted)]"
            : "border-hairline text-muted-foreground",
        )}
      >
        {headerText}
      </p>

      <div className="mt-1.5 space-y-1">
        {validItems.map((entry, idx) => {
          const key = String(entry.dataKey ?? idx);
          const numVal = Number(entry.value);
          const color =
            entry.color || entry.stroke || (isGcui ? "var(--gc-primary)" : "var(--emerald)");
          const labelName =
            entry.name !== undefined && entry.name !== null
              ? String(entry.name)
              : key === "v"
                ? "Tegangan Aki"
                : key === "rpm"
                  ? "Putaran Mesin"
                  : key;

          return (
            <div key={key} className="flex items-center justify-between gap-4">
              <span
                className={cn(
                  "flex items-center gap-1.5",
                  isGcui ? "text-[var(--gc-ink-secondary)]" : "text-muted-foreground",
                )}
              >
                <span
                  aria-hidden="true"
                  className="inline-block h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: color }}
                />
                <span>{labelName}</span>
              </span>
              <span className="font-mono font-medium tabular-nums">
                {valueFormatter(key, numVal)}
              </span>
            </div>
          );
        })}
      </div>

      {hasCrit && (
        <p
          className={cn(
            "mt-1.5 border-t pt-1 font-mono text-xs font-medium tabular-nums",
            isGcui ? "border-[var(--gc-border)]" : "border-hairline",
            isCharging
              ? isGcui
                ? "text-[var(--gc-success)]"
                : "text-emerald"
              : deltaV < 0
                ? isGcui
                  ? "text-[var(--gc-danger)]"
                  : "text-crimson"
                : deltaV < 0.35
                  ? isGcui
                    ? "text-[var(--gc-warning)]"
                    : "text-amber"
                  : isGcui
                    ? "text-[var(--gc-success)]"
                    : "text-emerald",
          )}
        >
          {isCharging
            ? `Pengisian aktif (>= ${altVerifyV!.toFixed(2)} V)`
            : deltaV < 0
              ? `${deltaV.toFixed(2)} V di bawah ambang ${critV!.toFixed(2)} V`
              : `+${deltaV.toFixed(2)} V di atas ambang ${critV!.toFixed(2)} V`}
        </p>
      )}
    </div>
  );
}
