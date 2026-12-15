import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ExternalLink,
  Layers,
  Menu,
  Moon,
  Radio,
  RefreshCw,
  Search,
  Sun,
} from "lucide-react";
import { useTelemetry } from "@/context/TelemetryContext";
import { OrionLogo } from "@/components/hmi/OrionLogo";
import { classifyUnitHealthCategory } from "@/lib/fleet-filter";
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
  searchOpen: boolean;
  onSearchOpenChange: (open: boolean) => void;
}

export function GcuiTopBar({
  gcuiTheme,
  onToggleTheme,
  onToggleSidebar,
  activeView: _activeView,
  onNavigateView,
  onSelectUnitForDrawer,
  searchOpen,
  onSearchOpenChange,
}: GcuiTopBarProps) {
  const {
    units,
    configs,
    dataSource,
    setDataSource,
    apiStatus,
    fleetScale,
    setFleetScale,
    lastSyncTime,
    pollNow,
  } = useTelemetry();

  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [syncMenuOpen, setSyncMenuOpen] = useState(false);
  const [manualRefreshing, setManualRefreshing] = useState(false);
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
            className="gcui-focus inline-flex h-11 w-11 items-center justify-center rounded-[4px] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)] lg:h-9 lg:w-9"
          >
            <Menu className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onNavigateView("overview")}
            className="gcui-focus flex min-h-[44px] items-center gap-2 rounded-[4px] px-1.5 py-1 text-left hover:bg-[var(--gc-hover)] lg:min-h-[36px]"
          >
            <OrionLogo variant="emblem" theme={gcuiTheme} mode="svg" className="h-7 w-7 shrink-0" />
            <span className="hidden text-sm tracking-tight text-[var(--gc-ink)] lg:inline whitespace-nowrap">
              <span className="font-semibold">ORION</span>{" "}
              <span className="font-normal text-[var(--gc-ink-secondary)]">Cloud Console</span>
            </span>
            <span className="text-sm font-semibold tracking-tight text-[var(--gc-ink)] lg:hidden whitespace-nowrap">
              ORION
            </span>
          </button>

          <Popover open={projectMenuOpen} onOpenChange={setProjectMenuOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label="Pilih sumber data dan profil yard"
                className="gcui-focus gcui-control hidden min-h-[36px] items-center gap-1.5 rounded-[4px] bg-[var(--gc-surface-alt)] px-2.5 py-1 text-xs font-medium text-[var(--gc-ink)] hover:bg-[var(--gc-hover)] xl:inline-flex"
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
              className="gcui-portal w-72 border-[var(--gc-border)] bg-[var(--gc-surface)] p-3 text-[var(--gc-ink)] shadow-lg"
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
            className="gcui-focus gcui-control flex h-11 w-full max-w-[460px] items-center justify-between gap-2 rounded-[4px] bg-[var(--gc-surface-alt)] px-3 text-xs text-[var(--gc-ink-secondary)] transition-colors hover:bg-[var(--gc-hover)] md:min-w-[160px] lg:h-9"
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
                  icon={dataSource === "LIVE_API" ? "radio" : "dot"}
                  mono
                />
              </button>
            </PopoverTrigger>
            <PopoverContent
              data-gcui-theme={gcuiTheme}
              align="end"
              className="gcui-portal w-72 border-[var(--gc-border)] bg-[var(--gc-surface)] p-3 text-[var(--gc-ink)] shadow-lg"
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
              className="gcui-focus inline-flex h-11 w-11 items-center justify-center rounded-[4px] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)] lg:h-9 lg:w-9"
            >
              <RefreshCw
                className={cn("h-4 w-4", isSyncing && "gcui-spin")}
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={gcuiTheme === "light" ? "Aktifkan mode gelap" : "Aktifkan mode terang"}
            title={gcuiTheme === "light" ? "Beralih ke Dark Console" : "Beralih ke Light Console"}
            className="gcui-focus inline-flex h-11 w-11 items-center justify-center rounded-[4px] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)] lg:h-9 lg:w-9"
          >
            {gcuiTheme === "light" ? (
              <Moon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Sun className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            )}
          </button>

          <a
            href="/classic"
            className="gcui-focus gcui-btn-secondary hidden min-h-[36px] items-center gap-1.5 rounded-[4px] px-2.5 py-1 text-xs font-medium sm:inline-flex"
            title="Buka tampilan HMI klasik (/classic)"
          >
            <span>HMI Klasik</span>
            <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          </a>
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
          className="gcui-portal overflow-hidden border-[var(--gc-border)] bg-[var(--gc-surface)] p-0 text-[var(--gc-ink)] shadow-xl sm:max-w-[560px]"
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
                  const dotColor =
                    cat === "CRITICAL"
                      ? "bg-[var(--gc-danger)]"
                      : cat === "WARNING"
                        ? "bg-[var(--gc-warning)]"
                        : "bg-[var(--gc-success)]";
                  return (
                    <CommandItem
                      key={u.unit_id}
                      value={`${u.unit_id} ${u.model} ${u.trim} ${u.bay} ${u.vin} ${u.telemetry.dtc}`}
                      onSelect={() => {
                        onSearchOpenChange(false);
                        onSelectUnitForDrawer(u.unit_id);
                      }}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-[4px] px-2.5 py-2 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          aria-hidden="true"
                          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[4px] bg-[var(--gc-surface-alt)]"
                        >
                          <span className={cn("h-2.5 w-2.5 rounded-full", dotColor)} />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-medium text-[var(--gc-ink)]">
                            {u.model} {u.trim} · {u.bay}
                          </p>
                          <p className="truncate gcui-mono text-xs text-[var(--gc-ink-muted)]">
                            {u.unit_id} · VIN {u.vin}
                          </p>
                        </div>
                      </div>
                      <span className="gcui-mono shrink-0 text-xs font-medium text-[var(--gc-ink-secondary)]">
                        {u.telemetry.v_bat.toFixed(2)} V
                      </span>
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
