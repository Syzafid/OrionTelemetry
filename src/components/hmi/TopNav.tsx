import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Command,
  HelpCircle,
  Layers,
  Maximize2,
  Minimize2,
  Radio,
  Settings2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Link } from "@tanstack/react-router";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { getUnitConnectionState } from "@/data/mockTelemetry";
import { type GuideTrackId } from "@/data/webGuideSteps";
import { useTelemetry, type ModuleId } from "@/context/TelemetryContext";
import { useFullscreen } from "@/hooks/useFullscreen";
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
import { cn } from "@/lib/utils";
import * as m from "motion/react-m";
import { DURATION, EASE_STANDARD } from "@/lib/motion-tokens";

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
    units,
    configs,
  } = useTelemetry();

  const [alarmArmed, setAlarmArmed] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandMounted, setCommandMounted] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpMounted, setHelpMounted] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideMounted, setGuideMounted] = useState(false);
  const [guideTrack, setGuideTrack] = useState<GuideTrackId>("overview");
  const lastChimeRef = useRef<number>(0);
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
  const statusTone = !live ? "dim" : apiStatus === "CONNECTED" ? "emerald" : "amber";
  const statusClass = !live
    ? "text-muted-foreground"
    : apiStatus === "CONNECTED"
      ? "text-emerald"
      : "text-amber";

  const inYardUnits = units.filter((u) => u.in_yard);
  const activeOnlineUnits = units.filter((u) => getUnitConnectionState(u, live).isOnline);
  const onlineCount = activeOnlineUnits.length;
  const totalCount = units.length;
  const rssiSource = inYardUnits.length > 0 ? inYardUnits : units;
  const avgRssi =
    rssiSource.length > 0
      ? Math.round(
          rssiSource.reduce((acc, u) => acc + (u.telemetry?.rssi ?? -90), 0) / rssiSource.length,
        )
      : null;

  const apTone: "emerald" | "amber" | "crimson" =
    inYardUnits.length === 0 && onlineCount === 0
      ? "crimson"
      : onlineCount < totalCount
        ? "amber"
        : "emerald";
  const apToneClass =
    apTone === "crimson" ? "text-crimson" : apTone === "amber" ? "text-amber" : "text-emerald";

  const apLabel =
    onlineCount === 0
      ? inYardUnits.length > 0
        ? `Yard AP (0/${totalCount} Live · ${inYardUnits.length} Deep Sleep, ${avgRssi} dBm)`
        : `Yard AP (0/${totalCount} Online)`
      : `Yard AP (${onlineCount}/${totalCount} Online, Avg ${avgRssi} dBm)`;

  const apLabelMobile =
    onlineCount === 0 && inYardUnits.length > 0
      ? `AP 0/${totalCount} (Sleep)`
      : `AP ${onlineCount}/${totalCount}`;

  return (
    <>
      <header className="hmi-nav sticky top-0 z-40 shrink-0 border-b border-hairline bg-background/95 backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4 md:px-5">
          <Link
            to="/"
            className="flex min-h-[44px] items-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="ORION: Kembali ke beranda"
          >
            <OrionLogo variant="icon" animateDraw className="h-8 w-8 shrink-0" />
            <div className="leading-tight">
              <div className="font-display text-sm sm:text-base font-medium tracking-[0.06em] text-foreground">
                ORION
              </div>
              <div className="hidden 2xl:block text-xs text-muted-foreground">
                Sistem Monitoring Baterai &amp; Telemetri Stock Yard
              </div>
              <div className="block 2xl:hidden text-xs text-muted-foreground">
                Telemetri Stock Yard
              </div>
            </div>
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            {/* Passive telemetry status inline (no interactive button box) */}
            <div className="hidden sm:flex items-center gap-3 px-2 text-xs text-muted-foreground">
              <div className="flex items-center gap-2">
                <Radio
                  size={16}
                  strokeWidth={1.5}
                  className={cn("shrink-0", apToneClass)}
                  aria-hidden="true"
                />
                <span className="num text-foreground hidden xl:inline">{apLabel}</span>
                <span className="num text-foreground inline xl:hidden">{apLabelMobile}</span>
                <Led tone={apTone} />
              </div>
              <div
                className="hidden md:flex items-center gap-1.5 border-l border-hairline pl-3 num"
                title={`Unit di area yard: ${inYardUnits.length} dari ${totalCount} unit terdaftar`}
              >
                <Layers
                  size={16}
                  strokeWidth={1.5}
                  className="shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <span>
                  {inYardUnits.length}/{totalCount} di Yard
                </span>
              </div>
            </div>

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
              className="flex min-h-[44px] md:min-h-[36px] cursor-pointer items-center gap-2 rounded-[4px] border border-hairline bg-card/80 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-input hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Command
                size={16}
                strokeWidth={1.5}
                className="shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <span className="hidden md:inline">Cari Cepat</span>
              <kbd className="hidden sm:inline rounded-[4px] border border-hairline bg-background px-1.5 py-0.5 num text-[11px] font-normal text-muted-foreground">
                Ctrl+K
              </kbd>
            </button>

            <a
              href="/docs/"
              title="Buka Dokumentasi Teknis ORION (/docs/)"
              aria-label="Dokumentasi Teknis ORION"
              className="flex min-h-[44px] md:min-h-[36px] cursor-pointer items-center gap-2 rounded-[4px] border border-hairline bg-card/80 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:border-input hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <BookOpen size={16} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
              <span className="hidden lg:inline">Docs</span>
            </a>

            <button
              type="button"
              data-guide-target="nav-docs-help"
              onClick={openHelpModal}
              onMouseEnter={prefetchWebHelp}
              onFocus={prefetchWebHelp}
              title="Buka Bantuan Penggunaan Web (?)"
              aria-label="Buka bantuan penggunaan web"
              className="flex min-h-[44px] md:min-h-[36px] cursor-pointer items-center gap-2 rounded-[4px] border border-hairline bg-card/80 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:border-input hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <HelpCircle size={16} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
              <span className="hidden lg:inline">Bantuan</span>
            </button>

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
                "flex min-h-[44px] md:min-h-[36px] cursor-pointer items-center gap-2 rounded-[4px] border px-2.5 sm:px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                alarmArmed
                  ? hasCriticalCondition
                    ? "border-crimson/60 bg-crimson/15 text-crimson"
                    : "border-emerald/50 bg-emerald/10 text-emerald"
                  : "border-hairline bg-card/80 text-muted-foreground hover:border-input hover:bg-secondary hover:text-foreground",
              )}
            >
              {alarmArmed ? (
                <Volume2 size={16} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
              ) : (
                <VolumeX size={16} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">Alarm ({alarmArmed ? "Aktif" : "Senyap"})</span>
              {alarmArmed && hasCriticalCondition && <Led tone="crimson" />}
            </button>

            <button
              type="button"
              data-guide-target="nav-status"
              onClick={() => setDataSource(live ? "SIMULATOR" : "LIVE_API")}
              title={live ? "Kembali ke simulator sandbox" : "Polling live API setiap 3 detik"}
              className="flex min-h-[44px] md:min-h-[36px] cursor-pointer items-center gap-2 rounded-[4px] border border-hairline bg-card/80 px-2.5 sm:px-3 py-1.5 num text-xs font-medium text-foreground transition-colors hover:border-input hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Led tone={statusTone} />
              <m.span
                key={
                  live
                    ? apiStatus === "CONNECTING"
                      ? "connecting"
                      : isOfflineSnapshot
                        ? "offline"
                        : "live"
                    : "sim"
                }
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: DURATION.quick, ease: EASE_STANDARD }}
              >
                {live
                  ? apiStatus === "CONNECTING"
                    ? "Menghubungkan..."
                    : isOfflineSnapshot
                      ? "Cache Offline"
                      : "Live API"
                  : "Mode Simulasi"}
              </m.span>
            </button>

            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  aria-label="Pengaturan endpoint Live API"
                  title="Pengaturan endpoint Live API"
                  className="grid min-h-[44px] min-w-[44px] md:min-h-[36px] md:min-w-[36px] cursor-pointer place-items-center rounded-[4px] border border-hairline bg-card/80 text-muted-foreground transition-colors hover:border-input hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Settings2 size={16} strokeWidth={1.5} aria-hidden="true" />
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

            {isFullscreenSupported && (
              <button
                id="fullscreen-toggle"
                type="button"
                onClick={isFullscreen ? exitFullscreen : enterFullscreen}
                title={isFullscreen ? "Keluar layar penuh" : "Masuk layar penuh"}
                aria-label={isFullscreen ? "Keluar layar penuh" : "Masuk layar penuh"}
                className="grid min-h-[44px] min-w-[44px] md:min-h-[36px] md:min-w-[36px] cursor-pointer place-items-center rounded-[4px] border border-hairline bg-card/80 text-muted-foreground transition-colors hover:border-input hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {isFullscreen ? (
                  <Minimize2 size={16} strokeWidth={1.5} aria-hidden="true" />
                ) : (
                  <Maximize2 size={16} strokeWidth={1.5} aria-hidden="true" />
                )}
              </button>
            )}
          </div>
        </div>
        <div className="relative border-t border-hairline">
          <nav data-guide-target="module-tabs" className="flex overflow-x-auto border-hairline">
            {MODULES.map((mod) => {
              const on = mod.id === activeModule;
              return (
                <button
                  key={mod.id}
                  type="button"
                  onClick={() => setActiveModule(mod.id)}
                  onMouseEnter={() => prefetchHmiModule(mod.id)}
                  onFocus={() => prefetchHmiModule(mod.id)}
                  className={cn(
                    "relative flex min-h-[44px] shrink-0 cursor-pointer items-center gap-2 border-r border-hairline px-4 py-2.5 font-display text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset md:px-5",
                    on
                      ? "bg-card text-foreground"
                      : "text-muted-foreground hover:bg-card/50 hover:text-foreground",
                  )}
                >
                  <span className={cn("num font-medium", on ? "text-foreground" : "text-dim")}>
                    {mod.id}
                  </span>
                  <span>{mod.label}</span>
                  {on && (
                    <m.span
                      layoutId="module-tab-indicator"
                      className="absolute inset-x-0 bottom-0 h-0.5 bg-crimson"
                      transition={{ duration: DURATION.deliberate, ease: EASE_STANDARD }}
                    />
                  )}
                </button>
              );
            })}
          </nav>
          <div className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-background via-background/70 to-transparent lg:hidden" />
        </div>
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
    </>
  );
}
