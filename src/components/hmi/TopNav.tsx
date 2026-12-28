import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Bot,
  Check,
  ChevronDown,
  Command,
  ExternalLink,
  HelpCircle,
  Home,
  Maximize2,
  Minimize2,
  Monitor,
  Moon,
  MoreHorizontal,
  PanelsTopLeft,
  Settings2,
  Sun,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Link } from "@tanstack/react-router";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { getUnitConnectionState } from "@/data/mockTelemetry";
import { type GuideTrackId } from "@/data/webGuideSteps";
import {
  OrionBranchContextControl,
  OrionSessionControls,
} from "@/components/auth/OrionSessionControls";
import { OrionAssistantDrawer } from "@/components/shared/OrionAssistantDrawer";
import { useAuth } from "@/context/auth-store";
import { useDashboardUi } from "@/context/dashboard-ui-store";
import { useTelemetry, type ModuleId } from "@/context/TelemetryContext";
import { useTheme } from "@/context/theme-store";
import { useFullscreen } from "@/hooks/useFullscreen";
import { useSafeNavigate } from "@/hooks/useSafeNavigate";
import {
  buildCrossUiSwitchPath,
  DASHBOARD_UI_OPTIONS,
  getCrossUiContextLabel,
  getDashboardUiMeta,
} from "@/lib/dashboard-ui-preference";
import {
  loadCommandPaletteModal,
  loadWebGuideOverlay,
  loadWebHelpModal,
  prefetchCommandPalette,
  prefetchHmiModule,
  prefetchWebHelp,
} from "@/lib/hmi-module-loaders";
import { OrionLogo } from "./OrionLogo";
import { Led } from "./primitives";
import { ThemeToggle } from "./ThemeToggle";
import { computeAvgValidRssi } from "@/lib/telemetry-formatters";
import { cn } from "@/lib/utils";
import * as m from "motion/react-m";
import { DURATION, EASE_SMOOTH, SPRING_PILL, SPRING_TAB } from "@/lib/motion-tokens";

const CommandPaletteModal = lazy(loadCommandPaletteModal);
const WebHelpModal = lazy(loadWebHelpModal);
const WebGuideOverlay = lazy(loadWebGuideOverlay);

const MODULES: { id: ModuleId; label: string }[] = [
  { id: "01", label: "Topologi & Transduser" },
  { id: "02", label: "Armada & PDI" },
  { id: "03", label: "Antrean Pemanasan" },
  { id: "04", label: "OBD-II Diagnostik" },
  { id: "05", label: "Presensi & Log" },
  { id: "06", label: "Konfigurasi Node" },
  { id: "07", label: "DTC Diagnostics" },
];

/**
 * Pure Web Audio API dual-tone industrial instrument chime (880 Hz -> 660 Hz, 120ms each, gain = 0.08).
 * Zero external audio assets required; safe in SSR and headless test environments.
 */
function playIndustrialAlarmChime(mode: "CONFIRM" | "CRITICAL"): void {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const scheduleTone = (freq: number, startOffset: number, durationSec: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + startOffset);

      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.08, now + startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + durationSec);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + durationSec);
    };

    if (mode === "CONFIRM") {
      scheduleTone(660, 0, 0.09);
      scheduleTone(880, 0.1, 0.09);
    } else {
      scheduleTone(880, 0, 0.12);
      scheduleTone(660, 0.14, 0.12);
    }

    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 500);
  } catch {
    // Ignore audio context blocks in restricted environments
  }
}

