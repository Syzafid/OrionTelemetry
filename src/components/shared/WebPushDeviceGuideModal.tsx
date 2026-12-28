import { useEffect, useId, useState } from "react";
import { Check, Copy, Info, X } from "lucide-react";
import {
  detectWebPushGuidePlatform,
  isWebPushGuideDismissed,
  setWebPushGuideDismissed,
  type WebPushGuidePlatform,
} from "@/lib/pwa-install";
import { cn } from "@/lib/utils";

interface WebPushDeviceGuideModalProps {
  open: boolean;
  onClose: () => void;
  initialPlatform?: WebPushGuidePlatform | undefined;
  variant?: "gcui" | "classic";
}

const PLATFORM_TABS: ReadonlyArray<{ id: WebPushGuidePlatform; label: string }> = [
  { id: "android", label: "Android" },
  { id: "ios", label: "iPhone / iPad" },
  { id: "desktop-edge", label: "Edge Desktop" },
  { id: "desktop-chrome", label: "Chrome Desktop" },
];

export function WebPushDeviceGuideModal({
  open,
  onClose,
  initialPlatform,
  variant = "gcui",
}: WebPushDeviceGuideModalProps) {
  const isGcui = variant === "gcui";
  const titleId = useId();

  const [activeTab, setActiveTab] = useState<WebPushGuidePlatform>(
    () => initialPlatform ?? detectWebPushGuidePlatform(),
  );
  const [dontShowAgain, setDontShowAgain] = useState<boolean>(() => isWebPushGuideDismissed());
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setActiveTab(initialPlatform ?? detectWebPushGuidePlatform());
    setDontShowAgain(isWebPushGuideDismissed());
    setCopiedUrl(null);
  }, [open, initialPlatform]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleToggleDontShow = (checked: boolean) => {
    setDontShowAgain(checked);
    setWebPushGuideDismissed(checked);
  };

  const handleCopySettingUrl = async (url: string) => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const area = document.createElement("textarea");
        area.value = url;
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.focus();
        area.select();
        document.execCommand("copy");
        document.body.removeChild(area);
      }
      setCopiedUrl(url);
    } catch {
      setCopiedUrl(null);
    }
  };

  const panelClass = isGcui
    ? "border-[var(--gc-border)] bg-[var(--gc-surface)] text-[var(--gc-ink)]"
    : "border-hairline bg-card text-foreground";

  const subCardClass = isGcui
    ? "border-[var(--gc-border)] bg-[var(--gc-surface-alt)]"
    : "border-hairline bg-background";

  const mutedClass = isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground";

  const desktopSettingsUrl =
    activeTab === "desktop-edge" ? "edge://settings/system" : "chrome://settings/system";
  const desktopBrowserLabel = activeTab === "desktop-edge" ? "Microsoft Edge" : "Google Chrome";

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
      <button
        type="button"
        aria-label="Tutup area luar panduan notifikasi"
        onClick={onClose}
        className="orion-scrim-in fixed inset-0 cursor-default bg-black/60"
        tabIndex={-1}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cn(
          "orion-modal-in relative z-10 flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-[2px] border shadow-lg",
          panelClass,
        )}
      >
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-current/15 px-4 py-3">
          <div className="min-w-0 space-y-0.5">
            <h2 id={titleId} className="text-sm font-semibold">
              Panduan Agar Notifikasi Tetap Aktif
            </h2>
            <p className={cn("text-xs", mutedClass)}>
              Pengaturan perangkat supaya alert Web Push tetap masuk saat tab atau browser ditutup.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panduan notifikasi"
            className="orion-press inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[2px] border border-current/15 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-9 sm:w-9"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Platform Tabs */}
        <div
          role="tablist"
          aria-label="Pilih platform perangkat"
          className="grid shrink-0 grid-cols-2 gap-1.5 border-b border-current/15 px-4 py-2.5 sm:grid-cols-4"
        >
          {PLATFORM_TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  setActiveTab(tab.id);
                  setCopiedUrl(null);
                }}
                className={cn(
                  "orion-press min-h-[44px] cursor-pointer rounded-[2px] border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[34px]",
                  isActive
                    ? isGcui
                      ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-ink)]"
                      : "border-foreground bg-foreground text-background"
                    : cn(subCardClass, "hover:opacity-90"),
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Scrollable Content (stable scroll container, animation scoped to inner wrapper) */}
        <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-3 text-xs leading-relaxed">
          <div key={activeTab} className="orion-tab-enter space-y-3">
            {activeTab === "android" && (
              <div className="space-y-2.5" role="tabpanel" aria-label="Panduan Android">
                <div className={cn("rounded-[2px] border p-3", subCardClass)}>
                  <div className="font-semibold">Android (Chrome / Aplikasi PWA)</div>
                  <ol className="mt-2 list-decimal space-y-2 pl-4">
                    <li>
                      Buka <strong>Pengaturan &rarr; Aplikasi &rarr; Chrome</strong> (dan ikon{" "}
                      <strong>ORION</strong> jika sudah dipasang sebagai aplikasi), lalu ubah
                      setelan <strong>Baterai</strong> menjadi{" "}
                      <strong>Tidak ada pembatasan / Unrestricted</strong>.
                    </li>
                    <li>
                      Aktifkan <strong>Autostart / Mulai otomatis di latar belakang</strong> bila
                      tersedia (penting pada perangkat HyperOS/MIUI, ColorOS, dan FuntouchOS).
                    </li>
                    <li>
                      Pastikan izin <strong>Notifikasi layar kunci</strong> dan{" "}
                      <strong>notifikasi mengambang</strong> aktif, serta hindari menekan{" "}
                      <strong>Paksa Berhenti (Force Stop)</strong> karena memblokir pesan latar
                      belakang.
                    </li>
                  </ol>
                </div>
              </div>
            )}

            {activeTab === "ios" && (
              <div className="space-y-2.5" role="tabpanel" aria-label="Panduan iPhone dan iPad">
                <div className={cn("rounded-[2px] border p-3", subCardClass)}>
                  <div className="font-semibold">iPhone / iPad (iOS 16.4+)</div>
                  <ol className="mt-2 list-decimal space-y-2 pl-4">
                    <li>
                      Wajib dipasang lewat <strong>Bagikan &rarr; Tambah ke Layar Utama</strong> dan
                      dibuka langsung dari ikon di Home Screen (Web Push tidak berjalan di tab
                      Safari biasa).
                    </li>
                    <li>
                      Pastikan notifikasi aplikasi <strong>ORION</strong> diizinkan di Pengaturan
                      iOS dan mode <strong>Jangan Ganggu / Focus</strong> tidak memblokirnya.
                    </li>
                  </ol>
                </div>
              </div>
            )}

            {(activeTab === "desktop-edge" || activeTab === "desktop-chrome") && (
              <div
                className="space-y-2.5"
                role="tabpanel"
                aria-label={`Panduan ${desktopBrowserLabel}`}
              >
                <div className={cn("rounded-[2px] border p-3", subCardClass)}>
                  <div className="font-semibold">{desktopBrowserLabel}</div>
                  <ol className="mt-2 list-decimal space-y-2 pl-4">
                    <li>
                      Menutup tab ORION saja umumnya tetap aman. Jika seluruh jendela browser
                      ditutup, aktifkan opsi menjalankan aplikasi latar belakang saat browser
                      ditutup.
                    </li>
                    <li className="space-y-1.5">
                      <span>
                        Salin alamat berikut ke address bar browser karena tautan langsung ke
                        protokol <code>chrome://</code> dan <code>edge://</code> diblokir demi
                        keamanan:
                      </span>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <code
                          className={cn(
                            "num min-w-0 flex-1 break-all rounded-[2px] border px-2.5 py-2 text-xs",
                            isGcui
                              ? "border-[var(--gc-border)] bg-[var(--gc-surface)]"
                              : "border-hairline bg-card",
                          )}
                        >
                          {desktopSettingsUrl}
                        </code>
                        <button
                          type="button"
                          onClick={() => void handleCopySettingUrl(desktopSettingsUrl)}
                          className={cn(
                            "orion-press inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 rounded-[2px] border px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[34px]",
                            isGcui
                              ? "gcui-focus gcui-btn-secondary"
                              : "border-input bg-card hover:bg-secondary",
                          )}
                        >
                          {copiedUrl === desktopSettingsUrl ? (
                            <>
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Tersalin</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Salin</span>
                            </>
                          )}
                        </button>
                      </div>
                    </li>
                    <li>
                      Pastikan izin notifikasi untuk {desktopBrowserLabel} aktif di Pengaturan
                      Sistem (Windows/macOS) dan mode <strong>Do Not Disturb</strong> tidak aktif.
                    </li>
                  </ol>
                </div>
              </div>
            )}

            {/* Operational Note */}
            <div className="flex items-start gap-2 rounded-[2px] border border-amber/50 bg-amber/10 px-3 py-2.5 text-xs">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber" aria-hidden="true" />
              <p>
                <strong>Catatan operasional:</strong> saat perangkat mati, tidur, atau browser
                dimatikan paksa, notifikasi umumnya tertahan sampai koneksi aktif kembali. Untuk
                alert kritis armada, tetap disarankan mengaktifkan kanal pendamping{" "}
                <strong>Telegram</strong>.
              </p>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 flex-col gap-3 border-t border-current/15 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] sm:flex-row sm:items-center sm:justify-between">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={dontShowAgain}
              onChange={(e) => handleToggleDontShow(e.target.checked)}
              className="h-4 w-4 shrink-0"
            />
            <span>Jangan tampilkan otomatis lagi di perangkat ini</span>
          </label>
          <button
            type="button"
            onClick={onClose}
            className={cn(
              "orion-press inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center rounded-[2px] px-4 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[36px]",
              isGcui
                ? "gcui-focus gcui-btn-primary"
                : "bg-foreground text-background hover:bg-foreground/90",
            )}
          >
            Mengerti, Tutup
          </button>
        </div>
      </div>
    </div>
  );
}
