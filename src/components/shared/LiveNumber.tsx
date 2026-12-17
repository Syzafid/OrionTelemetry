import { useEffect, useState } from "react";
import NumberFlow from "@number-flow/react";
import { prefersReducedMotion } from "@/lib/motion-tokens";
import { cn } from "@/lib/utils";

export interface LiveNumberProps {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  useGrouping?: boolean;
  className?: string;
}

function canUseAnimatedNumberFlow(): boolean {
  if (typeof window === "undefined" || typeof customElements === "undefined") {
    return false;
  }
  if (typeof HTMLElement === "undefined" || typeof HTMLElement.prototype.animate !== "function") {
    return false;
  }
  return !prefersReducedMotion();
}

function formatLiveNumberStatic(value: number, decimals: number, useGrouping: boolean): string {
  if (!Number.isFinite(value)) return "--";
  if (useGrouping) {
    return new Intl.NumberFormat("en-US", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
      useGrouping: true,
    }).format(value);
  }
  return value.toFixed(decimals);
}

/**
 * Renders live telemetry numbers with rolling digit transitions in supported browsers,
 * while remaining deterministic in SSR, JSDOM tests, and `prefers-reduced-motion`.
 */
export function LiveNumber({
  value,
  decimals = 0,
  prefix = "",
  suffix = "",
  useGrouping = false,
  className,
}: LiveNumberProps) {
  const [animateReady, setAnimateReady] = useState(false);

  useEffect(() => {
    if (canUseAnimatedNumberFlow()) {
      setAnimateReady(true);
    }
  }, []);

  if (!animateReady || !Number.isFinite(value)) {
    return (
      <span className={cn("tabular-nums", className)}>
        {prefix}
        {formatLiveNumberStatic(value, decimals, useGrouping)}
        {suffix}
      </span>
    );
  }

  return (
    <NumberFlow
      value={value}
      locales="en-US"
      format={{
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
        useGrouping,
      }}
      prefix={prefix}
      suffix={suffix}
      transformTiming={{ duration: 320, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }}
      spinTiming={{ duration: 320, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }}
      opacityTiming={{ duration: 180, easing: "ease-out" }}
      className={cn("tabular-nums", className)}
    />
  );
}
