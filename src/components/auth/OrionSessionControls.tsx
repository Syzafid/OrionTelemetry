import { Building2, LogIn, LogOut, Shield } from "lucide-react";
import { useAuth } from "@/context/auth-store";
import type { OrionUserRole } from "@/lib/orion-auth";
import { ROLE_LABELS } from "@/lib/orion-auth";
import { cn } from "@/lib/utils";

const SHORT_ROLE_LABELS: Record<OrionUserRole, string> = {
  SUPER_ADMIN: "SUPER ADMIN",
  BRANCH_ADMIN: "ADMIN CABANG",
  SERVICE_TECH: "TEKNISI",
  YARD_STAFF: "STAF YARD",
};

function formatCompactBranchName(name: string): string {
  return name.replace(/^Mitsubishi\s+/i, "").trim() || name;
}

interface OrionBranchContextControlProps {
  variant?: "gcui" | "classic";
  onAfterBranchChange?: (() => void) | undefined;
  className?: string | undefined;
}

/**
 * Zone-1 branch context indicator/selector placed beside module title or brand.
 * Renders a compact `<select>` for SUPER_ADMIN and a static badge for branch-scoped roles.
 */
export function OrionBranchContextControl({
  variant = "gcui",
  onAfterBranchChange,
  className,
}: OrionBranchContextControlProps) {
  const { user, branches, activeBranchId, isAuthenticated, setActiveBranchId } = useAuth();

  if (!isAuthenticated || !user) return null;

  const isGcui = variant === "gcui";
  const isSuperAdmin = user.role === "SUPER_ADMIN";
  const activeBranchObj = branches.find((b) => b.id === activeBranchId) ?? user.branch ?? null;
  const fullBranchName = activeBranchObj?.name ?? activeBranchObj?.code ?? "Cabang";
  const compactBranchName = formatCompactBranchName(fullBranchName);

  if (isSuperAdmin && branches.length > 0) {
    return (
      <label className={cn("relative inline-flex min-w-0 shrink items-center", className)}>
        <Building2
          className={cn(
            "pointer-events-none absolute left-2 h-3.5 w-3.5 shrink-0",
            isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground",
          )}
          aria-hidden="true"
        />
        <select
          aria-label="Pilih cabang aktif"
          title="Pilih cabang aktif"
          value={activeBranchId !== null ? String(activeBranchId) : "ALL"}
          onChange={(e) => {
            const val = e.target.value;
            setActiveBranchId(val === "ALL" ? null : Number.parseInt(val, 10));
            onAfterBranchChange?.();
          }}
          className={cn(
            "h-9 w-full max-w-[176px] cursor-pointer truncate pl-7 pr-6 text-xs font-medium xl:max-w-[210px]",
            isGcui
              ? "gcui-focus gcui-control rounded-[2px] bg-[var(--gc-surface-alt)] text-[var(--gc-ink)]"
              : "rounded-[2px] border border-hairline bg-card text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          )}
        >
          <option value="ALL">Semua Cabang</option>
          {branches.map((b) => (
            <option key={b.id} value={String(b.id)}>
              {formatCompactBranchName(b.name)} ({b.code})
            </option>
          ))}
        </select>
      </label>
    );
  }

  return (
    <span
      data-testid="branch-static-badge"
      title={`Cabang aktif: ${fullBranchName}`}
      className={cn(
        "inline-flex h-8 min-w-0 max-w-[176px] items-center gap-1.5 rounded-[2px] border px-2 text-xs font-medium xl:max-w-[210px]",
        isGcui
          ? "border-[var(--gc-border)] bg-[var(--gc-surface-alt)] text-[var(--gc-ink-secondary)]"
          : "border-hairline bg-card/80 text-muted-foreground",
        className,
      )}
    >
      <Building2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="truncate">{compactBranchName}</span>
    </span>
  );
}

interface OrionSessionControlsProps {
  variant?: "gcui" | "classic";
  onAfterBranchChange?: (() => void) | undefined;
  showBranch?: boolean | undefined;
}

/**
 * Compact Zone-3 account badge and explicit Logout (`Keluar`) button.
 * When unauthenticated (e.g. Simulator demo mode), displays a clear `Masuk` link to `/login`.
 */
export function OrionSessionControls({
  variant = "gcui",
  onAfterBranchChange,
  showBranch = true,
}: OrionSessionControlsProps) {
  const { user, isAuthenticated, logout } = useAuth();
  const isGcui = variant === "gcui";

  if (!isAuthenticated || !user) {
    return (
      <a
        href="/login"
        aria-label="Masuk"
        title="Masuk ke sesi ORION"
        className={cn(
          "orion-press orion-chip-interactive group inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1.5 rounded-[2px] border px-2 text-xs font-medium sm:min-h-[36px] sm:min-w-0 sm:px-2.5",
          isGcui
            ? "gcui-focus border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink)] hover:bg-[var(--gc-hover)]"
            : "border-hairline bg-card/80 text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        )}
      >
        <LogIn className="orion-icon-shift h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline whitespace-nowrap">Masuk</span>
      </a>
    );
  }

  const roleLabel = ROLE_LABELS[user.role] ?? user.role;
  const shortRoleLabel = SHORT_ROLE_LABELS[user.role] ?? roleLabel.toUpperCase();

  const handleLogout = async () => {
    await logout();
    if (typeof window !== "undefined") {
      window.location.replace("/login");
    }
  };

  return (
    <div
      className={cn(
        "flex shrink-0 items-center gap-1.5",
        isGcui ? "text-[var(--gc-ink)]" : "text-foreground",
      )}
    >
      {showBranch && (
        <OrionBranchContextControl
          variant={variant}
          onAfterBranchChange={onAfterBranchChange}
          className="hidden md:inline-flex"
        />
      )}

      <span
        title={`${user.name} (${user.email}) · ${roleLabel}`}
        className={cn(
          "hidden h-8 shrink-0 items-center gap-1.5 rounded-[2px] border px-2 text-xs font-semibold tabular-nums lg:inline-flex",
          isGcui
            ? "border-[var(--gc-border)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)]"
            : "border-hairline bg-card/80 text-muted-foreground",
        )}
      >
        <Shield
          className={cn(
            "h-3.5 w-3.5 shrink-0",
            isGcui ? "text-[var(--gc-primary)]" : "text-crimson",
          )}
          aria-hidden="true"
        />
        <span className="whitespace-nowrap">{shortRoleLabel}</span>
      </span>

      <button
        type="button"
        onClick={() => void handleLogout()}
        title="Keluar dari sesi ORION"
        aria-label="Keluar"
        className={cn(
          "orion-press orion-chip-interactive group inline-flex min-h-[40px] min-w-[40px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[2px] border px-2 text-xs font-medium sm:min-h-[36px] sm:min-w-0 sm:px-2.5",
          isGcui
            ? "gcui-focus border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink)] hover:border-[var(--gc-danger-border)] hover:bg-[var(--gc-danger-bg)] hover:text-[var(--gc-danger)]"
            : "border-hairline bg-card/80 text-foreground hover:border-crimson/50 hover:bg-crimson/10 hover:text-crimson focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        )}
      >
        <LogOut className="orion-icon-shift h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline whitespace-nowrap">Keluar</span>
      </button>
    </div>
  );
}
