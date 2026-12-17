import { Flame, LayoutDashboard, Menu, Server } from "lucide-react";
import * as m from "motion/react-m";
import { SPRING_LAYOUT } from "@/lib/motion-tokens";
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
      className="gcui-no-print fixed inset-x-0 bottom-0 z-30 grid h-16 grid-cols-4 border-t border-[var(--gc-border)] bg-[var(--gc-surface)] lg:hidden"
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
              "gcui-focus relative flex min-h-[44px] flex-col items-center justify-center gap-1 px-1 text-xs font-medium transition-colors",
              isActive
                ? "bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
                : "text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]",
            )}
          >
            {isActive && (
              <m.span
                layoutId="gcui-mobile-nav-active"
                transition={SPRING_LAYOUT}
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-3 top-0 h-[2px] rounded-b-full bg-[var(--gc-primary)]"
              />
            )}
            <span className="relative inline-flex">
              <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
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
            <span>{item.label}</span>
          </button>
        );
      })}

      <button
        type="button"
        onClick={onOpenMenu}
        className="gcui-focus flex min-h-[44px] flex-col items-center justify-center gap-1 px-1 text-xs font-medium text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]"
      >
        <Menu className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
        <span>Menu</span>
      </button>
    </nav>
  );
}
