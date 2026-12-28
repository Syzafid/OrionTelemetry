import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { activateWaitingServiceWorker, subscribeServiceWorkerUpdate } from "@/lib/pwa-install";

/**
 * Banner non-intrusif ketika Service Worker versi baru siap aktif,
 * agar pengguna HP PWA tidak terjebak bundle lama setelah deploy Vercel.
 */
export function PwaUpdateBanner() {
  const [waitingReg, setWaitingReg] = useState<ServiceWorkerRegistration | null>(null);

  useEffect(() => {
    return subscribeServiceWorkerUpdate((reg) => {
      setWaitingReg(reg);
    });
  }, []);

  if (!waitingReg) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="orion-banner-in fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] z-50 flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-hairline bg-card px-3.5 py-2.5 text-xs text-foreground shadow-sm lg:inset-x-auto lg:bottom-4 lg:right-4 lg:max-w-md"
    >
      <span className="font-medium">
        Versi baru ORION tersedia. Muat ulang untuk memperbarui aplikasi.
      </span>
      <button
        type="button"
        onClick={() => activateWaitingServiceWorker(waitingReg)}
        className="orion-press inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 rounded-[2px] bg-foreground px-3 text-xs font-semibold text-background transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:min-h-[34px]"
      >
        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Muat ulang</span>
      </button>
    </div>
  );
}
