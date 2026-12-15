import { useCallback, useEffect, useState } from "react";
import { Maximize2 } from "lucide-react";
import { OrionLogo } from "@/components/hmi/OrionLogo";
import { Led } from "@/components/hmi/primitives";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useFullscreen } from "@/hooks/useFullscreen";
import type { DashboardUiId } from "@/lib/dashboard-ui-preference";
import type { GcuiTheme } from "@/components/gcui/gcui-theme";
import { cn } from "@/lib/utils";

export const WELCOME_SESSION_KEY = "orion_welcome_dismissed_session";
export const WELCOME_PERSIST_KEY = "orion_welcome_dismissed_forever";

export interface LandingWelcomeModalProps {
  uiMode?: DashboardUiId | undefined;
  gcuiTheme?: GcuiTheme | undefined;
}

/**
 * Welcome dialog displayed once per session on the landing page to inform visitors
 * about the active development stage, default simulation mode, and optional fullscreen view.
 */
export function LandingWelcomeModal({
  uiMode = "classic",
  gcuiTheme = "light",
}: LandingWelcomeModalProps = {}) {
  const isGcui = uiMode === "gcui";
  const { isFullscreen, isSupported, enter } = useFullscreen();
  const [open, setOpen] = useState(false);
  const [dontShowAgain, setDontShowAgain] = useState(false);
  const [isWideViewport, setIsWideViewport] = useState(false);

  useEffect(() => {
    try {
      const dismissedForever = window.localStorage.getItem(WELCOME_PERSIST_KEY) === "1";
      const dismissedSession = window.sessionStorage.getItem(WELCOME_SESSION_KEY) === "1";
      if (!dismissedForever && !dismissedSession) {
        setOpen(true);
      }
    } catch {
      setOpen(true);
    }

    const syncWidth = () => setIsWideViewport(window.innerWidth >= 768);
    syncWidth();
    window.addEventListener("resize", syncWidth);
    return () => window.removeEventListener("resize", syncWidth);
  }, []);

  const dismiss = useCallback(() => {
    try {
      window.sessionStorage.setItem(WELCOME_SESSION_KEY, "1");
      if (dontShowAgain) {
        window.localStorage.setItem(WELCOME_PERSIST_KEY, "1");
      }
    } catch {
      // Ignore storage access errors in restricted browsing modes
    }
    setOpen(false);
  }, [dontShowAgain]);

  const handleEnterFullscreen = useCallback(() => {
    void enter();
    dismiss();
  }, [enter, dismiss]);

  const canOfferFullscreen = isSupported && isWideViewport && !isFullscreen;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) dismiss();
      }}
    >
      <DialogContent
        {...(isGcui ? { "data-gcui-theme": gcuiTheme } : {})}
        className={cn(
          "w-[calc(100%-2rem)] max-w-xl rounded-[6px] border-hairline bg-card p-6 text-foreground shadow-none",
          isGcui &&
            "gcui-portal border-[var(--gc-border)] bg-[var(--gc-surface)] text-[var(--gc-ink)]",
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-4 pr-11">
          <div className="flex items-center gap-3">
            <OrionLogo
              variant="emblem"
              {...(isGcui ? { theme: gcuiTheme, mode: "svg" as const } : {})}
              className="h-7 w-7 shrink-0"
            />
            <span className="font-display text-xs font-medium tracking-[0.08em] text-foreground">
              ORION TELEMETRY
            </span>
          </div>
          <span className="num text-xs font-medium text-amber">Tahap Pengembangan · Web</span>
        </div>

        <DialogHeader className="space-y-2 text-left">
          <DialogTitle className="font-display text-lg sm:text-xl font-medium tracking-tight text-foreground">
            Dashboard Web Sedang dalam Pengembangan
          </DialogTitle>
          <DialogDescription className="text-sm leading-relaxed text-muted-foreground">
            Sebagian fitur dan tampilan antarmuka masih disempurnakan sebelum pemakaian operasional
            penuh.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-[4px] border border-hairline bg-secondary/60 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Led tone="dim" />
                <span className="font-display text-sm font-medium text-foreground">
                  Mode Simulasi
                </span>
              </div>
              <span className="num text-xs text-muted-foreground">12 Unit Contoh</span>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Langsung aktif saat dashboard dibuka untuk mencoba peta komponen, antrean pemanasan,
              grafik, dan ekspor Excel.
            </p>
          </div>

          <div className="rounded-[4px] border border-hairline bg-secondary/60 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Led tone="emerald" />
                <span className="font-display text-sm font-medium text-foreground">
                  Mode Live API
                </span>
              </div>
              <span className="num text-xs text-emerald">Polling 3 dtk</span>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Bisa diaktifkan dari bilah atas dashboard saat perangkat ESP32 dan server MySQL lokal
              tersambung.
            </p>
          </div>
        </div>

        {canOfferFullscreen && (
          <div className="flex items-start gap-3 rounded-[4px] border border-hairline bg-background/70 px-3 py-3 text-xs leading-relaxed text-muted-foreground">
            <Maximize2
              size={16}
              strokeWidth={1.5}
              className="mt-0.5 shrink-0 text-foreground"
              aria-hidden="true"
            />
            <span>
              Mode layar penuh memberi ruang lebih lega untuk peta kelistrikan, grafik, dan tabel
              armada.
            </span>
          </div>
        )}

        <label
          htmlFor="welcome-dont-show"
          className="flex min-h-[44px] cursor-pointer items-center gap-3 text-xs text-muted-foreground select-none hover:text-foreground"
        >
          <Checkbox
            id="welcome-dont-show"
            checked={dontShowAgain}
            onCheckedChange={(checked) => setDontShowAgain(checked === true)}
          />
          <span>Jangan tampilkan lagi di perangkat ini</span>
        </label>

        <DialogFooter className="gap-3 border-t border-hairline pt-4 sm:gap-3">
          {canOfferFullscreen ? (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={dismiss}
                className="min-h-[44px] rounded-[4px] border-input bg-background text-foreground hover:bg-secondary cursor-pointer"
              >
                Tutup &amp; Lihat Beranda
              </Button>
              <Button
                type="button"
                onClick={handleEnterFullscreen}
                className={cn(
                  "min-h-[44px] gap-2 rounded-[4px] cursor-pointer",
                  isGcui
                    ? "bg-[var(--gc-primary)] text-[var(--gc-primary-ink)] hover:bg-[var(--gc-primary-hover)]"
                    : "bg-foreground text-background hover:bg-foreground/90",
                )}
              >
                <Maximize2 size={16} strokeWidth={1.5} aria-hidden="true" />
                <span>Aktifkan Layar Penuh</span>
              </Button>
            </>
          ) : (
            <Button
              type="button"
              onClick={dismiss}
              className={cn(
                "min-h-[44px] rounded-[4px] cursor-pointer",
                isGcui
                  ? "bg-[var(--gc-primary)] text-[var(--gc-primary-ink)] hover:bg-[var(--gc-primary-hover)]"
                  : "bg-foreground text-background hover:bg-foreground/90",
              )}
            >
              Lanjut ke Beranda
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
