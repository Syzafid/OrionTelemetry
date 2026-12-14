import { useState } from "react";
import {
  ChevronDown,
  Cpu,
  ExternalLink,
  Layers,
  Menu,
  Moon,
  Radio,
  RefreshCw,
  Search,
  Server,
  Sun,
} from "lucide-react";
import { useTelemetry } from "@/context/TelemetryContext";
import { OrionLogo } from "@/components/hmi/OrionLogo";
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
    dataSource,
    setDataSource,
    apiStatus,
    fleetScale,
    setFleetScale,
    lastSyncTime,
    pollNow,
  } = useTelemetry();

  const [projectMenuOpen, setProjectMenuOpen] = useState(false);

  const syncTone =
    dataSource === "SIMULATOR"
      ? "neutral"
      : apiStatus === "CONNECTED"
        ? "success"
        : apiStatus === "CONNECTING"
          ? "warning"
          : "danger";

  const syncLabel =
    dataSource === "SIMULATOR"
      ? "Simulator"
      : apiStatus === "CONNECTED"
        ? "Live API"
        : apiStatus === "CONNECTING"
          ? "Menghubungkan"
          : "API Terputus";

  return (
    <>
      <header className="sticky top-0 z-30 flex h-[52px] shrink-0 items-center justify-between gap-2 border-b border-[var(--gc-border)] bg-[var(--gc-surface)] px-3 sm:px-4">
        {/* Left: Hamburger + ORION Cloud Console identity + Project/Yard selector */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
          <button
            type="button"
            onClick={onToggleSidebar}
            aria-label="Toggle menu navigasi"
            className="gcui-focus inline-flex h-10 w-10 items-center justify-center rounded-[4px] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]"
          >
            <Menu className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onNavigateView("overview")}
            className="gcui-focus flex items-center gap-2 rounded-[4px] px-1.5 py-1 text-left hover:bg-[var(--gc-hover)]"
          >
            <OrionLogo variant="icon" theme={gcuiTheme} mode="svg" className="h-6 w-6 shrink-0" />
            <span className="hidden text-[15px] font-medium tracking-tight text-[var(--gc-ink)] sm:inline whitespace-nowrap">
              ORION Cloud Console
            </span>
            <span className="text-[15px] font-medium tracking-tight text-[var(--gc-ink)] sm:hidden">
              ORION
            </span>
          </button>

          <Popover open={projectMenuOpen} onOpenChange={setProjectMenuOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label="Pilih sumber data dan profil yard"
                className="gcui-focus hidden min-h-[34px] items-center gap-1.5 rounded-[4px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] px-2.5 py-1 text-xs font-medium text-[var(--gc-ink)] hover:border-[var(--gc-border-strong)] md:inline-flex"
              >
                <Layers className="h-3.5 w-3.5 text-[var(--gc-ink-muted)]" aria-hidden="true" />
                <span className="max-w-[170px] truncate">Dipo Stock Yard · Mitsubishi</span>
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
              <div className="space-y-3">
                <div>
                  <p className="text-xs font-medium text-[var(--gc-ink)]">Konteks Sumber Data</p>
                  <p className="text-[11px] text-[var(--gc-ink-muted)]">
                    Pilih sumber telemetri untuk seluruh halaman konsol.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setDataSource("LIVE_API");
                      setProjectMenuOpen(false);
                    }}
                    className={cn(
                      "gcui-focus min-h-[36px] rounded-[4px] border px-2.5 py-1.5 text-xs font-medium transition-colors",
                      dataSource === "LIVE_API"
                        ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
                        : "border-[var(--gc-border)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]",
                    )}
                  >
                    Live API MySQL
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDataSource("SIMULATOR");
                      setProjectMenuOpen(false);
                    }}
                    className={cn(
                      "gcui-focus min-h-[36px] rounded-[4px] border px-2.5 py-1.5 text-xs font-medium transition-colors",
                      dataSource === "SIMULATOR"
                        ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
                        : "border-[var(--gc-border)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]",
                    )}
                  >
                    Mode Simulator
                  </button>
                </div>

                {dataSource === "SIMULATOR" && (
                  <div className="border-t border-[var(--gc-border)] pt-2.5">
                    <p className="mb-1.5 text-[11px] font-medium text-[var(--gc-ink-muted)]">
                      Skala Simulasi Armada
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      {([3, 12] as const).map((scale) => (
                        <button
                          key={scale}
                          type="button"
                          onClick={() => {
                            setFleetScale(scale);
                            setProjectMenuOpen(false);
                          }}
                          className={cn(
                            "gcui-focus min-h-[34px] rounded-[4px] border px-2.5 py-1 text-xs font-medium",
                            fleetScale === scale
                              ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
                              : "border-[var(--gc-border)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]",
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
                      setProjectMenuOpen(false);
                      onNavigateView("config");
                    }}
                    className="gcui-focus flex w-full items-center justify-between rounded-[4px] px-2 py-1.5 text-xs font-medium text-[var(--gc-primary)] hover:bg-[var(--gc-hover)]"
                  >
                    <span>Pengaturan endpoint API & kalibrasi</span>
                    <ChevronDown className="h-3.5 w-3.5 -rotate-90" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </PopoverContent>
          </Popover>
        </div>

        {/* Center: Global Console Search Bar (Google Cloud signature search box) */}
        <div className="flex min-w-0 flex-1 justify-center px-1 sm:px-3">
          <button
            type="button"
            onClick={() => onSearchOpenChange(true)}
            aria-label="Cari sumber daya, unit kendaraan, atau halaman konsol"
            className="gcui-focus flex h-9 w-full max-w-[460px] items-center justify-between gap-2 rounded-[4px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] px-3 text-xs text-[var(--gc-ink-muted)] transition-colors hover:border-[var(--gc-border-strong)] hover:bg-[var(--gc-hover)]"
          >
            <span className="flex min-w-0 items-center gap-2">
              <Search className="h-4 w-4 shrink-0 text-[var(--gc-ink-muted)]" aria-hidden="true" />
              <span className="truncate">Cari unit, bay, VIN, DTC, atau menu...</span>
            </span>
            <kbd className="hidden rounded-[3px] border border-[var(--gc-border)] bg-[var(--gc-surface)] px-1.5 py-0.5 gcui-mono text-[11px] font-medium text-[var(--gc-ink-secondary)] sm:inline-block">
              /
            </kbd>
          </button>
        </div>

        {/* Right: Sync Status + Refresh + Theme Toggle + Link to Classic HMI */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <div className="hidden items-center gap-1.5 lg:flex">
            <GcuiStatusPill
              label={lastSyncTime ? `${syncLabel} · ${lastSyncTime}` : syncLabel}
              tone={syncTone}
              icon={dataSource === "LIVE_API" ? "radio" : "dot"}
              mono
            />
          </div>

          {dataSource === "LIVE_API" && (
            <button
              type="button"
              onClick={pollNow}
              title="Ambil data terbaru dari server"
              aria-label="Segarkan data telemetri"
              className="gcui-focus inline-flex h-10 w-10 items-center justify-center rounded-[4px] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]"
            >
              <RefreshCw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={gcuiTheme === "light" ? "Aktifkan mode gelap" : "Aktifkan mode terang"}
            title={gcuiTheme === "light" ? "Beralih ke Dark Console" : "Beralih ke Light Console"}
            className="gcui-focus inline-flex h-10 w-10 items-center justify-center rounded-[4px] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]"
          >
            {gcuiTheme === "light" ? (
              <Moon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Sun className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            )}
          </button>

          <a
            href="/dashboard"
            className="gcui-focus hidden min-h-[34px] items-center gap-1.5 rounded-[4px] border border-[var(--gc-border)] bg-[var(--gc-surface)] px-2.5 py-1 text-xs font-medium text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)] sm:inline-flex"
            title="Buka tampilan HMI klasik"
          >
            <span>HMI Klasik</span>
            <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          </a>
        </div>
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
              Cari unit armada Mitsubishi, nomor bay, VIN, atau berpindah ke halaman konsol.
            </DialogDescription>
          </DialogHeader>
          <Command className="bg-[var(--gc-surface)] text-[var(--gc-ink)]">
            <CommandInput
              placeholder="Ketik unit ID, model, bay, VIN, atau nama halaman..."
              className="text-sm text-[var(--gc-ink)] placeholder:text-[var(--gc-ink-muted)]"
            />
            <CommandList className="max-h-[360px] p-1.5">
              <CommandEmpty className="py-8 text-center text-xs text-[var(--gc-ink-muted)]">
                Tidak ada unit atau halaman yang cocok.
              </CommandEmpty>

              <CommandGroup heading="Unit Kendaraan">
                {units.map((u) => (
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
                      <Cpu className="h-4 w-4 shrink-0 text-[var(--gc-primary)]" />
                      <div className="min-w-0">
                        <p className="truncate font-medium text-[var(--gc-ink)]">
                          {u.model} {u.trim} · {u.bay}
                        </p>
                        <p className="truncate gcui-mono text-[11px] text-[var(--gc-ink-muted)]">
                          {u.unit_id} · VIN {u.vin}
                        </p>
                      </div>
                    </div>
                    <span className="gcui-mono shrink-0 text-xs font-medium text-[var(--gc-ink-secondary)]">
                      {u.telemetry.v_bat.toFixed(2)} V
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>

              <CommandSeparator className="my-1 bg-[var(--gc-border)]" />

              <CommandGroup heading="Halaman Konsol">
                {GCUI_NAV_GROUPS.flatMap((g) => g.items).map((item) => (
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
                      <Server className="h-4 w-4 shrink-0 text-[var(--gc-ink-muted)]" />
                      <div>
                        <p className="font-medium text-[var(--gc-ink)]">{item.label}</p>
                        <p className="text-[11px] text-[var(--gc-ink-muted)]">{item.description}</p>
                      </div>
                    </div>
                  </CommandItem>
                ))}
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
