import { useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Check,
  ChevronDown,
  ExternalLink,
  FileBadge2,
  FileSpreadsheet,
  HelpCircle,
  Home,
  Layers,
  Maximize2,
  Menu,
  Minimize2,
  Monitor,
  Moon,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Sun,
  Volume2,
  VolumeX,
} from "lucide-react";
import { toast } from "sonner";
import { useDashboardUi } from "@/context/dashboard-ui-store";
import { useTelemetry } from "@/context/TelemetryContext";
import { useFullscreen } from "@/hooks/useFullscreen";
import { useSafeNavigate } from "@/hooks/useSafeNavigate";
import {
  buildCrossUiSwitchPath,
  DASHBOARD_UI_OPTIONS,
  getCrossUiContextLabel,
  getDashboardUiMeta,
} from "@/lib/dashboard-ui-preference";
import { OrionLogo } from "@/components/hmi/OrionLogo";
import { classifyUnitHealthCategory } from "@/lib/fleet-filter";
import { resolveUnitVinMetadata } from "@/lib/vin-decoder";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatSyncRelativeLabel } from "./gcui-formatters";
import { GCUI_NAV_ICON_MAP } from "./gcui-nav-icons";
import { GCUI_NAV_GROUPS, type GcuiViewId } from "./gcui-types";
import type { GcuiTheme } from "./gcui-theme";
import { GcuiStatusPill } from "./GcuiPrimitives";
import { cn } from "@/lib/utils";

interface GcuiTopBarProps {
  gcuiTheme: GcuiTheme;
  onToggleTheme: () => void;
  onToggleSidebar: () => void;
  activeView: GcuiViewId;
  onNavigateView: (view: GcuiViewId) => void;
  onSelectUnitForDrawer: (unitId: string) => void;
  onOpenRegister?: () => void;
  onOpenExport?: (format: "EXCEL" | "CSV") => void;
  onOpenPdiCertificate?: (unitId: string) => void;
  alarmArmed?: boolean;
  onToggleAlarm?: () => void;
  onOpenShortcuts?: () => void;
  searchOpen: boolean;
  onSearchOpenChange: (open: boolean) => void;
}

