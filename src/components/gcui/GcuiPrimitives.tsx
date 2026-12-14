import type { ReactNode } from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, ChevronRight, Info, Radio } from "lucide-react";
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
          <p className="mt-0.5 text-[13px] leading-snug text-[var(--gc-ink-muted)]">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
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
  onClick,
  className,
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  deltaText: string;
  tone?: GcuiTone;
  onClick?: () => void;
  className?: string;
}) {
  const inner = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-[var(--gc-ink-muted)]">{label}</span>
        <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-full", TONE_DOT[tone])} />
      </div>
      <div className="mt-2 flex items-baseline gap-1.5">
        <span className="gcui-mono text-2xl font-medium tracking-tight text-[var(--gc-ink)]">
          {value}
        </span>
        {unit && <span className="text-xs font-medium text-[var(--gc-ink-muted)]">{unit}</span>}
      </div>
      <p className="mt-1.5 text-xs text-[var(--gc-ink-secondary)]">{deltaText}</p>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={cn(
          "gcui-card gcui-focus w-full min-h-[104px] p-4 text-left transition-colors hover:border-[var(--gc-border-strong)] hover:bg-[var(--gc-hover)]",
          className,
        )}
      >
        {inner}
      </button>
    );
  }

  return <div className={cn("gcui-card min-h-[104px] p-4", className)}>{inner}</div>;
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
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--gc-border)] px-4 py-3 sm:px-5">
          <div className="min-w-0">
            {title && (
              <h2 className="text-sm font-medium text-[var(--gc-ink)] truncate">{title}</h2>
            )}
            {subtitle && (
              <p className="mt-0.5 text-xs text-[var(--gc-ink-muted)] truncate">{subtitle}</p>
            )}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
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
      {action && <div className="shrink-0">{action}</div>}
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
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
