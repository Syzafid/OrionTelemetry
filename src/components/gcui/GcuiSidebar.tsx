import { BookOpen, ChevronLeft, ChevronRight, ExternalLink, Home, Monitor } from "lucide-react";
import * as m from "motion/react-m";
import { toast } from "sonner";
import { useDashboardUi } from "@/context/dashboard-ui-store";
import { useTelemetry } from "@/context/TelemetryContext";
import { useSafeNavigate } from "@/hooks/useSafeNavigate";
import { buildCrossUiSwitchPath, getDashboardUiMeta } from "@/lib/dashboard-ui-preference";
import { SPRING_PILL, SPRING_TAB } from "@/lib/motion-tokens";
import { OrionLogo } from "@/components/hmi/OrionLogo";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { GCUI_NAV_ICON_MAP } from "./gcui-nav-icons";
import { GCUI_NAV_GROUPS, type GcuiViewId } from "./gcui-types";
import type { GcuiTheme } from "./gcui-theme";
import { cn } from "@/lib/utils";

interface GcuiSidebarProps {
  gcuiTheme: GcuiTheme;
  activeView: GcuiViewId;
  onSelectView: (view: GcuiViewId) => void;
  onInspectUnit?: (unitId: string) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onMobileOpenChange: (open: boolean) => void;
  criticalCount: number;
  warmupCount: number;
  lastSyncTime: string | null;
}

