import { Moon, Sun } from "lucide-react";
import { useTheme } from "@/context/theme-store";
import { runViewTransition } from "@/lib/view-transition";
import { cn } from "@/lib/utils";

export interface ThemeToggleProps {
  className?: string;
  showLabel?: boolean;
  variant?: "boxed" | "ghost";
}

export function ThemeToggle({ className, showLabel = false, variant = "boxed" }: ThemeToggleProps) {
  const { theme, preference, toggleTheme } = useTheme();
  const isLight = theme === "light";
  const actionLabel = isLight ? "Aktifkan Mode Gelap" : "Aktifkan Mode Terang";
  const statusNote =
    preference === "system"
      ? `Tema: ${isLight ? "Terang" : "Gelap"} (Ikut OS)`
      : `Tema: ${isLight ? "Terang" : "Gelap"}`;

  return (
    <button
      type="button"
      onClick={() => runViewTransition(toggleTheme)}
      aria-label={actionLabel}
      aria-pressed={isLight}
      title={`${statusNote}. Klik untuk beralih`}
      className={cn(
        "flex min-h-[44px] min-w-[44px] md:min-h-[36px] md:min-w-[36px] cursor-pointer items-center justify-center gap-2 rounded-[4px] border px-2 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        variant === "ghost"
          ? "border-transparent bg-transparent"
          : "border-hairline bg-card/80 hover:border-input",
        showLabel && "px-2.5 sm:px-3",
        className,
      )}
    >
      {isLight ? (
        <Moon size={16} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
      ) : (
        <Sun size={16} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
      )}
      {showLabel && <span className="hidden lg:inline">{isLight ? "Gelap" : "Terang"}</span>}
    </button>
  );
}
