import {
  Activity,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Flame,
  LayoutDashboard,
  MapPin,
  Server,
  SlidersHorizontal,
  Stethoscope,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { GCUI_NAV_GROUPS, type GcuiViewId } from "./gcui-types";
import type { GcuiTheme } from "./gcui-theme";
import { cn } from "@/lib/utils";

const NAV_ICON_MAP: Record<GcuiViewId, typeof LayoutDashboard> = {
  overview: LayoutDashboard,
  fleet: Server,
  monitoring: Activity,
  warmup: Flame,
  diagnostics: Stethoscope,
  presence: MapPin,
  config: SlidersHorizontal,
};

interface GcuiSidebarProps {
  gcuiTheme: GcuiTheme;
  activeView: GcuiViewId;
  onSelectView: (view: GcuiViewId) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onMobileOpenChange: (open: boolean) => void;
  criticalCount: number;
  warmupCount: number;
  lastSyncTime: string | null;
}

function SidebarNavContent({
  activeView,
  onSelectView,
  collapsed,
  criticalCount,
  warmupCount,
  onCloseMobile,
}: {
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
            <p className="mb-1.5 px-3 text-[11px] font-medium text-[var(--gc-ink-muted)]">
              {group.label}
            </p>
          )}
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const Icon = NAV_ICON_MAP[item.id];
              const isActive = activeView === item.id;
              const badgeCount =
                item.id === "fleet" ? criticalCount : item.id === "warmup" ? warmupCount : 0;

              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectView(item.id);
                      onCloseMobile?.();
                    }}
                    title={collapsed ? item.label : undefined}
                    aria-current={isActive ? "page" : undefined}
                    className={cn(
                      "gcui-focus group relative flex min-h-[38px] w-full items-center rounded-[4px] px-2.5 py-2 text-[13px] font-medium transition-colors",
                      collapsed ? "justify-center" : "justify-between gap-2.5",
                      isActive
                        ? "bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
                        : "text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)] hover:text-[var(--gc-ink)]",
                    )}
                  >
                    <span className={cn("flex min-w-0 items-center", !collapsed && "gap-3")}>
                      <Icon
                        className={cn(
                          "h-[18px] w-[18px] shrink-0",
                          isActive
                            ? "text-[var(--gc-active-fg)]"
                            : "text-[var(--gc-ink-muted)] group-hover:text-[var(--gc-ink)]",
                        )}
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </span>

                    {!collapsed && badgeCount > 0 && (
                      <span
                        className={cn(
                          "gcui-mono inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-medium",
                          item.id === "fleet"
                            ? "bg-[var(--gc-danger-bg)] text-[var(--gc-danger)]"
                            : "bg-[var(--gc-warning-bg)] text-[var(--gc-warning)]",
                        )}
                      >
                        {badgeCount}
                      </span>
                    )}
                  </button>
                </li>
              );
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
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onMobileOpenChange,
  criticalCount,
  warmupCount,
  lastSyncTime,
}: GcuiSidebarProps) {
  return (
    <>
      {/* Desktop Left Navigation Rail */}
      <aside
        aria-label="Navigasi samping konsol"
        className={cn(
          "hidden shrink-0 flex-col border-r border-[var(--gc-border)] bg-[var(--gc-surface)] transition-[width] duration-200 lg:flex",
          collapsed ? "w-[60px]" : "w-[252px]",
        )}
      >
        <SidebarNavContent
          activeView={activeView}
          onSelectView={onSelectView}
          collapsed={collapsed}
          criticalCount={criticalCount}
          warmupCount={warmupCount}
        />

        <div className="border-t border-[var(--gc-border)] p-2">
          {!collapsed && (
            <div className="mb-2 px-2 text-[11px] text-[var(--gc-ink-muted)]">
              <p className="truncate font-medium text-[var(--gc-ink-secondary)]">
                Target: Mitsubishi Mirage
              </p>
              <p className="gcui-mono truncate">
                {lastSyncTime ? `Sinkronisasi ${lastSyncTime}` : "Siap dipantau"}
              </p>
            </div>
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
            <SheetTitle className="text-sm font-medium text-[var(--gc-ink)]">
              ORION Cloud Console
            </SheetTitle>
            <SheetDescription className="text-xs text-[var(--gc-ink-muted)]">
              Dipo Stock Yard · Mitsubishi
            </SheetDescription>
          </SheetHeader>

          <SidebarNavContent
            activeView={activeView}
            onSelectView={onSelectView}
            collapsed={false}
            criticalCount={criticalCount}
            warmupCount={warmupCount}
            onCloseMobile={() => onMobileOpenChange(false)}
          />

          <div className="border-t border-[var(--gc-border)] p-3">
            <a
              href="/dashboard"
              className="gcui-focus flex min-h-[44px] w-full items-center justify-between rounded-[4px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] px-3 text-xs font-medium text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]"
            >
              <span>Buka HMI Klasik (/dashboard)</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
