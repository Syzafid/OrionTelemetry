import { Flame, LayoutDashboard, Menu, Server } from "lucide-react";
import * as m from "motion/react-m";
import { SPRING_PILL, SPRING_TAB } from "@/lib/motion-tokens";
import type { GcuiViewId } from "./gcui-types";
import { cn } from "@/lib/utils";

interface GcuiMobileBottomNavProps {
  activeView: GcuiViewId;
  onSelectView: (view: GcuiViewId) => void;
  onOpenMenu: () => void;
  criticalCount: number;
  warmupCount: number;
}

export function GcuiMobileBottomNav({
  activeView,
  onSelectView,
  onOpenMenu,
  criticalCount,
  warmupCount,
}: GcuiMobileBottomNavProps) {
  const items: Array<{
    id: "overview" | "fleet" | "warmup";
    label: string;
    icon: typeof LayoutDashboard;
    badge: number;
    badgeTone: "danger" | "warning";
  }> = [
    {
      id: "overview",
      label: "Ringkasan",
      icon: LayoutDashboard,
      badge: 0,
      badgeTone: "warning",
    },
    {
      id: "fleet",
      label: "Armada",
      icon: Server,
      badge: criticalCount,
      badgeTone: "danger",
    },
    {
      id: "warmup",
      label: "Pemanasan",
      icon: Flame,
      badge: warmupCount,
      badgeTone: "warning",
    },
  ];

  return (
    <nav
      aria-label="Navigasi cepat mobile"
      className="gcui-no-print fixed inset-x-0 bottom-0 z-30 grid min-h-16 grid-cols-4 border-t border-[var(--gc-border)] bg-[var(--gc-surface)] pb-[env(safe-area-inset-bottom,0px)] lg:hidden"
    >
      {items.map((item) => {
        const Icon = item.icon;
        const isActive = activeView === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelectView(item.id)}
            aria-current={isActive ? "page" : undefined}
            className={cn(
              "gcui-focus relative flex min-h-[44px] flex-col items-center justify-center gap-1 px-1 text-xs font-medium transition-[color,transform] duration-150 active:scale-95",
              isActive
                ? "text-[var(--gc-active-fg)]"
                : "text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]",
            )}
          >
            {isActive && (
              <m.span
                layoutId="gcui-mobile-nav-pill"
                transition={SPRING_PILL}
                aria-hidden="true"
                className="pointer-events-none absolute inset-1.5 rounded-[8px] bg-[var(--gc-active-bg)]"
              />
            )}
            {isActive && (
              <m.span
                layoutId="gcui-mobile-nav-active"
                transition={SPRING_TAB}
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-3 top-0 z-10 h-[2px] rounded-b-full bg-[var(--gc-primary)]"
              />
            )}
            <span className="relative z-10 inline-flex">
              <Icon
                className={cn(
                  "h-5 w-5 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
                  isActive && "scale-105",
                )}
                strokeWidth={1.5}
                aria-hidden="true"
              />
              {item.badge > 0 && (
                <span
                  className={cn(
                    "gcui-mono absolute -right-3 -top-2 inline-flex min-w-[18px] items-center justify-center rounded-full px-1 text-xs font-medium leading-[18px]",
                    item.badgeTone === "danger"
                      ? "bg-[var(--gc-badge-danger-bg)] text-[var(--gc-badge-ink)]"
                      : "bg-[var(--gc-badge-warning-bg)] text-[var(--gc-badge-ink)]",
                  )}
                >
                  {item.badge}
                </span>
              )}
            </span>
            <span className="relative z-10">{item.label}</span>
          </button>
        );
      })}

      <button
        type="button"
        onClick={onOpenMenu}
        className="gcui-focus orion-press flex min-h-[44px] flex-col items-center justify-center gap-1 px-1 text-xs font-medium text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]"
      >
        <Menu className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
        <span>Menu</span>
      </button>
    </nav>
  );
}
