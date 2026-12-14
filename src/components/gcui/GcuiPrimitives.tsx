import { useEffect, useState, type ReactNode } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronRight,
  Info,
  Radio,
} from "lucide-react";
import { OrionLogo } from "@/components/hmi/OrionLogo";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { buildSparklinePath } from "./gcui-formatters";
import { cn } from "@/lib/utils";

export type GcuiTone = "neutral" | "info" | "success" | "warning" | "danger";

const TONE_CLASSES: Record<GcuiTone, string> = {
  neutral: "border-[var(--gc-border)] bg-[var(--gc-surface-alt)] text-[var(--gc-ink-secondary)]",
  info: "border-[var(--gc-info-border)] bg-[var(--gc-info-bg)] text-[var(--gc-info)]",
  success: "border-[var(--gc-success-border)] bg-[var(--gc-success-bg)] text-[var(--gc-success)]",
  warning: "border-[var(--gc-warning-border)] bg-[var(--gc-warning-bg)] text-[var(--gc-warning)]",
  danger: "border-[var(--gc-danger-border)] bg-[var(--gc-danger-bg)] text-[var(--gc-danger)]",
};

const TONE_DOT: Record<GcuiTone, string> = {
  neutral: "bg-[var(--gc-ink-muted)]",
  info: "bg-[var(--gc-info)]",
  success: "bg-[var(--gc-success)]",
  warning: "bg-[var(--gc-warning)]",
  danger: "bg-[var(--gc-danger)]",
};

const TONE_SOFT_ICON: Record<GcuiTone, string> = {
  neutral: "bg-[var(--gc-surface-alt)] text-[var(--gc-ink-secondary)]",
  info: "bg-[var(--gc-info-bg)] text-[var(--gc-info)]",
  success: "bg-[var(--gc-success-bg)] text-[var(--gc-success)]",
  warning: "bg-[var(--gc-warning-bg)] text-[var(--gc-warning)]",
  danger: "bg-[var(--gc-danger-bg)] text-[var(--gc-danger)]",
};

export function GcuiPageHeader({
  groupLabel,
  title,
  subtitle,
  actions,
  className,
}: {
  groupLabel: string;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "flex flex-col gap-3 border-b border-[var(--gc-border)] bg-[var(--gc-surface)] px-4 py-4 sm:px-6 lg:flex-row lg:items-center lg:justify-between",
        className,
      )}
    >
      <div className="min-w-0">
        <nav
          aria-label="Breadcrumb"
          className="mb-1 flex items-center gap-1.5 text-xs font-medium text-[var(--gc-ink-muted)]"
        >
          <span>ORION Console</span>
          <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{groupLabel}</span>
        </nav>
        <h1 className="text-xl font-medium tracking-tight text-[var(--gc-ink)]">{title}</h1>
        {subtitle && (
          <p className="mt-1 text-[13px] leading-snug text-[var(--gc-ink-muted)]">{subtitle}</p>
        )}
      </div>
      {actions && (
        <div className="gcui-no-print flex flex-wrap items-center gap-2 shrink-0">{actions}</div>
      )}
    </header>
  );
}

export function GcuiStatusPill({
  label,
  tone = "neutral",
  icon,
  mono = false,
  className,
}: {
  label: string;
  tone?: GcuiTone;
  icon?: "dot" | "check" | "warn" | "danger" | "radio" | "none";
  mono?: boolean;
  className?: string;
}) {
  const iconNode = (() => {
    switch (icon) {
      case "none":
        return null;
      case "check":
        return (
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        );
      case "warn":
        return (
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        );
      case "danger":
        return (
          <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        );
      case "radio":
        return <Radio className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />;
      case "dot":
      default:
        return (
          <span
            aria-hidden="true"
            className={cn("h-2 w-2 shrink-0 rounded-full", TONE_DOT[tone])}
          />
        );
    }
  })();

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-[4px] border px-2 py-0.5 text-xs font-medium leading-tight whitespace-nowrap",
        mono && "gcui-mono",
        TONE_CLASSES[tone],
        className,
      )}
    >
      {iconNode}
      <span>{label}</span>
    </span>
  );
}