function SidebarNavContent({
  scopeId,
  activeView,
  onSelectView,
  collapsed,
  criticalCount,
  warmupCount,
  onCloseMobile,
}: {
  scopeId: "desktop" | "mobile";
  activeView: GcuiViewId;
  onSelectView: (view: GcuiViewId) => void;
  collapsed: boolean;
  criticalCount: number;
  warmupCount: number;
  onCloseMobile?: () => void;
}) {
  return (
    <nav
      aria-label="Menu utama ORION Cloud Console"
      className="flex-1 overflow-y-auto gcui-scroll px-2 py-3"
    >
      {GCUI_NAV_GROUPS.map((group, idx) => (
        <div key={group.id} className={cn(idx > 0 && "mt-5")}>
          {!collapsed && (
            <p className="mb-1.5 px-3 text-xs font-medium text-[var(--gc-ink-muted)]">
              {group.label}
            </p>
          )}
          <ul className="space-y-1">
            {group.items.map((item) => {
              const Icon = GCUI_NAV_ICON_MAP[item.id];
              const isActive = activeView === item.id;
              const badgeCount =
                item.id === "fleet" ? criticalCount : item.id === "warmup" ? warmupCount : 0;

              const buttonEl = (
                <button
                  type="button"
                  onClick={() => {
                    onSelectView(item.id);
                    onCloseMobile?.();
                  }}
                  aria-label={collapsed ? item.label : undefined}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "gcui-focus group relative flex min-h-[44px] w-full items-center rounded-[6px] px-3 py-2 text-sm font-medium transition-[color,background-color,transform] duration-150 active:scale-[0.985] lg:min-h-[36px]",
                    collapsed ? "justify-center px-2" : "justify-between gap-2.5",
                    isActive
                      ? "text-[var(--gc-active-fg)]"
                      : "text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)] hover:text-[var(--gc-ink)]",
                  )}
                >
                  {isActive && (
                    <m.span
                      layoutId={`gcui-sidebar-pill-${scopeId}`}
                      transition={SPRING_PILL}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-[6px] bg-[var(--gc-active-bg)]"
                    />
                  )}
                  {isActive && !collapsed && (
                    <m.span
                      layoutId={`gcui-sidebar-active-${scopeId}`}
                      transition={SPRING_TAB}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-1.5 left-0 z-10 w-1 rounded-r-sm bg-[var(--gc-primary)]"
                    />
                  )}
                  <span
                    className={cn("relative z-10 flex min-w-0 items-center", !collapsed && "gap-3")}
                  >
                    <Icon
                      className={cn(
                        "h-4 w-4 shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
                        collapsed ? "group-hover:scale-110" : "group-hover:translate-x-0.5",
                        isActive
                          ? "text-[var(--gc-active-fg)]"
                          : "text-[var(--gc-ink-muted)] group-hover:text-[var(--gc-ink)]",
                      )}
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                    {collapsed && badgeCount > 0 && (
                      <span
                        aria-hidden="true"
                        className={cn(
                          "absolute -right-1 -top-1 h-2 w-2 rounded-full ring-2 ring-[var(--gc-surface)]",
                          item.id === "fleet"
                            ? "bg-[var(--gc-badge-danger-bg)]"
                            : "bg-[var(--gc-badge-warning-bg)]",
                        )}
                      />
                    )}
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </span>

                  {!collapsed && badgeCount > 0 && (
                    <span
                      className={cn(
                        "gcui-mono relative z-10 shrink-0 text-xs font-medium",
                        item.id === "fleet"
                          ? "text-[var(--gc-danger)]"
                          : "text-[var(--gc-ink-muted)]",
                      )}
                    >
                      {badgeCount}
                    </span>
                  )}
                </button>
              );

              if (collapsed) {
                return (
                  <li key={item.id}>
                    <Tooltip>
                      <TooltipTrigger asChild>{buttonEl}</TooltipTrigger>
                      <TooltipContent
                        side="right"
                        className="border border-[var(--gc-tooltip-border)] bg-[var(--gc-tooltip-bg)] px-2.5 py-1.5 text-xs text-[var(--gc-tooltip-ink)] shadow-md"
                      >
                        {item.label}
                        {badgeCount > 0 ? ` (${badgeCount})` : ""}
                      </TooltipContent>
                    </Tooltip>
                  </li>
                );
              }

              return <li key={item.id}>{buttonEl}</li>;
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function GcuiSidebar({
  gcuiTheme,
  activeView,
  onSelectView,
  onInspectUnit,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onMobileOpenChange,
  criticalCount,
  warmupCount,
  lastSyncTime,
}: GcuiSidebarProps) {
  const { selected, dataSource, setDataSource, apiUrl, fleetScale, setFleetScale } = useTelemetry();
  const { primaryUi, isSaving: isSavingUi, setPrimaryUi } = useDashboardUi();
  const { createLinkClickHandler } = useSafeNavigate();

  const classicSwitchHref = buildCrossUiSwitchPath("classic", {
    unitId: selected.unit_id,
    gcuiView: activeView,
    dataSource,
    fleetScale,
  });
  const alternateUi = primaryUi === "gcui" ? "classic" : "gcui";
  const alternateMeta = getDashboardUiMeta(alternateUi);
  const primaryMeta = getDashboardUiMeta(primaryUi);

  return (
    <>
      {/* Desktop Left Navigation Rail (256px expanded, 64px collapsed on strict 4px grid) */}
      <aside
        aria-label="Navigasi samping konsol"
        className={cn(
          "gcui-no-print hidden shrink-0 flex-col border-r border-[var(--gc-border)] bg-[var(--gc-surface)] transition-[width] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] lg:flex",
          collapsed ? "w-16" : "w-64",
        )}
      >
        <SidebarNavContent
          scopeId="desktop"
          activeView={activeView}
          onSelectView={onSelectView}
          collapsed={collapsed}
          criticalCount={criticalCount}
          warmupCount={warmupCount}
        />

        <div className="space-y-1.5 border-t border-[var(--gc-border)] p-2">
          {!collapsed && (
            <button
              type="button"
              onClick={() => onInspectUnit?.(selected.unit_id)}
              aria-label={`Inspeksi unit aktif ${selected.unit_id}`}
              className="gcui-focus mb-1 w-full rounded-[4px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)]/60 px-2.5 py-2 text-left text-xs transition-colors hover:bg-[var(--gc-hover)]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-medium text-[var(--gc-ink)]">
                  Bay {selected.bay}
                </span>
                <span className="gcui-mono shrink-0 font-medium text-[var(--gc-ink)]">
                  {selected.telemetry.v_bat.toFixed(2)} V
                </span>
              </div>
              <p className="mt-0.5 truncate text-[var(--gc-ink-secondary)]">
                {selected.model} {selected.trim}
              </p>
              <p className="mt-0.5 gcui-mono truncate text-[var(--gc-ink-muted)]">
                {lastSyncTime ? `Sinkronisasi ${lastSyncTime}` : "Siap dipantau"}
              </p>
            </button>
          )}
          {collapsed ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <a
                  href="/docs/"
                  aria-label="Buka Dokumentasi Teknis"
                  className="gcui-focus flex min-h-[36px] w-full items-center justify-center rounded-[4px] px-2 text-xs font-medium text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)] hover:text-[var(--gc-ink)]"
                >
                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                </a>
              </TooltipTrigger>
              <TooltipContent
                side="right"
                className="border border-[var(--gc-tooltip-border)] bg-[var(--gc-tooltip-bg)] px-2.5 py-1.5 text-xs text-[var(--gc-tooltip-ink)] shadow-md"
              >
                Dokumentasi (/docs/)
              </TooltipContent>
            </Tooltip>
          ) : (
            <a
              href="/docs/"
              className="gcui-focus flex min-h-[36px] w-full items-center gap-2.5 rounded-[4px] px-2.5 text-xs font-medium text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)] hover:text-[var(--gc-ink)]"
            >
              <BookOpen className="h-4 w-4 text-[var(--gc-ink-muted)]" aria-hidden="true" />
              <span>Dokumentasi Teknis</span>
            </a>
          )}
          {collapsed ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <a
                  href="/"
                  onClick={createLinkClickHandler("/")}
                  aria-label="Kembali ke Beranda"
                  className="gcui-focus flex min-h-[36px] w-full items-center justify-center rounded-[4px] px-2 text-xs font-medium text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)] hover:text-[var(--gc-ink)]"
                >
                  <Home className="h-4 w-4" aria-hidden="true" />
                </a>
              </TooltipTrigger>
              <TooltipContent
                side="right"
                className="border border-[var(--gc-tooltip-border)] bg-[var(--gc-tooltip-bg)] px-2.5 py-1.5 text-xs text-[var(--gc-tooltip-ink)] shadow-md"
              >
                Beranda (/)
              </TooltipContent>
            </Tooltip>
          ) : (
            <a
              href="/"
              onClick={createLinkClickHandler("/")}
              className="gcui-focus flex min-h-[36px] w-full items-center gap-2.5 rounded-[4px] px-2.5 text-xs font-medium text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)] hover:text-[var(--gc-ink)]"
            >
              <Home className="h-4 w-4 text-[var(--gc-ink-muted)]" aria-hidden="true" />
              <span>Beranda (/)</span>
            </a>
          )}
          {collapsed ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <a
                  href="/docs/"
                  aria-label="Buka Dokumentasi Teknis"
                  className="gcui-focus flex min-h-[36px] w-full items-center justify-center rounded-[4px] px-2 text-xs font-medium text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)] hover:text-[var(--gc-ink)]"
                >
                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                </a>
              </TooltipTrigger>
              <TooltipContent
                side="right"
                className="border border-[var(--gc-tooltip-border)] bg-[var(--gc-tooltip-bg)] px-2.5 py-1.5 text-xs text-[var(--gc-tooltip-ink)] shadow-md"
              >
                Dokumentasi (/docs/)
              </TooltipContent>
            </Tooltip>
          ) : (
            <a
              href="/docs/"
              className="gcui-focus flex min-h-[36px] w-full items-center gap-2.5 rounded-[4px] px-2.5 text-xs font-medium text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)] hover:text-[var(--gc-ink)]"
            >
              <BookOpen className="h-4 w-4 text-[var(--gc-ink-muted)]" aria-hidden="true" />
              <span>Dokumentasi Teknis</span>
            </a>
          )}
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? "Perluas sidebar" : "Ciutkan sidebar"}
            className="gcui-focus flex min-h-[36px] w-full items-center justify-center gap-2 rounded-[4px] px-2 text-xs font-medium text-[var(--gc-ink-muted)] hover:bg-[var(--gc-hover)] hover:text-[var(--gc-ink)]"
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            ) : (
              <>
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                <span>Ciutkan panel</span>
              </>
            )}
          </button>
        </div>
      </aside>

      {/* Mobile / Tablet Slide-Over Drawer */}
      <Sheet open={mobileOpen} onOpenChange={onMobileOpenChange}>
        <SheetContent
          side="left"
          data-gcui-theme={gcuiTheme}
          className="gcui-portal flex w-[280px] flex-col border-r border-[var(--gc-border)] bg-[var(--gc-surface)] p-0 text-[var(--gc-ink)]"
        >
          <SheetHeader className="border-b border-[var(--gc-border)] px-4 py-3 text-left">
            <div className="flex items-center gap-2.5">
              <OrionLogo
                variant="emblem"
                theme={gcuiTheme}
                mode="svg"
                className="h-7 w-7 shrink-0"
              />
              <div className="min-w-0">
                <SheetTitle className="text-sm font-semibold text-[var(--gc-ink)]">
                  ORION Cloud Console
                </SheetTitle>
                <SheetDescription className="text-xs text-[var(--gc-ink-muted)]">
                  Dipo Stock Yard · Mitsubishi
                </SheetDescription>
              </div>
            </div>
          </SheetHeader>

          <SidebarNavContent
            scopeId="mobile"
            activeView={activeView}
            onSelectView={onSelectView}
            collapsed={false}
            criticalCount={criticalCount}
            warmupCount={warmupCount}
            onCloseMobile={() => onMobileOpenChange(false)}
          />

          <div className="space-y-3 border-t border-[var(--gc-border)] p-3">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-[var(--gc-ink-muted)]">Sumber Data</p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setDataSource("LIVE_API")}
                  className={cn(
                    "gcui-focus min-h-[44px] rounded-[4px] border px-2 text-xs font-medium",
                    dataSource === "LIVE_API"
                      ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
                      : "border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)]",
                  )}
                >
                  Live API
                </button>
                <button
                  type="button"
                  onClick={() => setDataSource("SIMULATOR")}
                  className={cn(
                    "gcui-focus min-h-[44px] rounded-[4px] border px-2 text-xs font-medium",
                    dataSource === "SIMULATOR"
                      ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
                      : "border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)]",
                  )}
                >
                  Simulator ({fleetScale})
                </button>
              </div>
              {dataSource === "SIMULATOR" && (
                <div className="grid grid-cols-2 gap-2">
                  {([3, 12] as const).map((scale) => (
                    <button
                      key={scale}
                      type="button"
                      onClick={() => setFleetScale(scale)}
                      className={cn(
                        "gcui-focus min-h-[44px] rounded-[4px] border px-2 text-xs font-medium",
                        fleetScale === scale
                          ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
                          : "border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)]",
                      )}
                    >
                      {scale} Unit
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2 border-t border-[var(--gc-border)] pt-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--gc-ink-muted)]">UI Utama:</span>
                <span className="font-medium text-[var(--gc-ink)]">{primaryMeta.shortLabel}</span>
              </div>
              <button
                type="button"
                disabled={isSavingUi}
                onClick={async () => {
                  const res = await setPrimaryUi(alternateUi, {
                    ...(dataSource === "LIVE_API" ? { apiUrl } : {}),
                    updatedBy: "GCUI Mobile Drawer",
                  });
                  if (res.syncedGlobal) {
                    toast.success(`${alternateMeta.label} ditetapkan sebagai UI utama global.`);
                  } else {
                    toast.info(res.message);
                  }
                }}
                className="gcui-focus gcui-btn-secondary flex min-h-[44px] w-full items-center justify-between rounded-[4px] px-3 text-xs font-medium"
              >
                <span className="flex items-center gap-2">
                  <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Jadikan {alternateMeta.shortLabel} Utama</span>
                </span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2">
              <a
                href={classicSwitchHref}
                onClick={createLinkClickHandler(classicSwitchHref, () => onMobileOpenChange(false))}
                className="gcui-focus gcui-btn-secondary flex min-h-[44px] w-full items-center justify-between rounded-[4px] px-3 text-xs font-medium"
              >
                <span>Buka HMI Klasik</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
              <a
                href="/docs/"
                onClick={() => onMobileOpenChange(false)}
                className="gcui-focus gcui-btn-secondary flex min-h-[44px] w-full items-center justify-between rounded-[4px] px-3 text-xs font-medium"
              >
                <span>Dokumentasi Teknis (/docs/)</span>
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
              <a
                href="/"
                onClick={createLinkClickHandler("/", () => onMobileOpenChange(false))}
                className="gcui-focus gcui-btn-secondary flex min-h-[44px] w-full items-center justify-between rounded-[4px] px-3 text-xs font-medium"
              >
                <span>Beranda Utama (/)</span>
                <Home className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