export function GcuiTopBar({
  gcuiTheme,
  onToggleTheme,
  onToggleSidebar,
  activeView,
  onNavigateView,
  onSelectUnitForDrawer,
  onOpenRegister,
  onOpenExport,
  onOpenPdiCertificate,
  alarmArmed = false,
  onToggleAlarm,
  onOpenShortcuts,
  searchOpen,
  onSearchOpenChange,
}: GcuiTopBarProps) {
  const {
    units,
    selected,
    configs,
    dataSource,
    setDataSource,
    apiUrl,
    apiStatus,
    fleetScale,
    setFleetScale,
    lastSyncTime,
    pollNow,
  } = useTelemetry();
  const { primaryUi, isSaving: isSavingUi, setPrimaryUi } = useDashboardUi();
  const { navigate, createLinkClickHandler } = useSafeNavigate();
  const { isFullscreen, isSupported: fsSupported, toggle: toggleFullscreen } = useFullscreen();

  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [syncMenuOpen, setSyncMenuOpen] = useState(false);
  const [uiMenuOpen, setUiMenuOpen] = useState(false);
  const [manualRefreshing, setManualRefreshing] = useState(false);

  const classicSwitchHref = buildCrossUiSwitchPath("classic", {
    unitId: selected.unit_id,
    gcuiView: activeView,
    dataSource,
    fleetScale,
  });
  const primaryMeta = getDashboardUiMeta(primaryUi);
  const targetClassicLabel = getCrossUiContextLabel("classic", { gcuiView: activeView });
  const refreshTimerRef = useRef<number | null>(null);
  const [lastSyncMs, setLastSyncMs] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    return () => {
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current);
      }
    };
  }, []);

  const handleManualRefresh = () => {
    pollNow();
    setManualRefreshing(true);
    if (refreshTimerRef.current !== null) {
      window.clearTimeout(refreshTimerRef.current);
    }
    refreshTimerRef.current = window.setTimeout(() => {
      setManualRefreshing(false);
      refreshTimerRef.current = null;
    }, 700);
  };

  useEffect(() => {
    if (lastSyncTime) {
      setLastSyncMs(Date.now());
    }
  }, [lastSyncTime]);

  useEffect(() => {
    if (dataSource !== "LIVE_API") return;
    const id = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, [dataSource]);

  const syncTone =
    dataSource === "SIMULATOR"
      ? "neutral"
      : apiStatus === "CONNECTED"
        ? "success"
        : apiStatus === "CONNECTING"
          ? "warning"
          : "danger";

  const relativeAge = formatSyncRelativeLabel(lastSyncTime, lastSyncMs, nowMs);
  const isSyncing = (dataSource === "LIVE_API" && apiStatus === "CONNECTING") || manualRefreshing;
  const syncLabel =
    dataSource === "SIMULATOR"
      ? "Simulator"
      : apiStatus === "CONNECTED"
        ? `Live · ${relativeAge}`
        : apiStatus === "CONNECTING"
          ? "Menghubungkan"
          : "API Terputus";

  const renderDataSourceMenu = (onClose: () => void) => (
    <div className="space-y-3">
      <div>
        <p className="text-xs font-medium text-[var(--gc-ink)]">Konteks Sumber Data</p>
        <p className="text-xs text-[var(--gc-ink-muted)]">
          Pilih sumber telemetri untuk seluruh halaman konsol
        </p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => {
            setDataSource("LIVE_API");
            onClose();
          }}
          className={cn(
            "gcui-focus min-h-[36px] rounded-[4px] border px-2.5 py-1.5 text-xs font-medium transition-colors",
            dataSource === "LIVE_API"
              ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
              : "border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]",
          )}
        >
          Live API MySQL
        </button>
        <button
          type="button"
          onClick={() => {
            setDataSource("SIMULATOR");
            onClose();
          }}
          className={cn(
            "gcui-focus min-h-[36px] rounded-[4px] border px-2.5 py-1.5 text-xs font-medium transition-colors",
            dataSource === "SIMULATOR"
              ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
              : "border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]",
          )}
        >
          Mode Simulator
        </button>
      </div>

      {dataSource === "SIMULATOR" && (
        <div className="border-t border-[var(--gc-border)] pt-2.5">
          <p className="mb-1.5 text-xs font-medium text-[var(--gc-ink-muted)]">
            Skala Simulasi Armada
          </p>
          <div className="grid grid-cols-2 gap-2">
            {([3, 12] as const).map((scale) => (
              <button
                key={scale}
                type="button"
                onClick={() => {
                  setFleetScale(scale);
                  onClose();
                }}
                className={cn(
                  "gcui-focus min-h-[36px] rounded-[4px] border px-2.5 py-1 text-xs font-medium",
                  fleetScale === scale
                    ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
                    : "border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]",
                )}
              >
                {scale} Unit Demo
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="border-t border-[var(--gc-border)] pt-2.5">
        <button
          type="button"
          onClick={() => {
            onClose();
            onNavigateView("config");
          }}
          className="gcui-focus flex min-h-[36px] w-full items-center justify-between rounded-[4px] px-2 text-xs font-medium text-[var(--gc-primary)] hover:bg-[var(--gc-hover)]"
        >
          <span>Pengaturan endpoint API & kalibrasi</span>
          <ChevronDown className="h-3.5 w-3.5 -rotate-90" aria-hidden="true" />
        </button>
      </div>
    </div>
  );

  return (
    <>
      <header className="gcui-no-print sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[var(--gc-border)] bg-[var(--gc-surface)] px-3 sm:px-4">
        {/* Left: Hamburger + ORION Console identity + Project/Yard selector (xl+) */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
          <button
            type="button"
            onClick={onToggleSidebar}
            aria-label="Toggle menu navigasi"
            className="gcui-focus inline-flex h-11 w-11 items-center justify-center rounded-[6px] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)] lg:h-9 lg:w-9"
          >
            <Menu className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onNavigateView("overview")}
            className="gcui-focus flex min-h-[44px] items-center gap-2 rounded-[6px] px-1.5 py-1 text-left hover:bg-[var(--gc-hover)] lg:min-h-[36px]"
          >
            <OrionLogo variant="emblem" theme={gcuiTheme} mode="svg" className="h-7 w-7 shrink-0" />
            <span className="hidden text-sm text-[var(--gc-ink)] lg:inline whitespace-nowrap">
              <span className="font-semibold">ORION</span>{" "}
              <span className="font-normal text-[var(--gc-ink-secondary)]">Cloud Console</span>
            </span>
            <span className="text-sm font-semibold text-[var(--gc-ink)] lg:hidden whitespace-nowrap">
              ORION
            </span>
          </button>

          <Popover open={projectMenuOpen} onOpenChange={setProjectMenuOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label="Pilih sumber data dan profil yard"
                className="gcui-focus gcui-control hidden min-h-[36px] items-center gap-1.5 rounded-[6px] bg-[var(--gc-surface-alt)] px-2.5 py-1 text-xs font-medium text-[var(--gc-ink)] hover:bg-[var(--gc-hover)] xl:inline-flex"
              >
                <Layers className="h-3.5 w-3.5 text-[var(--gc-ink-muted)]" aria-hidden="true" />
                <span className="max-w-[180px] truncate">Dipo Stock Yard · Mitsubishi</span>
                <ChevronDown
                  className="h-3.5 w-3.5 text-[var(--gc-ink-muted)]"
                  aria-hidden="true"
                />
              </button>
            </PopoverTrigger>
            <PopoverContent
              data-gcui-theme={gcuiTheme}
              align="start"
              className="gcui-portal w-72 border-[var(--gc-border)] bg-[var(--gc-surface)] p-3 text-[var(--gc-ink)] shadow-[var(--gc-shadow-md)]"
            >
              {renderDataSourceMenu(() => setProjectMenuOpen(false))}
            </PopoverContent>
          </Popover>
        </div>

        {/* Center: Global Console Search Bar (never crushes below min width on 768px tablet) */}
        <div className="flex min-w-0 flex-1 justify-center px-1 sm:px-3">
          <button
            type="button"
            onClick={() => onSearchOpenChange(true)}
            aria-label="Cari sumber daya, unit kendaraan, atau halaman konsol"
            className="gcui-focus gcui-control flex h-11 w-full max-w-[460px] items-center justify-between gap-2 rounded-[6px] bg-[var(--gc-surface-alt)] px-3 text-xs text-[var(--gc-ink-secondary)] transition-colors hover:bg-[var(--gc-hover)] md:min-w-[160px] lg:h-9"
          >
            <span className="flex min-w-0 items-center gap-2">
              <Search className="h-4 w-4 shrink-0 text-[var(--gc-ink-muted)]" aria-hidden="true" />
              <span className="truncate">Cari unit, bay, VIN, atau menu</span>
            </span>
            <kbd className="hidden rounded-[4px] border border-[var(--gc-control-border)] bg-[var(--gc-surface)] px-1.5 py-0.5 gcui-mono text-xs font-medium text-[var(--gc-ink-secondary)] sm:inline-block">
              /
            </kbd>
          </button>
        </div>

        {/* Right: Sync Status Switcher (clickable at lg+) + Refresh + Theme Toggle + Link to Classic HMI */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <Popover open={syncMenuOpen} onOpenChange={setSyncMenuOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label="Ubah sumber data telemetri"
                className="gcui-focus hidden rounded-[4px] transition-opacity hover:opacity-85 lg:inline-flex"
              >
                <GcuiStatusPill
                  label={syncLabel}
                  tone={syncTone}
                  icon={dataSource === "LIVE_API" ? "dot" : "none"}
                  mono
                />
              </button>
            </PopoverTrigger>
            <PopoverContent
              data-gcui-theme={gcuiTheme}
              align="end"
              className="gcui-portal w-72 border-[var(--gc-border)] bg-[var(--gc-surface)] p-3 text-[var(--gc-ink)] shadow-[var(--gc-shadow-md)]"
            >
              {renderDataSourceMenu(() => setSyncMenuOpen(false))}
            </PopoverContent>
          </Popover>

          {dataSource === "LIVE_API" && (
            <button
              type="button"
              onClick={handleManualRefresh}
              title="Ambil data terbaru dari server"
              aria-label="Segarkan data telemetri"
              className="gcui-focus inline-flex h-11 w-11 items-center justify-center rounded-[6px] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)] lg:h-9 lg:w-9"
            >
              <RefreshCw
                className={cn("h-4 w-4", isSyncing && "gcui-spin")}
                strokeWidth={1.5}
                aria-hidden="true"
              />
            </button>
          )}

          {onToggleAlarm && (
            <button
              type="button"
              aria-pressed={alarmArmed}
              onClick={onToggleAlarm}
              aria-label={alarmArmed ? "Matikan alarm suara kritis" : "Aktifkan alarm suara kritis"}
              title={alarmArmed ? "Alarm suara kritis aktif" : "Aktifkan alarm suara kritis"}
              className={cn(
                "gcui-focus hidden h-9 w-9 items-center justify-center rounded-[6px] transition-colors xl:inline-flex",
                alarmArmed
                  ? "bg-[var(--gc-danger-bg)] text-[var(--gc-danger)]"
                  : "text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]",
              )}
            >
              {alarmArmed ? (
                <Volume2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <VolumeX className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              )}
            </button>
          )}

          {fsSupported && (
            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              aria-label={isFullscreen ? "Keluar layar penuh" : "Buka layar penuh"}
              title={isFullscreen ? "Keluar Layar Penuh" : "Layar Penuh Ruang Kontrol"}
              className="gcui-focus hidden h-9 w-9 items-center justify-center rounded-[6px] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)] xl:inline-flex"
            >
              {isFullscreen ? (
                <Minimize2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Maximize2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              )}
            </button>
          )}

          {onOpenShortcuts && (
            <button
              type="button"
              onClick={onOpenShortcuts}
              aria-label="Pintasan keyboard dan bantuan cepat"
              title="Pintasan Keyboard (?)"
              className="gcui-focus hidden h-9 w-9 items-center justify-center rounded-[6px] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)] xl:inline-flex"
            >
              <HelpCircle className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={gcuiTheme === "light" ? "Aktifkan mode gelap" : "Aktifkan mode terang"}
            title={gcuiTheme === "light" ? "Beralih ke Dark Console" : "Beralih ke Light Console"}
            className="gcui-focus inline-flex h-11 w-11 items-center justify-center rounded-[6px] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)] lg:h-9 lg:w-9"
          >
            {gcuiTheme === "light" ? (
              <Moon className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <Sun className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            )}
          </button>

          <div className="gcui-control hidden items-center overflow-hidden rounded-[6px] bg-[var(--gc-surface)] sm:inline-flex">
            <a
              href={classicSwitchHref}
              onClick={createLinkClickHandler(classicSwitchHref)}
              className="gcui-focus inline-flex min-h-[36px] items-center gap-1.5 px-2.5 text-xs font-medium text-[var(--gc-ink)] transition-colors hover:bg-[var(--gc-hover)]"
              title={`Buka HMI Klasik (${targetClassicLabel} · ${selected.bay})`}
            >
              <span>HMI Klasik</span>
              <ExternalLink
                className="h-3.5 w-3.5 text-[var(--gc-ink-muted)]"
                strokeWidth={1.5}
                aria-hidden="true"
              />
            </a>
            <Popover open={uiMenuOpen} onOpenChange={setUiMenuOpen}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  aria-label="Opsi antarmuka dan UI utama"
                  title="Pilih UI Utama atau pindah tampilan"
                  className="gcui-focus inline-flex min-h-[36px] w-7 items-center justify-center border-l border-[var(--gc-border)] text-[var(--gc-ink-secondary)] transition-colors hover:bg-[var(--gc-hover)] hover:text-[var(--gc-ink)]"
                >
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </PopoverTrigger>
              <PopoverContent
                data-gcui-theme={gcuiTheme}
                align="end"
                className="gcui-portal w-80 border-[var(--gc-border)] bg-[var(--gc-surface)] p-3 text-[var(--gc-ink)] shadow-[var(--gc-shadow-md)]"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 border-b border-[var(--gc-border)] pb-2">
                    <span className="text-xs font-semibold text-[var(--gc-ink)]">
                      Antarmuka Dashboard
                    </span>
                    <span className="rounded-[4px] bg-[var(--gc-active-bg)] px-2 py-0.5 text-xs font-medium text-[var(--gc-active-fg)]">
                      UI Utama: {primaryMeta.shortLabel}
                    </span>
                  </div>

                  <p className="text-xs leading-relaxed text-[var(--gc-ink-muted)]">
                    Membawa unit <strong className="text-[var(--gc-ink)]">{selected.bay}</strong> (
                    {selected.unit_id}) ke{" "}
                    <strong className="text-[var(--gc-ink)]">{targetClassicLabel}</strong>.
                  </p>

                  <div className="space-y-2">
                    {DASHBOARD_UI_OPTIONS.map((opt) => {
                      const isPrimary = primaryUi === opt.id;
                      return (
                        <div
                          key={opt.id}
                          className={cn(
                            "rounded-[6px] border p-2.5 text-xs",
                            isPrimary
                              ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)]/45"
                              : "border-[var(--gc-border)] bg-[var(--gc-surface-alt)]/50",
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-[var(--gc-ink)]">{opt.label}</span>
                            {isPrimary && (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--gc-success)]">
                                <Check className="h-3 w-3" aria-hidden="true" />
                                Utama
                              </span>
                            )}
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isPrimary || isSavingUi}
                              onClick={async () => {
                                const res = await setPrimaryUi(opt.id, {
                                  ...(dataSource === "LIVE_API" ? { apiUrl } : {}),
                                  updatedBy: "GCUI Header Switcher",
                                });
                                if (res.syncedGlobal) {
                                  toast.success(`${opt.label} ditetapkan sebagai UI utama global.`);
                                } else {
                                  toast.info(res.message);
                                }
                              }}
                              className={cn(
                                "min-h-[32px] rounded-[6px] px-2.5 text-xs font-medium",
                                isPrimary
                                  ? "gcui-btn-secondary text-[var(--gc-ink-secondary)]"
                                  : "gcui-focus gcui-btn-primary",
                              )}
                            >
                              {isPrimary ? "UI Utama Aktif" : "Jadikan UI Utama"}
                            </button>
                            {opt.id === "classic" && (
                              <a
                                href={classicSwitchHref}
                                onClick={createLinkClickHandler(classicSwitchHref, () =>
                                  setUiMenuOpen(false),
                                )}
                                className="gcui-focus gcui-btn-secondary inline-flex min-h-[32px] items-center gap-1 rounded-[6px] px-2.5 text-xs font-medium"
                              >
                                <span>Buka sekarang</span>
                                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-[var(--gc-border)] pt-2 text-xs">
                    <a
                      href="/"
                      onClick={createLinkClickHandler("/", () => setUiMenuOpen(false))}
                      className="gcui-focus inline-flex items-center gap-1 rounded-[4px] px-1.5 py-1 font-medium text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)] hover:text-[var(--gc-ink)]"
                    >
                      <Home className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Beranda (/)</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        setUiMenuOpen(false);
                        onNavigateView("config");
                      }}
                      className="gcui-focus inline-flex items-center gap-1 rounded-[4px] px-1.5 py-1 font-medium text-[var(--gc-primary)] hover:bg-[var(--gc-hover)]"
                    >
                      <span>Pengaturan lengkap</span>
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-[var(--gc-border)] pt-2 text-xs">
                    <a
                      href="/docs/"
                      onClick={() => setUiMenuOpen(false)}
                      className="gcui-focus inline-flex items-center gap-1 rounded-[4px] px-1.5 py-1 font-medium text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)] hover:text-[var(--gc-ink)]"
                    >
                      <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Dokumentasi (/docs/)</span>
                    </a>
                    {onOpenShortcuts && (
                      <button
                        type="button"
                        onClick={() => {
                          setUiMenuOpen(false);
                          onOpenShortcuts();
                        }}
                        className="gcui-focus inline-flex items-center gap-1 rounded-[4px] px-1.5 py-1 font-medium text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)] hover:text-[var(--gc-ink)]"
                      >
                        <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Pintasan (?)</span>
                      </button>
                    )}
                  </div>
                </div>
              </PopoverContent>
            </Popover>
          </div>
        </div>
        {isSyncing && (
          <progress
            aria-label="Menyinkronkan data telemetri"
            className="gcui-linear-progress pointer-events-none absolute inset-x-0 bottom-0 h-[2px] w-full"
          />
        )}
      </header>

      {/* Global Command Search Modal */}
      <Dialog open={searchOpen} onOpenChange={onSearchOpenChange}>
        <DialogContent
          data-gcui-theme={gcuiTheme}
          className="gcui-portal overflow-hidden border-[var(--gc-border)] bg-[var(--gc-surface)] p-0 text-[var(--gc-ink)] shadow-[var(--gc-shadow-md)] sm:max-w-[560px]"
        >
          <DialogHeader className="sr-only">
            <DialogTitle>Pencarian Global ORION Console</DialogTitle>
            <DialogDescription>
              Cari unit armada Mitsubishi, nomor bay, VIN, atau berpindah ke halaman konsol
            </DialogDescription>
          </DialogHeader>
          <Command className="bg-[var(--gc-surface)] text-[var(--gc-ink)]">
            <CommandInput
              placeholder="Ketik unit ID, model, bay, VIN, atau nama halaman"
              className="text-sm text-[var(--gc-ink)] placeholder:text-[var(--gc-ink-muted)]"
            />
            <CommandList className="max-h-[360px] p-1.5">
              <CommandEmpty className="py-8 text-center text-xs text-[var(--gc-ink-muted)]">
                Tidak ada unit atau halaman yang cocok
              </CommandEmpty>

              <CommandGroup heading="Unit Kendaraan">
                {units.map((u) => {
                  const cat = classifyUnitHealthCategory(u, configs[u.unit_id]?.crit_v ?? 11.8);
                  const vinMeta = resolveUnitVinMetadata(u);
                  const hasDtc =
                    u.telemetry.dtc_cnt > 0 || (u.telemetry.dtc && u.telemetry.dtc !== "NONE");
                  const voltageClass =
                    cat === "CRITICAL"
                      ? "text-[var(--gc-danger)]"
                      : cat === "WARNING"
                        ? "text-[var(--gc-warning)]"
                        : "text-[var(--gc-ink-secondary)]";
                  return (
                    <CommandItem
                      key={u.unit_id}
                      value={`${u.unit_id} ${u.model} ${u.trim} ${u.bay} ${u.vin} ${u.telemetry.dtc} ${vinMeta?.chassis_code ?? ""}`}
                      onSelect={() => {
                        onSearchOpenChange(false);
                        onSelectUnitForDrawer(u.unit_id);
                      }}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-[6px] px-2.5 py-2 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          aria-hidden="true"
                          className="gcui-mono inline-flex h-6 min-w-[38px] shrink-0 items-center justify-center rounded-[4px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] px-1 text-xs font-medium text-[var(--gc-ink-secondary)]"
                        >
                          {u.bay}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-medium text-[var(--gc-ink)]">
                            {u.model} {u.trim} · {u.bay}
                          </p>
                          <p className="truncate gcui-mono text-xs text-[var(--gc-ink-muted)]">
                            {u.unit_id} · VIN {u.vin}
                            {vinMeta?.chassis_code ? ` (${vinMeta.chassis_code})` : ""}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {hasDtc && (
                          <span className="gcui-mono rounded-[4px] border border-[var(--gc-danger-border)] bg-[var(--gc-danger-bg)] px-1.5 py-0.5 text-xs font-medium text-[var(--gc-danger)]">
                            [{u.telemetry.dtc !== "NONE" ? u.telemetry.dtc : "DTC"}]
                          </span>
                        )}
                        <span
                          className={cn("gcui-mono shrink-0 text-xs font-medium", voltageClass)}
                        >
                          {u.telemetry.v_bat.toFixed(2)} V
                        </span>
                      </div>
                    </CommandItem>
                  );
                })}
              </CommandGroup>

              <CommandSeparator className="my-1 bg-[var(--gc-border)]" />

              <CommandGroup heading="Halaman Konsol">
                {GCUI_NAV_GROUPS.flatMap((g) => g.items).map((item) => {
                  const PageIcon = GCUI_NAV_ICON_MAP[item.id];
                  return (
                    <CommandItem
                      key={item.id}
                      value={`${item.label} ${item.description}`}
                      onSelect={() => {
                        onSearchOpenChange(false);
                        onNavigateView(item.id);
                      }}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-[4px] px-2.5 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2.5">
                        <PageIcon
                          className="h-4 w-4 shrink-0 text-[var(--gc-ink-muted)]"
                          aria-hidden="true"
                        />
                        <div>
                          <p className="font-medium text-[var(--gc-ink)]">{item.label}</p>
                          <p className="text-xs text-[var(--gc-ink-muted)]">{item.description}</p>
                        </div>
                      </div>
                    </CommandItem>
                  );
                })}
              </CommandGroup>

              <CommandSeparator className="my-1 bg-[var(--gc-border)]" />

              <CommandGroup heading="Tindakan Cepat">
                {onOpenRegister && (
                  <CommandItem
                    value="Daftarkan Unit Baru Node ORION Pairing"
                    onSelect={() => {
                      onSearchOpenChange(false);
                      onOpenRegister();
                    }}
                    className="flex cursor-pointer items-center justify-between gap-2 rounded-[6px] px-2.5 py-2 text-xs"
                  >
                    <span className="flex items-center gap-2">
                      <Plus className="h-4 w-4 text-[var(--gc-primary)]" aria-hidden="true" />
                      <span>Daftarkan Unit Baru</span>
                    </span>
                  </CommandItem>
                )}
                {onOpenExport && (
                  <CommandItem
                    value="Konfigurasi Ekspor Laporan Excel CSV Telemetri"
                    onSelect={() => {
                      onSearchOpenChange(false);
                      onOpenExport("EXCEL");
                    }}
                    className="flex cursor-pointer items-center justify-between gap-2 rounded-[6px] px-2.5 py-2 text-xs"
                  >
                    <span className="flex items-center gap-2">
                      <FileSpreadsheet
                        className="h-4 w-4 text-[var(--gc-primary)]"
                        aria-hidden="true"
                      />
                      <span>Konfigurasi Ekspor Laporan (Excel / CSV)</span>
                    </span>
                  </CommandItem>
                )}
                <CommandItem
                  value={`Beralih ke HMI Klasik ${targetClassicLabel} ${selected.unit_id}`}
                  onSelect={() => {
                    onSearchOpenChange(false);
                    navigate(classicSwitchHref);
                  }}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-[4px] px-2.5 py-2 text-xs"
                >
                  <span className="flex items-center gap-2">
                    <ExternalLink className="h-4 w-4 text-[var(--gc-primary)]" aria-hidden="true" />
                    <span>Beralih ke HMI Klasik ({targetClassicLabel})</span>
                  </span>
                  <span className="gcui-mono text-xs text-[var(--gc-ink-muted)]">/classic</span>
                </CommandItem>
                <CommandItem
                  value="Kembali ke Beranda Utama Landing Page"
                  onSelect={() => {
                    onSearchOpenChange(false);
                    navigate("/");
                  }}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-[4px] px-2.5 py-2 text-xs"
                >
                  <span className="flex items-center gap-2">
                    <Home className="h-4 w-4 text-[var(--gc-ink-muted)]" aria-hidden="true" />
                    <span>Kembali ke Beranda Utama (/)</span>
                  </span>
                  <span className="gcui-mono text-xs text-[var(--gc-ink-muted)]">/</span>
                </CommandItem>
                <CommandItem
                  value="Pengaturan UI Utama Google Cloud Console atau HMI Klasik"
                  onSelect={() => {
                    onSearchOpenChange(false);
                    onNavigateView("config");
                  }}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-[4px] px-2.5 py-2 text-xs"
                >
                  <span className="flex items-center gap-2">
                    <Monitor className="h-4 w-4 text-[var(--gc-ink-muted)]" aria-hidden="true" />
                    <span>Pengaturan UI Utama (Saat ini: {primaryMeta.shortLabel})</span>
                  </span>
                </CommandItem>
                {onOpenPdiCertificate && (
                  <CommandItem
                    value={`Cetak Sertifikat PDI ${selected.unit_id} ${selected.bay}`}
                    onSelect={() => {
                      onSearchOpenChange(false);
                      onOpenPdiCertificate(selected.unit_id);
                    }}
                    className="flex cursor-pointer items-center justify-between gap-2 rounded-[6px] px-2.5 py-2 text-xs"
                  >
                    <span className="flex items-center gap-2">
                      <FileBadge2 className="h-4 w-4 text-[var(--gc-primary)]" aria-hidden="true" />
                      <span>Cetak Sertifikat PDI ({selected.bay})</span>
                    </span>
                  </CommandItem>
                )}
                {onToggleAlarm && (
                  <CommandItem
                    value="Toggle Alarm Audio Suara Tegangan Kritis"
                    onSelect={() => {
                      onSearchOpenChange(false);
                      onToggleAlarm();
                    }}
                    className="flex cursor-pointer items-center justify-between gap-2 rounded-[6px] px-2.5 py-2 text-xs"
                  >
                    <span className="flex items-center gap-2">
                      {alarmArmed ? (
                        <Volume2 className="h-4 w-4 text-[var(--gc-danger)]" aria-hidden="true" />
                      ) : (
                        <VolumeX
                          className="h-4 w-4 text-[var(--gc-ink-muted)]"
                          aria-hidden="true"
                        />
                      )}
                      <span>{alarmArmed ? "Matikan Alarm Kritis" : "Aktifkan Alarm Kritis"}</span>
                    </span>
                  </CommandItem>
                )}
                {fsSupported && (
                  <CommandItem
                    value="Toggle Layar Penuh Fullscreen Ruang Kontrol"
                    onSelect={() => {
                      onSearchOpenChange(false);
                      void toggleFullscreen();
                    }}
                    className="flex cursor-pointer items-center justify-between gap-2 rounded-[6px] px-2.5 py-2 text-xs"
                  >
                    <span className="flex items-center gap-2">
                      {isFullscreen ? (
                        <Minimize2
                          className="h-4 w-4 text-[var(--gc-ink-muted)]"
                          aria-hidden="true"
                        />
                      ) : (
                        <Maximize2
                          className="h-4 w-4 text-[var(--gc-ink-muted)]"
                          aria-hidden="true"
                        />
                      )}
                      <span>{isFullscreen ? "Keluar Layar Penuh" : "Mode Layar Penuh"}</span>
                    </span>
                  </CommandItem>
                )}
                {onOpenShortcuts && (
                  <CommandItem
                    value="Pintasan Keyboard Bantuan Cepat"
                    onSelect={() => {
                      onSearchOpenChange(false);
                      onOpenShortcuts();
                    }}
                    className="flex cursor-pointer items-center justify-between gap-2 rounded-[6px] px-2.5 py-2 text-xs"
                  >
                    <span className="flex items-center gap-2">
                      <HelpCircle
                        className="h-4 w-4 text-[var(--gc-ink-muted)]"
                        aria-hidden="true"
                      />
                      <span>Pintasan Keyboard (?)</span>
                    </span>
                    <kbd className="gcui-mono text-xs text-[var(--gc-ink-muted)]">?</kbd>
                  </CommandItem>
                )}
                <CommandItem
                  value="Buka Dokumentasi Teknis ORION Docs"
                  onSelect={() => {
                    onSearchOpenChange(false);
                    if (typeof window !== "undefined") window.location.assign("/docs/");
                  }}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-[6px] px-2.5 py-2 text-xs"
                >
                  <span className="flex items-center gap-2">
                    <BookOpen className="h-4 w-4 text-[var(--gc-ink-muted)]" aria-hidden="true" />
                    <span>Dokumentasi Teknis (/docs/)</span>
                  </span>
                  <span className="gcui-mono text-xs text-[var(--gc-ink-muted)]">/docs/</span>
                </CommandItem>
                <CommandItem
                  value="Segarkan polling data live server"
                  onSelect={() => {
                    pollNow();
                    onSearchOpenChange(false);
                  }}
                  className="flex cursor-pointer items-center gap-2 rounded-[4px] px-2.5 py-2 text-xs"
                >
                  <Radio className="h-4 w-4 text-[var(--gc-success)]" />
                  <span>Segarkan telemetri sekarang</span>
                </CommandItem>
              </CommandGroup>
            </CommandList>
          </Command>
        </DialogContent>
      </Dialog>
    </>
  );
}