export function GcuiKpiCard({
  label,
  value,
  unit,
  deltaText,
  tone = "neutral",
  icon,
  onClick,
  className,
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  deltaText: string;
  tone?: GcuiTone;
  icon?: ReactNode;
  onClick?: () => void;
  className?: string;
}) {
  const inner = (
    <>
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-medium text-[var(--gc-ink-muted)]">{label}</span>
        {icon ? (
          <span
            aria-hidden="true"
            className={cn(
              "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px]",
              TONE_SOFT_ICON[tone],
            )}
          >
            {icon}
          </span>
        ) : (
          <span
            aria-hidden="true"
            className={cn("mt-1 h-2 w-2 shrink-0 rounded-full", TONE_DOT[tone])}
          />
        )}
      </div>
      <div className="mt-1.5 flex items-baseline gap-1.5">
        <span className="gcui-mono text-2xl font-medium tracking-tight text-[var(--gc-ink)]">
          {value}
        </span>
        {unit && <span className="text-xs font-medium text-[var(--gc-ink-muted)]">{unit}</span>}
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <p className="text-xs text-[var(--gc-ink-secondary)]">{deltaText}</p>
        {onClick && (
          <ArrowUpRight
            className="h-3.5 w-3.5 shrink-0 text-[var(--gc-ink-muted)] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[var(--gc-primary)]"
            aria-hidden="true"
          />
        )}
      </div>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={cn(
          "gcui-card gcui-focus group w-full min-h-[112px] p-4 text-left transition-colors hover:border-[var(--gc-control-border)] hover:bg-[var(--gc-hover)]",
          className,
        )}
      >
        {inner}
      </button>
    );
  }

  return <div className={cn("gcui-card min-h-[112px] p-4", className)}>{inner}</div>;
}

export function GcuiCard({
  title,
  subtitle,
  actions,
  children,
  noPadding = false,
  className,
}: {
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
  noPadding?: boolean;
  className?: string;
}) {
  return (
    <section className={cn("gcui-card flex min-w-0 flex-col", className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--gc-border)] px-4 py-3 sm:px-5">
          <div className="min-w-0 flex-1">
            {title && <h2 className="text-sm font-medium text-[var(--gc-ink)]">{title}</h2>}
            {subtitle && (
              <p className="mt-0.5 text-xs leading-snug text-[var(--gc-ink-muted)]">{subtitle}</p>
            )}
          </div>
          {actions && (
            <div className="gcui-no-print flex flex-wrap items-center gap-2 shrink-0">
              {actions}
            </div>
          )}
        </header>
      )}
      <div className={cn("min-w-0 flex-1", !noPadding && "p-4 sm:p-5")}>{children}</div>
    </section>
  );
}

export function GcuiNoticeBanner({
  tone = "info",
  title,
  message,
  action,
  className,
}: {
  tone?: GcuiTone;
  title: string;
  message: string;
  action?: ReactNode;
  className?: string;
}) {
  const Icon =
    tone === "danger"
      ? AlertCircle
      : tone === "warning"
        ? AlertTriangle
        : tone === "success"
          ? CheckCircle2
          : Info;

  return (
    <div
      role={tone === "danger" || tone === "warning" ? "alert" : "status"}
      className={cn(
        "flex flex-col gap-2 rounded-[8px] border px-4 py-3 sm:flex-row sm:items-center sm:justify-between",
        TONE_CLASSES[tone],
        className,
      )}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <Icon className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        <div className="min-w-0 text-xs">
          <p className="font-medium">{title}</p>
          <p className="mt-0.5 opacity-95">{message}</p>
        </div>
      </div>
      {action && <div className="gcui-no-print shrink-0">{action}</div>}
    </div>
  );
}

export function GcuiEmptyState({
  title,
  description,
  icon,
  action,
}: {
  title: string;
  description: string;
  icon?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[8px] border border-dashed border-[var(--gc-border)] bg-[var(--gc-surface-alt)] px-6 py-10 text-center">
      {icon && <div className="mb-3 text-[var(--gc-ink-muted)]">{icon}</div>}
      <p className="text-sm font-medium text-[var(--gc-ink)]">{title}</p>
      <p className="mt-1 max-w-md text-xs text-[var(--gc-ink-muted)]">{description}</p>
      {action && <div className="gcui-no-print mt-4">{action}</div>}
    </div>
  );
}

export function GcuiSkeletonPage({
  variant = "overview",
}: {
  variant?: "overview" | "table" | "detail";
}) {
  return (
    <div role="status" aria-live="polite" className="space-y-5 p-4 sm:p-6">
      <span className="sr-only">Memuat halaman konsol...</span>
      <div className="space-y-2 border-b border-[var(--gc-border)] pb-4">
        <div className="gcui-shimmer h-3.5 w-40 rounded-[4px]" />
        <div className="gcui-shimmer h-6 w-64 rounded-[4px]" />
      </div>
      {variant === "table" ? (
        <div className="gcui-card overflow-hidden">
          <div className="flex flex-wrap gap-2 border-b border-[var(--gc-border)] px-4 py-3">
            <div className="gcui-shimmer h-9 w-56 rounded-[4px]" />
            <div className="gcui-shimmer h-9 w-24 rounded-full" />
            <div className="gcui-shimmer h-9 w-24 rounded-full" />
          </div>
          <div className="divide-y divide-[var(--gc-border)] p-4">
            {[0, 1, 2, 3, 4, 5].map((k) => (
              <div key={k} className="flex items-center justify-between gap-4 py-3">
                <div className="gcui-shimmer h-4 w-44 rounded-[4px]" />
                <div className="gcui-shimmer h-5 w-20 rounded-[4px]" />
                <div className="gcui-shimmer h-4 w-24 rounded-[4px]" />
              </div>
            ))}
          </div>
        </div>
      ) : variant === "detail" ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[0, 1, 2, 3, 4, 5].map((k) => (
              <div key={k} className="gcui-shimmer h-24 rounded-[8px]" />
            ))}
          </div>
          <div className="gcui-shimmer h-80 rounded-[8px]" />
        </>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((k) => (
              <div key={k} className="gcui-shimmer h-28 rounded-[8px]" />
            ))}
          </div>
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <div className="gcui-shimmer h-72 rounded-[8px] xl:col-span-8" />
            <div className="gcui-shimmer h-72 rounded-[8px] xl:col-span-4" />
          </div>
        </>
      )}
    </div>
  );
}

