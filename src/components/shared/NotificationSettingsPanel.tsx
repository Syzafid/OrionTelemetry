import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Bell, BellOff, RefreshCw, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-store";
import { useTelemetry } from "@/context/TelemetryContext";
import {
  createNotificationSubscription,
  deleteNotificationSubscription,
  fetchNotificationConfig,
  fetchNotificationLogs,
  fetchNotificationSubscriptions,
  isWebPushSupported,
  sendTestNotification,
  subscribeCurrentBrowserPush,
  unsubscribeCurrentBrowserPush,
  updateNotificationSubscription,
  type NotificationConfig,
  type NotificationLogItem,
  type NotificationSubscriptionRecord,
} from "@/lib/notifications";
import { isLaravelApiUrl, resolveLaravelApiBase } from "@/lib/orion-auth";
import { cn } from "@/lib/utils";

interface NotificationSettingsPanelProps {
  variant?: "gcui" | "classic";
}

export function NotificationSettingsPanel({ variant = "gcui" }: NotificationSettingsPanelProps) {
  const isGcui = variant === "gcui";
  const { dataSource, apiUrl } = useTelemetry();
  const {
    user,
    branches,
    activeBranchId,
    isAuthenticated,
    hasPermission,
    getAuthHeaders,
    apiBase: authApiBase,
  } = useAuth();

  const canManageTelegram = hasPermission("node.config.manage");
  const isSuperAdmin = user?.role === "SUPER_ADMIN";
  const isLiveLaravel = dataSource === "LIVE_API" && isAuthenticated;
  const apiBase = authApiBase ?? (isLaravelApiUrl(apiUrl) ? resolveLaravelApiBase(apiUrl) : null);

  const [config, setConfig] = useState<NotificationConfig | null>(null);
  const [subscriptions, setSubscriptions] = useState<NotificationSubscriptionRecord[]>([]);
  const [logs, setLogs] = useState<NotificationLogItem[]>([]);
  const [loading, setLoading] = useState(false);

  const [pushNotifyMove, setPushNotifyMove] = useState(true);
  const [pushNotifyCrit, setPushNotifyCrit] = useState(true);
  const [pushNotifyDtc, setPushNotifyDtc] = useState(true);
  const [targetBranchId, setTargetBranchId] = useState<string>(
    activeBranchId ? String(activeBranchId) : user?.branch_id ? String(user.branch_id) : "",
  );

  const [tgChatId, setTgChatId] = useState("");
  const [tgLabel, setTgLabel] = useState("");
  const [tgNotifyMove, setTgNotifyMove] = useState(true);
  const [tgNotifyCrit, setTgNotifyCrit] = useState(true);
  const [tgNotifyDtc, setTgNotifyDtc] = useState(true);

  const [logChannelFilter, setLogChannelFilter] = useState("");
  const [logStatusFilter, setLogStatusFilter] = useState("");

  const browserSupported = isWebPushSupported();
  const browserPermission =
    browserSupported && typeof Notification !== "undefined"
      ? Notification.permission
      : "unsupported";

  const refreshAll = useCallback(async () => {
    if (!isLiveLaravel || !apiBase) return;
    setLoading(true);
    const headers = getAuthHeaders();
    const [cfg, subs] = await Promise.all([
      fetchNotificationConfig(apiBase, headers),
      fetchNotificationSubscriptions(apiBase, headers),
    ]);
    setConfig(cfg);
    setSubscriptions(subs);

    if (canManageTelegram) {
      const logPage = await fetchNotificationLogs(apiBase, headers, {
        ...(logChannelFilter ? { channel: logChannelFilter } : {}),
        ...(logStatusFilter ? { status: logStatusFilter } : {}),
      });
      setLogs(logPage.data);
    }
    setLoading(false);
  }, [
    isLiveLaravel,
    apiBase,
    getAuthHeaders,
    canManageTelegram,
    logChannelFilter,
    logStatusFilter,
  ]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const cardClass = isGcui
    ? "rounded-[2px] border border-[var(--gc-border)] bg-[var(--gc-surface)] p-4 text-[var(--gc-ink)]"
    : "rounded-[2px] border border-hairline bg-card p-4 text-foreground";

  const controlClass = isGcui
    ? "gcui-focus gcui-control h-9 rounded-[2px] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)]"
    : "h-9 rounded-[2px] border border-input bg-background px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

  const handleEnableWebPush = async () => {
    if (!apiBase || !config?.vapid_public_key) {
      toast.error("Kunci VAPID Web Push belum dikonfigurasi pada server.");
      return;
    }
    const resolvedBranch =
      activeBranchId ?? (targetBranchId ? Number.parseInt(targetBranchId, 10) : user?.branch_id);
    if (isSuperAdmin && !resolvedBranch) {
      toast.error("Pilih cabang target terlebih dahulu sebelum mengaktifkan Web Push.");
      return;
    }

    try {
      const browserSub = await subscribeCurrentBrowserPush(config.vapid_public_key);
      if (!browserSub) {
        toast.error("Browser ini tidak mendukung Web Push.");
        return;
      }
      const res = await createNotificationSubscription(apiBase, getAuthHeaders(), {
        channel: "WEB_PUSH",
        target_address: browserSub.endpoint,
        ...(resolvedBranch ? { branch_id: resolvedBranch } : {}),
        metadata_json: { keys: browserSub.keys, device: "browser-pwa" },
        notify_movement: pushNotifyMove,
        notify_critical: pushNotifyCrit,
        notify_dtc: pushNotifyDtc,
      });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success("Notifikasi Web Push perangkat ini aktif.");
      void refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal mengaktifkan Web Push.");
    }
  };

  const handleDisableWebPush = async () => {
    const endpoint = await unsubscribeCurrentBrowserPush();
    if (!apiBase || !endpoint) {
      toast.info("Tidak ada langganan Web Push aktif pada browser ini.");
      return;
    }
    const match = subscriptions.find(
      (s) => s.channel === "WEB_PUSH" && s.target_address === endpoint,
    );
    if (match) {
      await deleteNotificationSubscription(apiBase, getAuthHeaders(), match.id);
    }
    toast.success("Notifikasi Web Push pada perangkat ini dinonaktifkan.");
    void refreshAll();
  };

  const handleAddTelegram = async (e: FormEvent) => {
    e.preventDefault();
    if (!apiBase) return;
    if (!tgChatId.trim()) {
      toast.error("Chat ID Telegram wajib diisi.");
      return;
    }
    const resolvedBranch =
      activeBranchId ?? (targetBranchId ? Number.parseInt(targetBranchId, 10) : user?.branch_id);
    if (isSuperAdmin && !resolvedBranch) {
      toast.error("Pilih cabang target terlebih dahulu.");
      return;
    }

    const res = await createNotificationSubscription(apiBase, getAuthHeaders(), {
      channel: "TELEGRAM",
      target_address: tgChatId.trim(),
      ...(resolvedBranch ? { branch_id: resolvedBranch } : {}),
      metadata_json: { label: tgLabel.trim() || "Grup Cabang" },
      notify_movement: tgNotifyMove,
      notify_critical: tgNotifyCrit,
      notify_dtc: tgNotifyDtc,
    });
    if (!res.ok) {
      toast.error(res.message);
      return;
    }
    setTgChatId("");
    setTgLabel("");
    toast.success("Penerima Telegram cabang ditambahkan.");
    void refreshAll();
  };

  const ownPushSubs = subscriptions.filter(
    (s) => s.channel === "WEB_PUSH" && (user ? s.user_id === user.id : true),
  );
  const telegramSubs = subscriptions.filter((s) => s.channel === "TELEGRAM");

  if (!isLiveLaravel || !apiBase) {
    return (
      <div className={cn(cardClass, "space-y-2")}>
        <h3 className="text-sm font-semibold">Notifikasi &amp; Penerima</h3>
        <p
          className={cn(
            "text-xs leading-relaxed",
            isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground",
          )}
        >
          Pendaftaran notifikasi Web Push PWA dan grup Telegram memerlukan koneksi LIVE_API ke
          server Laravel (/api/v1) yang sudah login. Pada mode SIMULATOR, pengaturan notifikasi
          dinonaktifkan agar tidak menampilkan data palsu.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* System Status Summary */}
      <section className={cn(cardClass, "space-y-3")} aria-label="Status Sistem Notifikasi">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">Status Sistem Notifikasi</h3>
            <p
              className={cn(
                "text-xs",
                isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground",
              )}
            >
              Pemantauan kanal aktif pada server Laravel ORION.
            </p>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void refreshAll()}
            className={cn(
              "inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-[2px] border px-3 text-xs font-medium",
              isGcui
                ? "gcui-focus gcui-btn-secondary"
                : "border-input bg-background text-foreground hover:bg-secondary",
            )}
          >
            <RefreshCw
              className={cn("h-3.5 w-3.5", loading && "animate-spin")}
              aria-hidden="true"
            />
            <span>Segarkan</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 text-xs">
          {[
            { label: "Alert Engine", active: Boolean(config?.alerts_enabled) },
            { label: "Web Push PWA", active: Boolean(config?.web_push_enabled) },
            {
              label: "Telegram Bot",
              active: Boolean(config?.telegram_enabled),
              hint: config?.telegram_bot_username ? `@${config.telegram_bot_username}` : undefined,
            },
          ].map((item) => (
            <div
              key={item.label}
              className={cn(
                "rounded-[2px] border px-3 py-2",
                isGcui
                  ? "border-[var(--gc-border)] bg-[var(--gc-surface-alt)]"
                  : "border-hairline bg-background",
              )}
            >
              <div className={isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground"}>
                {item.label}
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-2 font-semibold">
                <span>{item.active ? "AKTIF" : "NONAKTIF"}</span>
                {item.hint && <span className="num text-xs font-normal">{item.hint}</span>}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Web Push Perangkat Ini (All 4 authenticated roles) */}
      <section className={cn(cardClass, "space-y-3")} aria-label="Web Push Perangkat Ini">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">Web Push Perangkat Ini</h3>
            <p
              className={cn(
                "text-xs",
                isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground",
              )}
            >
              Status izin browser:{" "}
              <strong>
                {!browserSupported
                  ? "Tidak Didukung"
                  : browserPermission === "granted"
                    ? "Diizinkan"
                    : browserPermission === "denied"
                      ? "Diblokir"
                      : "Belum Diminta"}
              </strong>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleEnableWebPush()}
              className={cn(
                "inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-[2px] px-3 text-xs font-medium",
                isGcui
                  ? "gcui-focus gcui-btn-primary"
                  : "bg-foreground text-background hover:bg-foreground/90",
              )}
            >
              <Bell className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Aktifkan Notifikasi Perangkat Ini</span>
            </button>
            <button
              type="button"
              onClick={() => void handleDisableWebPush()}
              className={cn(
                "inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-[2px] border px-3 text-xs font-medium",
                isGcui
                  ? "gcui-focus gcui-btn-secondary"
                  : "border-input bg-background text-foreground hover:bg-secondary",
              )}
            >
              <BellOff className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Nonaktifkan</span>
            </button>
          </div>
        </div>

        {isSuperAdmin && !activeBranchId && branches.length > 0 && (
          <label className="block space-y-1 text-xs">
            <span>Cabang Target Langganan</span>
            <select
              value={targetBranchId}
              onChange={(e) => setTargetBranchId(e.target.value)}
              className={cn(controlClass, "block w-full max-w-xs")}
            >
              <option value="">Pilih cabang...</option>
              {branches.map((b) => (
                <option key={b.id} value={String(b.id)}>
                  {b.code} - {b.name}
                </option>
              ))}
            </select>
          </label>
        )}

        <div className="flex flex-wrap gap-4 text-xs">
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={pushNotifyMove}
              onChange={(e) => setPushNotifyMove(e.target.checked)}
            />
            <span>Keluar/Masuk Yard</span>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={pushNotifyCrit}
              onChange={(e) => setPushNotifyCrit(e.target.checked)}
            />
            <span>Aki Kritis</span>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={pushNotifyDtc}
              onChange={(e) => setPushNotifyDtc(e.target.checked)}
            />
            <span>Kode DTC</span>
          </label>
        </div>

        {ownPushSubs.length > 0 && (
          <div className="space-y-2 border-t border-current/10 pt-2.5 text-xs">
            {ownPushSubs.map((sub) => (
              <div
                key={sub.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-current/10 px-3 py-2"
              >
                <span className="num truncate max-w-md">{sub.target_address}</span>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await sendTestNotification(apiBase, getAuthHeaders(), sub.id);
                    if (res.ok) toast.success(res.message);
                    else toast.error(res.message);
                  }}
                  className={cn(
                    "inline-flex min-h-[30px] cursor-pointer items-center gap-1 rounded-[2px] border px-2.5 text-xs font-medium",
                    isGcui
                      ? "gcui-focus gcui-btn-secondary"
                      : "border-input bg-background hover:bg-secondary",
                  )}
                >
                  <Send className="h-3 w-3" aria-hidden="true" />
                  <span>Kirim Uji Notifikasi</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Telegram Group Management (node.config.manage only) */}
      {canManageTelegram && (
        <section className={cn(cardClass, "space-y-3")} aria-label="Grup & Chat Telegram Cabang">
          <div>
            <h3 className="text-sm font-semibold">Grup &amp; Chat Telegram Cabang</h3>
            <p
              className={cn(
                "text-xs",
                isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground",
              )}
            >
              Kirim perintah <code className="num">/id</code> ke bot Telegram di grup cabang untuk
              mengetahui Chat ID.
            </p>
          </div>

          <form onSubmit={handleAddTelegram} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
            <input
              type="text"
              aria-label="Chat ID Telegram"
              placeholder="Chat ID (mis. -100123456789)"
              value={tgChatId}
              onChange={(e) => setTgChatId(e.target.value)}
              className={cn(controlClass, "num sm:col-span-4")}
            />
            <input
              type="text"
              aria-label="Label grup Telegram"
              placeholder="Nama grup / PIC"
              value={tgLabel}
              onChange={(e) => setTgLabel(e.target.value)}
              className={cn(controlClass, "sm:col-span-5")}
            />
            <button
              type="submit"
              className={cn(
                "min-h-[36px] cursor-pointer rounded-[2px] px-3 text-xs font-medium sm:col-span-3",
                isGcui
                  ? "gcui-focus gcui-btn-primary"
                  : "bg-foreground text-background hover:bg-foreground/90",
              )}
            >
              Tambah Telegram
            </button>

            <div className="flex flex-wrap gap-4 text-xs sm:col-span-12 pt-1">
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={tgNotifyMove}
                  onChange={(e) => setTgNotifyMove(e.target.checked)}
                />
                <span>Keluar/Masuk Yard</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={tgNotifyCrit}
                  onChange={(e) => setTgNotifyCrit(e.target.checked)}
                />
                <span>Aki Kritis</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={tgNotifyDtc}
                  onChange={(e) => setTgNotifyDtc(e.target.checked)}
                />
                <span>Kode DTC</span>
              </label>
            </div>
          </form>

          <div className="space-y-2 border-t border-current/10 pt-2.5 text-xs">
            {telegramSubs.length === 0 ? (
              <p className={isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground"}>
                Belum ada penerima Telegram terdaftar pada cabang ini.
              </p>
            ) : (
              telegramSubs.map((sub) => (
                <div
                  key={sub.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-current/10 px-3 py-2"
                >
                  <div>
                    <div className="font-semibold">
                      {String(sub.metadata_json?.["label"] ?? "Grup Telegram")}{" "}
                      <span className="num font-normal opacity-75">({sub.target_address})</span>
                    </div>
                    <div
                      className={isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground"}
                    >
                      Status: {sub.is_active ? "Aktif" : "Nonaktif"}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        await updateNotificationSubscription(apiBase, getAuthHeaders(), sub.id, {
                          is_active: !sub.is_active,
                        });
                        void refreshAll();
                      }}
                      className={cn(controlClass, "cursor-pointer")}
                    >
                      {sub.is_active ? "Nonaktifkan" : "Aktifkan"}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await sendTestNotification(apiBase, getAuthHeaders(), sub.id);
                        if (res.ok) toast.success(res.message);
                        else toast.error(res.message);
                      }}
                      className={cn(controlClass, "cursor-pointer")}
                    >
                      Uji Kirim
                    </button>
                    <button
                      type="button"
                      aria-label={`Hapus ${sub.target_address}`}
                      onClick={async () => {
                        await deleteNotificationSubscription(apiBase, getAuthHeaders(), sub.id);
                        void refreshAll();
                      }}
                      className={cn(controlClass, "cursor-pointer text-crimson")}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {/* Delivery Logs (node.config.manage only) */}
      {canManageTelegram && (
        <section className={cn(cardClass, "space-y-3")} aria-label="Riwayat Pengiriman Notifikasi">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Riwayat Pengiriman Notifikasi</h3>
            <div className="flex gap-2">
              <select
                aria-label="Filter kanal log notifikasi"
                value={logChannelFilter}
                onChange={(e) => setLogChannelFilter(e.target.value)}
                className={controlClass}
              >
                <option value="">Semua Kanal</option>
                <option value="TELEGRAM">TELEGRAM</option>
                <option value="WEB_PUSH">WEB_PUSH</option>
                <option value="WHATSAPP_META">WHATSAPP_META</option>
              </select>
              <select
                aria-label="Filter status log notifikasi"
                value={logStatusFilter}
                onChange={(e) => setLogStatusFilter(e.target.value)}
                className={controlClass}
              >
                <option value="">Semua Status</option>
                <option value="SENT">SENT</option>
                <option value="SKIPPED">SKIPPED</option>
                <option value="FAILED">FAILED</option>
                <option value="PENDING">PENDING</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-current/15 font-semibold">
                  <th className="px-2 py-2">Waktu</th>
                  <th className="px-2 py-2">Unit</th>
                  <th className="px-2 py-2">Kanal</th>
                  <th className="px-2 py-2">Event</th>
                  <th className="px-2 py-2">Status</th>
                  <th className="px-2 py-2">Keterangan</th>
                </tr>
              </thead>
              <tbody>
                {logs.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className={cn(
                        "px-2 py-4 text-center",
                        isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground",
                      )}
                    >
                      Belum ada log pengiriman notifikasi.
                    </td>
                  </tr>
                ) : (
                  logs.map((row) => (
                    <tr key={row.id} className="border-b border-current/10 num">
                      <td className="px-2 py-1.5 whitespace-nowrap">{row.created_at}</td>
                      <td className="px-2 py-1.5">{row.unit_id ?? "-"}</td>
                      <td className="px-2 py-1.5">{row.channel}</td>
                      <td className="px-2 py-1.5">{row.event_type}</td>
                      <td className="px-2 py-1.5 font-semibold">{row.status}</td>
                      <td className="px-2 py-1.5 font-sans">{row.error_msg ?? "OK"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