export function TopNav() {
  const {
    activeModule,
    setActiveModule,
    dataSource,
    setDataSource,
    apiUrl,
    setApiUrl,
    apiStatus,
    lastSyncTime,
    lastSyncedAt,
    isOfflineSnapshot,
    pollNow,
    selected,
    fleetScale,
    units,
    configs,
  } = useTelemetry();

  const { primaryUi, isSaving: isSavingUi, setPrimaryUi } = useDashboardUi();
  const { isAuthenticated, hasPermission } = useAuth();
  const canManageGlobalUi = hasPermission("ui.global.manage");
  const { createLinkClickHandler } = useSafeNavigate();

  const [alarmArmed, setAlarmArmed] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandMounted, setCommandMounted] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpMounted, setHelpMounted] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideMounted, setGuideMounted] = useState(false);
  const [guideTrack, setGuideTrack] = useState<GuideTrackId>("overview");
  const [uiMenuOpen, setUiMenuOpen] = useState(false);
  const [mobileOverflowOpen, setMobileOverflowOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [uiMenuFeedback, setUiMenuFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const { theme, toggleTheme } = useTheme();

  // Auto-close mobile overflow popover when switching module or resizing to desktop (>= 640px)
  useEffect(() => {
    setMobileOverflowOpen(false);
  }, [activeModule]);

  useEffect(() => {
    if (!mobileOverflowOpen || typeof window === "undefined") return;
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(min-width: 640px)");
    const onChange = (e: MediaQueryListEvent) => {
      if (e.matches) setMobileOverflowOpen(false);
    };
    if (mq.matches) setMobileOverflowOpen(false);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, [mobileOverflowOpen]);
  const isLight = theme === "light";
  const lastChimeRef = useRef<number>(0);
  const hydratedRef = useRef(false);
  useEffect(() => {
    hydratedRef.current = true;
  }, []);
  const {
    isFullscreen,
    isSupported: isFullscreenSupported,
    enter: enterFullscreen,
    exit: exitFullscreen,
  } = useFullscreen();

  const openHelpModal = useCallback(() => {
    setHelpMounted(true);
    setHelpOpen(true);
  }, []);

  const startWebGuide = useCallback(
    (trackId?: GuideTrackId) => {
      setHelpOpen(false);
      setGuideTrack(trackId ?? activeModule);
      setGuideMounted(true);
      setGuideOpen(true);
    },
    [activeModule],
  );

  const hasCriticalCondition = units.some((u) => {
    const critV = configs[u.unit_id]?.crit_v ?? 11.8;
    return u.telemetry.crit_alert || u.telemetry.v_bat < critV || u.telemetry.dtc_cnt > 0;
  });

  const toggleAlarm = useCallback(() => {
    setAlarmArmed((prev) => {
      const next = !prev;
      if (next) {
        playIndustrialAlarmChime(hasCriticalCondition ? "CRITICAL" : "CONFIRM");
        lastChimeRef.current = Date.now();
      }
      return next;
    });
  }, [hasCriticalCondition]);

  useEffect(() => {
    if (!alarmArmed || !hasCriticalCondition) return;

    const interval = setInterval(() => {
      const now = Date.now();
      if (now - lastChimeRef.current >= 5500) {
        playIndustrialAlarmChime("CRITICAL");
        lastChimeRef.current = now;
      }
    }, 2000);

    return () => clearInterval(interval);
  }, [alarmArmed, hasCriticalCondition]);

  // Global keyboard shortcuts: Ctrl+K / Cmd+K (Command Palette), ? (Web Help) & Alt+1..Alt+6 (Switch Module)
  useEffect(() => {
    const isEditableTarget = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      if (!el) return false;
      const tag = el.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandMounted(true);
        setCommandOpen((prev) => !prev);
        return;
      }

      if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key === "?" && !isEditableTarget(e.target)) {
        e.preventDefault();
        openHelpModal();
        return;
      }

      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        if (isEditableTarget(e.target)) {
          return;
        }
        const keyMap: Record<string, ModuleId> = {
          "1": "01",
          "2": "02",
          "3": "03",
          "4": "04",
          "5": "05",
          "6": "06",
          "7": "07",
        };
        const mod = keyMap[e.key];
        if (mod) {
          e.preventDefault();
          setActiveModule(mod);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setActiveModule, openHelpModal]);

  const live = dataSource === "LIVE_API";
  const statusClass = !live
    ? "text-muted-foreground"
    : apiStatus === "CONNECTED"
      ? "text-emerald"
      : "text-amber";

  const inYardUnits = units.filter((u) => u.in_yard);
  const activeDtcUnitCount = units.filter(
    (u) => (u.telemetry.dtc_cnt ?? 0) > 0 || Boolean(u.telemetry.dtc && u.telemetry.dtc !== "NONE"),
  ).length;
  const activeOnlineUnits = units.filter((u) => getUnitConnectionState(u, live).isOnline);
  const onlineCount = activeOnlineUnits.length;
  const totalCount = units.length;
  const rssiSource = inYardUnits.length > 0 ? inYardUnits : units;
  const avgRssi = computeAvgValidRssi(rssiSource);
  const avgRssiLabel = avgRssi !== null ? `${avgRssi} dBm` : "-- dBm";

  const apTone: "emerald" | "amber" | "crimson" =
    inYardUnits.length === 0 && onlineCount === 0
      ? "crimson"
      : onlineCount < totalCount
        ? "amber"
        : "emerald";

  const apLabel =
    onlineCount === 0
      ? inYardUnits.length > 0
        ? `Yard AP (0/${totalCount} Live · ${inYardUnits.length} Deep Sleep, ${avgRssiLabel})`
        : `Yard AP (0/${totalCount} Online)`
      : `Yard AP (${onlineCount}/${totalCount} Online, Avg ${avgRssiLabel})`;

  const apLabelMobile =
    onlineCount === 0 && inYardUnits.length > 0
      ? `AP 0/${totalCount} (Sleep)`
      : `AP ${onlineCount}/${totalCount}`;

  const sourceShortLabel = live
    ? apiStatus === "CONNECTING"
      ? "SYNC"
      : isOfflineSnapshot
        ? "OFF"
        : "LIVE"
    : "SIM";
  const sourceDotTone: "emerald" | "amber" | "crimson" = live
    ? apiStatus === "CONNECTING"
      ? "amber"
      : isOfflineSnapshot
        ? "crimson"
        : "emerald"
    : "amber";
  const sourceTooltip = live
    ? `${apLabel} · ${inYardUnits.length}/${totalCount} di Yard · Klik untuk kembali ke simulator`
    : `Mode Simulator · ${inYardUnits.length}/${totalCount} di Yard · Klik untuk polling Live API`;

  const gcuiSwitchHref = buildCrossUiSwitchPath("gcui", {
    unitId: selected.unit_id,
    moduleId: activeModule,
    dataSource,
    fleetScale,
  });
  const targetGcuiLabel = getCrossUiContextLabel("gcui", { moduleId: activeModule });
  const primaryMeta = getDashboardUiMeta(primaryUi);
  const alternateUi = primaryUi === "classic" ? "gcui" : "classic";
  const alternateMeta = getDashboardUiMeta(alternateUi);

  return (
    <>
      <header className="hmi-nav sticky top-0 z-40 shrink-0 border-b border-hairline bg-background pt-[env(safe-area-inset-top,0px)]">
        <div className="flex flex-nowrap items-center justify-between gap-2 px-2.5 py-1.5 sm:px-4 md:px-5">
          {/* Zone 1 (Left): Brand + Branch context */}
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Link
              to="/"
              className="group flex min-h-[40px] shrink-0 items-center gap-2 transition-opacity active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[36px]"
              aria-label="ORION: Kembali ke beranda"
            >
              <OrionLogo variant="emblem" animated="idle" className="h-7 w-7 shrink-0" />
              <span className="whitespace-nowrap font-display text-sm font-semibold tracking-[0.06em] text-foreground sm:text-base">
                ORION
              </span>
            </Link>

            {isAuthenticated && (
              <>
                <span
                  className="hidden h-4 w-px shrink-0 bg-hairline md:block"
                  aria-hidden="true"
                />
                <OrionBranchContextControl
                  variant="classic"
                  onAfterBranchChange={pollNow}
                  className="hidden md:inline-flex"
                />
              </>
            )}
          </div>

          {/* Zone 2 (Right-Actions): Compact Search, Source Pill, AI, Docs, Cloud Console, Utilities */}
          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              data-guide-target="nav-tools"
              onClick={() => {
                setCommandMounted(true);
                setCommandOpen(true);
              }}
              onMouseEnter={prefetchCommandPalette}
              onFocus={prefetchCommandPalette}
              title="Buka Pencarian Cepat (Ctrl+K / Cmd+K)"
              aria-label="Buka Pencarian Cepat"
              className="orion-press flex min-h-[40px] min-w-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-[2px] border border-hairline bg-card/85 px-2 text-xs font-medium text-foreground transition-colors hover:border-input hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[36px] sm:min-w-[36px]"
            >
              <Command
                size={15}
                strokeWidth={1.5}
                className="shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <kbd className="hidden rounded-[2px] border border-hairline bg-background px-1 py-0.5 num text-[11px] font-normal leading-none text-muted-foreground xl:inline">
                Ctrl+K
              </kbd>
            </button>

            <div className="flex items-center overflow-hidden rounded-[2px] border border-hairline bg-card/85 divide-x divide-hairline">
              <button
                type="button"
                data-guide-target="nav-status"
                onClick={() => setDataSource(live ? "SIMULATOR" : "LIVE_API")}
                title={sourceTooltip}
                aria-label={sourceTooltip}
                className="flex min-h-[40px] cursor-pointer items-center gap-1.5 px-2.5 num text-xs font-semibold text-foreground whitespace-nowrap transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:min-h-[36px]"
              >
                <span
                  className={
                    sourceShortLabel === "LIVE" ? "orion-live-dot inline-flex" : "inline-flex"
                  }
                >
                  <Led tone={sourceDotTone} />
                </span>
                <m.span
                  key={sourceShortLabel}
                  initial={hydratedRef.current ? { opacity: 0, y: -4 } : false}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: DURATION.quick, ease: EASE_SMOOTH }}
                >
                  {sourceShortLabel}
                </m.span>
              </button>

              <Popover>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    aria-label="Pengaturan endpoint Live API"
                    title="Pengaturan endpoint Live API"
                    className="hidden sm:grid min-h-[44px] min-w-[40px] md:min-h-[36px] md:min-w-[34px] cursor-pointer place-items-center text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                  >
                    <Settings2 size={15} strokeWidth={1.5} aria-hidden="true" />
                  </button>
                </PopoverTrigger>
                <PopoverContent
                  align="end"
                  className="w-80 rounded-[6px] border-hairline bg-card p-4"
                >
                  <label htmlFor="orion-api-endpoint" className="label-hmi mb-2 block">
                    Endpoint ORION Live API
                  </label>
                  <input
                    id="orion-api-endpoint"
                    value={apiUrl}
                    onChange={(e) => setApiUrl(e.target.value)}
                    spellCheck={false}
                    className="min-h-[44px] w-full rounded-[4px] border border-input bg-background px-3 py-2 num text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                  <div className="mt-3 space-y-2 num text-xs">
                    <div className="flex justify-between gap-3">
                      <span className="text-muted-foreground">Mode</span>
                      <span>{live ? "LIVE_API" : "SIMULATOR"}</span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-muted-foreground">Status</span>
                      <span className={statusClass}>
                        {isOfflineSnapshot ? "Cache Offline" : apiStatus}
                      </span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-muted-foreground">Sinkronisasi</span>
                      <span>{lastSyncTime ?? "--"}</span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-muted-foreground">Cache snapshot</span>
                      <span className="text-foreground">{lastSyncedAt ?? "Belum ada"}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!live}
                    onClick={pollNow}
                    className="mt-3 min-h-[44px] w-full cursor-pointer rounded-[4px] border border-input py-2 text-xs font-medium text-foreground transition-colors hover:border-foreground/60 hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Cek Koneksi
                  </button>
                  <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                    {live
                      ? "Polling otomatis setiap 3 detik saat tab aktif (batas tunggu 2,5 detik). Saat gagal, snapshot lokal terakhir tetap dipertahankan."
                      : "Aktifkan mode Live API untuk melakukan polling endpoint MySQL setiap 3 detik."}
                  </p>
                </PopoverContent>
              </Popover>
            </div>

            <button
              type="button"
              data-guide-target="nav-ap-alarm"
              onClick={toggleAlarm}
              aria-pressed={alarmArmed}
              aria-label={
                alarmArmed ? "Alarm Audio Aktif (Klik untuk Bisukan)" : "Aktifkan Alarm Suara"
              }
              title={
                alarmArmed
                  ? "Alarm Audio Aktif (Klik untuk Bisukan)"
                  : "Aktifkan Peringatan Suara Kritis (880Hz/660Hz)"
              }
              className={cn(
                "hidden sm:inline-flex min-h-[36px] min-w-[36px] cursor-pointer items-center justify-center gap-1 rounded-[2px] border px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                alarmArmed
                  ? hasCriticalCondition
                    ? "border-crimson/60 bg-crimson/15 text-crimson"
                    : "border-emerald/50 bg-emerald/10 text-emerald"
                  : "border-transparent bg-transparent text-muted-foreground hover:bg-secondary hover:text-foreground",
              )}
            >
              {alarmArmed ? (
                <Volume2 size={15} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
              ) : (
                <VolumeX size={15} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
              )}
              {alarmArmed && hasCriticalCondition && <Led tone="crimson" />}
            </button>

            {/* Secondary flat utility strip */}
            <div className="flex items-center gap-1 sm:border-l sm:border-hairline sm:pl-1.5">
              <div className="hidden sm:inline-flex items-center overflow-hidden rounded-[2px] border border-hairline bg-card/85 divide-x divide-hairline">
                <a
                  href={gcuiSwitchHref}
                  onClick={createLinkClickHandler(gcuiSwitchHref)}
                  title={`Buka Google Cloud Console (${targetGcuiLabel} · ${selected.bay})`}
                  aria-label="Buka Google Cloud Console UI"
                  className="inline-flex min-h-[36px] cursor-pointer items-center justify-center gap-1.5 px-2 text-xs font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset lg:px-2.5"
                >
                  <PanelsTopLeft
                    size={15}
                    strokeWidth={1.5}
                    className="shrink-0"
                    aria-hidden="true"
                  />
                  <span className="hidden lg:inline whitespace-nowrap">Cloud Console</span>
                </a>
                <Popover
                  open={uiMenuOpen}
                  onOpenChange={(open) => {
                    setUiMenuOpen(open);
                    if (!open) setUiMenuFeedback(null);
                  }}
                >
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      aria-label="Opsi antarmuka dan UI utama"
                      title="Pilih UI Utama atau pindah ke Cloud Console"
                      className="grid min-h-[44px] min-w-[32px] md:min-h-[36px] md:min-w-[28px] cursor-pointer place-items-center text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                    >
                      <ChevronDown size={14} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent
                    align="end"
                    className="w-80 rounded-[6px] border-hairline bg-card p-3.5 text-foreground space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-hairline pb-2">
                      <span className="font-display text-xs font-semibold text-foreground">
                        Antarmuka Dashboard
                      </span>
                      <span className="rounded-[4px] border border-emerald/40 bg-emerald/15 px-2 py-0.5 text-xs font-medium text-emerald">
                        UI Utama: {primaryMeta.shortLabel}
                      </span>
                    </div>

                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Membawa unit <strong className="text-foreground">{selected.bay}</strong> (
                      {selected.unit_id}) ke{" "}
                      <strong className="text-foreground">{targetGcuiLabel}</strong>.
                    </p>

                    {uiMenuFeedback && (
                      <div
                        role="status"
                        className={cn(
                          "rounded-[4px] border px-2.5 py-2 text-xs",
                          uiMenuFeedback.ok
                            ? "border-emerald/40 bg-emerald/10 text-emerald"
                            : "border-amber/40 bg-amber/10 text-amber",
                        )}
                      >
                        {uiMenuFeedback.text}
                      </div>
                    )}

                    <div className="space-y-2">
                      {DASHBOARD_UI_OPTIONS.map((opt) => {
                        const isPrimary = primaryUi === opt.id;
                        return (
                          <div
                            key={opt.id}
                            className={cn(
                              "rounded-[4px] border p-2.5 text-xs",
                              isPrimary
                                ? "border-crimson/60 bg-crimson/[0.06]"
                                : "border-hairline bg-background/60",
                            )}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-display font-medium text-foreground">
                                {opt.label}
                              </span>
                              {isPrimary && (
                                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald">
                                  <Check size={12} aria-hidden="true" />
                                  Utama
                                </span>
                              )}
                            </div>
                            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isPrimary || isSavingUi || !canManageGlobalUi}
                                title={
                                  !canManageGlobalUi
                                    ? "Hanya Super Admin yang dapat mengubah UI utama global"
                                    : undefined
                                }
                                onClick={async () => {
                                  const res = await setPrimaryUi(opt.id, {
                                    ...(live ? { apiUrl } : {}),
                                    updatedBy: "Classic Header Switcher",
                                  });
                                  setUiMenuFeedback({
                                    ok: res.syncedGlobal,
                                    text: `${opt.label}: ${res.message}`,
                                  });
                                }}
                                className={cn(
                                  "min-h-[32px] cursor-pointer rounded-[4px] px-2.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                                  isPrimary
                                    ? "border border-hairline bg-secondary text-muted-foreground"
                                    : "bg-foreground text-background hover:bg-foreground/90",
                                )}
                              >
                                {isPrimary ? "UI Utama Aktif" : "Jadikan UI Utama"}
                              </button>
                              {opt.id === "gcui" && (
                                <a
                                  href={gcuiSwitchHref}
                                  onClick={createLinkClickHandler(gcuiSwitchHref, () =>
                                    setUiMenuOpen(false),
                                  )}
                                  className="inline-flex min-h-[32px] items-center gap-1 rounded-[4px] border border-input bg-card px-2.5 text-xs font-medium text-foreground hover:bg-secondary"
                                >
                                  <span>Buka sekarang</span>
                                  <ExternalLink size={11} aria-hidden="true" />
                                </a>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-hairline pt-2 text-xs">
                      <a
                        href="/"
                        onClick={createLinkClickHandler("/", () => setUiMenuOpen(false))}
                        className="inline-flex items-center gap-1 rounded-[4px] px-1.5 py-1 font-medium text-muted-foreground hover:bg-secondary hover:text-foreground"
                      >
                        <Home size={13} aria-hidden="true" />
                        <span>Beranda (/)</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          setUiMenuOpen(false);
                          setActiveModule("06");
                        }}
                        className="cursor-pointer rounded-[4px] px-1.5 py-1 font-medium text-foreground hover:bg-secondary"
                      >
                        Pengaturan UI (Menu 06)
                      </button>
                    </div>
                  </PopoverContent>
                </Popover>
              </div>

              <a
                href="/docs/"
                title="Dokumen Teknis ORION (/docs/)"
                aria-label="Dokumen Teknis"
                className="hidden sm:inline-flex min-h-[36px] min-w-[36px] cursor-pointer items-center justify-center gap-1.5 rounded-[2px] border border-transparent px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <BookOpen size={15} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
                <span className="hidden 2xl:inline whitespace-nowrap">Dokumen Teknis</span>
              </a>

              <button
                type="button"
                data-guide-target="nav-docs-help"
                onClick={openHelpModal}
                onMouseEnter={prefetchWebHelp}
                onFocus={prefetchWebHelp}
                title="Buka Bantuan Penggunaan Web (?)"
                aria-label="Buka bantuan penggunaan web"
                className="hidden min-h-[36px] min-w-[36px] cursor-pointer items-center justify-center rounded-[2px] border border-transparent px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:inline-flex"
              >
                <HelpCircle size={15} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => setAssistantOpen(true)}
                aria-label="Asisten AI"
                title="Asisten AI ORION"
                className="hidden min-h-[36px] shrink-0 cursor-pointer items-center gap-1.5 rounded-[2px] border border-hairline bg-card/85 px-2 text-xs font-medium text-foreground transition-colors active:scale-[0.98] hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:inline-flex lg:px-2.5"
              >
                <Bot size={15} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
                <span className="hidden whitespace-nowrap lg:inline">Asisten AI</span>
              </button>

              {isFullscreenSupported && (
                <button
                  id="fullscreen-toggle"
                  type="button"
                  onClick={isFullscreen ? exitFullscreen : enterFullscreen}
                  title={isFullscreen ? "Keluar layar penuh" : "Masuk layar penuh"}
                  aria-label={isFullscreen ? "Keluar layar penuh" : "Masuk layar penuh"}
                  className="hidden sm:grid min-h-[36px] min-w-[36px] cursor-pointer place-items-center rounded-[2px] border border-transparent text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {isFullscreen ? (
                    <Minimize2 size={15} strokeWidth={1.5} aria-hidden="true" />
                  ) : (
                    <Maximize2 size={15} strokeWidth={1.5} aria-hidden="true" />
                  )}
                </button>
              )}

              {/* Zone 3 (Account & System): Theme toggle + Role badge + Explicit Logout */}
              <div className="flex shrink-0 items-center gap-1.5 border-l border-hairline pl-2">
                <ThemeToggle variant="ghost" className="hidden sm:inline-flex" />
                <OrionSessionControls
                  variant="classic"
                  showBranch={false}
                  onAfterBranchChange={pollNow}
                />
              </div>

              {/* Mobile overflow menu for secondary controls */}
              <Popover open={mobileOverflowOpen} onOpenChange={setMobileOverflowOpen}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    aria-label="Menu utilitas lainnya"
                    title="Menu utilitas lainnya"
                    className="orion-press grid sm:hidden min-h-[40px] min-w-[40px] cursor-pointer place-items-center rounded-[2px] border border-transparent text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <MoreHorizontal size={18} strokeWidth={1.5} aria-hidden="true" />
                  </button>
                </PopoverTrigger>
                <PopoverContent
                  align="end"
                  className="orion-modal-in w-72 rounded-[2px] border-hairline bg-card p-3 space-y-2.5 sm:hidden"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-hairline pb-2 text-xs">
                    <span className="flex items-center gap-1.5 num text-foreground">
                      {apTone !== "emerald" && <Led tone={apTone} />}
                      {apLabelMobile}
                    </span>
                    <span className="num text-muted-foreground">
                      {inYardUnits.length}/{totalCount} di Yard
                    </span>
                  </div>

                  <OrionBranchContextControl
                    variant="classic"
                    onAfterBranchChange={() => {
                      pollNow();
                      setMobileOverflowOpen(false);
                    }}
                    className="w-full"
                  />

                  <div className="grid grid-cols-2 gap-1.5 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setMobileOverflowOpen(false);
                        setAssistantOpen(true);
                      }}
                      className="orion-press col-span-2 flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-[2px] border border-hairline bg-background px-2.5 py-1.5 font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Bot size={15} strokeWidth={1.5} aria-hidden="true" />
                      <span>Asisten AI ORION</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        toggleAlarm();
                        setMobileOverflowOpen(false);
                      }}
                      aria-pressed={alarmArmed}
                      className={cn(
                        "orion-press flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-[2px] border px-2.5 py-1.5 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        alarmArmed
                          ? hasCriticalCondition
                            ? "border-crimson/60 bg-crimson/15 text-crimson"
                            : "border-emerald/50 bg-emerald/10 text-emerald"
                          : "border-hairline bg-background text-foreground hover:bg-secondary",
                      )}
                    >
                      {alarmArmed ? (
                        <Volume2 size={15} strokeWidth={1.5} aria-hidden="true" />
                      ) : (
                        <VolumeX size={15} strokeWidth={1.5} aria-hidden="true" />
                      )}
                      <span>{alarmArmed ? "Alarm Aktif" : "Alarm Senyap"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        toggleTheme();
                        setMobileOverflowOpen(false);
                      }}
                      className="orion-press flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-[2px] border border-hairline bg-background px-2.5 py-1.5 font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {isLight ? (
                        <Moon size={15} strokeWidth={1.5} aria-hidden="true" />
                      ) : (
                        <Sun size={15} strokeWidth={1.5} aria-hidden="true" />
                      )}
                      <span>{isLight ? "Mode Gelap" : "Mode Terang"}</span>
                    </button>

                    <a
                      href="/docs/"
                      onClick={() => setMobileOverflowOpen(false)}
                      className="orion-press flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-[2px] border border-hairline bg-background px-2.5 py-1.5 font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <BookOpen size={15} strokeWidth={1.5} aria-hidden="true" />
                      <span>Docs</span>
                    </a>

                    <button
                      type="button"
                      onClick={() => {
                        setMobileOverflowOpen(false);
                        openHelpModal();
                      }}
                      className="orion-press flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-[2px] border border-hairline bg-background px-2.5 py-1.5 font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <HelpCircle size={15} strokeWidth={1.5} aria-hidden="true" />
                      <span>Bantuan Web</span>
                    </button>

                    <a
                      href={gcuiSwitchHref}
                      onClick={createLinkClickHandler(gcuiSwitchHref, () =>
                        setMobileOverflowOpen(false),
                      )}
                      className="orion-press flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-[2px] border border-hairline bg-background px-2.5 py-1.5 font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <PanelsTopLeft size={15} strokeWidth={1.5} aria-hidden="true" />
                      <span>Cloud Console</span>
                    </a>

                    {isFullscreenSupported && (
                      <button
                        type="button"
                        onClick={() => {
                          setMobileOverflowOpen(false);
                          if (isFullscreen) exitFullscreen();
                          else enterFullscreen();
                        }}
                        className="orion-press flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-[2px] border border-hairline bg-background px-2.5 py-1.5 font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {isFullscreen ? (
                          <Minimize2 size={15} strokeWidth={1.5} aria-hidden="true" />
                        ) : (
                          <Maximize2 size={15} strokeWidth={1.5} aria-hidden="true" />
                        )}
                        <span>{isFullscreen ? "Keluar FS" : "Layar Penuh"}</span>
                      </button>
                    )}
                  </div>

                  <div className="border-t border-hairline pt-2 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">UI Utama:</span>
                      <span className="font-medium text-foreground">{primaryMeta.shortLabel}</span>
                    </div>
                    <button
                      type="button"
                      disabled={isSavingUi}
                      onClick={async () => {
                        const res = await setPrimaryUi(alternateUi, {
                          ...(live ? { apiUrl } : {}),
                          updatedBy: "Classic Mobile Drawer",
                        });
                        setUiMenuFeedback({
                          ok: res.syncedGlobal,
                          text: `${alternateMeta.label}: ${res.message}`,
                        });
                      }}
                      className="flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-[4px] border border-hairline bg-background px-2.5 py-1.5 font-medium text-foreground transition-colors hover:bg-secondary"
                    >
                      <Monitor size={15} strokeWidth={1.5} aria-hidden="true" />
                      <span>Jadikan {alternateMeta.shortLabel} Utama</span>
                    </button>
                    {uiMenuFeedback && (
                      <p className="text-xs text-muted-foreground">{uiMenuFeedback.text}</p>
                    )}
                  </div>

                  <div className="border-t border-hairline pt-2 space-y-2">
                    <label htmlFor="orion-api-endpoint-mobile" className="label-hmi block">
                      Endpoint Live API
                    </label>
                    <input
                      id="orion-api-endpoint-mobile"
                      value={apiUrl}
                      onChange={(e) => setApiUrl(e.target.value)}
                      spellCheck={false}
                      className="min-h-[44px] w-full rounded-[4px] border border-input bg-background px-3 py-1.5 num text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                    <button
                      type="button"
                      disabled={!live}
                      onClick={pollNow}
                      className="min-h-[44px] w-full cursor-pointer rounded-[4px] border border-input py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Cek Koneksi ({lastSyncTime ?? "--"})
                    </button>
                  </div>
                </PopoverContent>
              </Popover>
            </div>
          </div>
        </div>
        <div className="relative border-t border-hairline">
          <nav
            data-guide-target="module-tabs"
            aria-label="Navigasi modul dashboard"
            className="scrollbar-none flex overflow-x-auto border-hairline [mask-image:linear-gradient(to_right,black_calc(100%-20px),transparent)] lg:[mask-image:none]"
          >
            {MODULES.map((mod) => {
              const on = mod.id === activeModule;
              return (
                <button
                  key={mod.id}
                  type="button"
                  aria-current={on ? "page" : undefined}
                  onClick={() => setActiveModule(mod.id)}
                  onMouseEnter={() => prefetchHmiModule(mod.id)}
                  onFocus={() => prefetchHmiModule(mod.id)}
                  className={cn(
                    "relative flex min-h-[44px] shrink-0 cursor-pointer items-center gap-2 border-r border-hairline px-3.5 py-2 font-display text-xs transition-[color,background-color,transform] duration-150 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:px-4 md:px-5",
                    on
                      ? "font-semibold text-foreground"
                      : "bg-secondary/35 font-medium text-muted-foreground hover:bg-card/70 hover:text-foreground",
                  )}
                >
                  {on && (
                    <m.span
                      layoutId="module-tab-bg"
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 bg-card"
                      transition={SPRING_PILL}
                    />
                  )}
                  <span
                    className={cn(
                      "relative z-10 num font-medium transition-colors",
                      on ? "text-crimson" : "text-dim",
                    )}
                  >
                    {mod.id}
                  </span>
                  <span className="relative z-10">{mod.label}</span>
                  {mod.id === "07" && activeDtcUnitCount > 0 && (
                    <span className="num relative z-10 rounded-[2px] border border-crimson/50 bg-crimson/15 px-1.5 py-0.5 text-xs font-semibold text-crimson">
                      {activeDtcUnitCount}
                    </span>
                  )}
                  {on && (
                    <m.span
                      layoutId="module-tab-indicator"
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-0.5 bg-crimson"
                      transition={SPRING_TAB}
                    />
                  )}
                </button>
              );
            })}
          </nav>
        </div>
        {live && apiStatus === "CONNECTING" && (
          <div
            role="progressbar"
            aria-label="Menyinkronkan data telemetri"
            className="h-[2px] w-full overflow-hidden bg-hairline/40"
          >
            <div className="h-full hmi-progress-indeterminate" />
          </div>
        )}
      </header>

      {commandMounted && (
        <Suspense fallback={null}>
          <CommandPaletteModal
            open={commandOpen}
            onClose={() => setCommandOpen(false)}
            alarmArmed={alarmArmed}
            onToggleAlarm={toggleAlarm}
            onOpenHelp={openHelpModal}
            onStartGuide={startWebGuide}
          />
        </Suspense>
      )}

      {helpMounted && (
        <Suspense fallback={null}>
          <WebHelpModal
            open={helpOpen}
            onClose={() => setHelpOpen(false)}
            onStartGuide={startWebGuide}
          />
        </Suspense>
      )}

      {guideMounted && (
        <Suspense fallback={null}>
          <WebGuideOverlay
            open={guideOpen}
            initialTrack={guideTrack}
            onClose={() => setGuideOpen(false)}
          />
        </Suspense>
      )}
      <OrionAssistantDrawer
        open={assistantOpen}
        onOpenChange={setAssistantOpen}
        variant="classic"
      />
    </>
  );
}