export function GcuiPrintHeader({ lastSyncTime }: { lastSyncTime: string | null }) {
  const [printedAt, setPrintedAt] = useState<string>("--");

  useEffect(() => {
    setPrintedAt(new Date().toLocaleString("id-ID"));
  }, []);

  return (
    <div className="hidden print:block border-b border-[#bdc1c6] px-6 py-4 text-xs text-[#202124]">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <OrionLogo variant="emblem" theme="light" mode="svg" className="h-9 w-9 shrink-0" />
          <div>
            <p className="text-base font-semibold">
              ORION Cloud Console - Laporan Kondisi Armada & Aki 12V
            </p>
            <p className="text-[#5f6368]">
              PT Dipo Internasional Pahala Otomotif · Mitsubishi Stock Yard
            </p>
          </div>
        </div>
        <div className="text-right gcui-mono">
          <p>Sinkronisasi data: {lastSyncTime ?? "Snapshot lokal"}</p>
          <p>Dicetak: {printedAt}</p>
        </div>
      </div>
    </div>
  );
}

const PROGRESS_TONE: Record<GcuiTone, string> = {
  neutral: "bg-[var(--gc-ink-muted)]",
  info: "bg-[var(--gc-primary)]",
  success: "bg-[var(--gc-success)]",
  warning: "bg-[var(--gc-warning)]",
  danger: "bg-[var(--gc-danger)]",
};

/** Compact horizontal progress indicator aligned with Google Cloud Console resource bars. */
export function GcuiProgressBar({
  value,
  max = 100,
  tone = "info",
  label,
  className,
}: {
  value: number;
  max?: number;
  tone?: GcuiTone;
  label?: string;
  className?: string;
}) {
  const safeMax = Math.max(1, max);
  const clamped = Math.min(safeMax, Math.max(0, Number.isFinite(value) ? value : 0));
  const pct = Math.round((clamped / safeMax) * 100);

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={safeMax}
      aria-valuenow={Math.round(clamped)}
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-[var(--gc-border)]", className)}
    >
      <div
        className={cn("h-full rounded-full transition-[width] duration-300", PROGRESS_TONE[tone])}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

const SPARK_STROKE: Record<GcuiTone, string> = {
  neutral: "var(--gc-ink-muted)",
  info: "var(--gc-primary)",
  success: "var(--gc-success)",
  warning: "var(--gc-warning)",
  danger: "var(--gc-danger)",
};

/** Pure inline SVG sparkline with critical threshold reference dashed line. */
export function GcuiInlineSparkline({
  series,
  critV,
  tone = "info",
  width = 76,
  height = 24,
}: {
  series: ReadonlyArray<{ v: number }>;
  critV: number;
  tone?: GcuiTone;
  width?: number;
  height?: number;
}) {
  const geom = buildSparklinePath(series, width, height, critV);
  const stroke = SPARK_STROKE[tone];

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
      className="shrink-0 overflow-visible"
    >
      <line
        x1={2}
        y1={geom.critY}
        x2={width - 2}
        y2={geom.critY}
        stroke="var(--gc-danger)"
        strokeOpacity={0.45}
        strokeWidth={1}
        strokeDasharray="2 2"
      />
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        points={geom.polyline}
      />
      <circle cx={geom.lastX} cy={geom.lastY} r={2.25} fill={stroke} />
    </svg>
  );
}

/** Accessible hover/focus info tooltip for compact technical labels. */
export function GcuiInfoTip({ label, description }: { label: string; description: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          className="gcui-focus inline-flex h-5 w-5 items-center justify-center rounded-full text-[var(--gc-ink-muted)] transition-colors hover:bg-[var(--gc-hover)] hover:text-[var(--gc-ink)]"
        >
          <Info className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </TooltipTrigger>
      <TooltipContent
        side="top"
        className="max-w-[240px] border border-[var(--gc-tooltip-border)] bg-[var(--gc-tooltip-bg)] px-3 py-2 text-xs leading-relaxed text-[var(--gc-tooltip-ink)] shadow-md"
      >
        {description}
      </TooltipContent>
    </Tooltip>
  );
}
