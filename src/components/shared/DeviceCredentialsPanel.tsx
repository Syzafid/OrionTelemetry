import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Copy, KeyRound, RefreshCw, ShieldOff } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-store";
import { useTelemetry } from "@/context/TelemetryContext";
import {
  fetchDeviceCredentials,
  issueDeviceCredential,
  revokeDeviceCredential,
  type DeviceCredentialRecord,
} from "@/lib/device-credentials";
import { copyTextToClipboard } from "@/lib/log-filters";
import { isLaravelApiUrl, resolveLaravelApiBase } from "@/lib/orion-auth";
import { cn } from "@/lib/utils";

interface DeviceCredentialsPanelProps {
  variant?: "gcui" | "classic";
}

export function DeviceCredentialsPanel({ variant = "gcui" }: DeviceCredentialsPanelProps) {
  const isGcui = variant === "gcui";
  const { units, dataSource, apiUrl } = useTelemetry();
  const { isAuthenticated, hasPermission, getAuthHeaders, apiBase: authApiBase } = useAuth();

  const canManage = hasPermission("node.config.manage");
  const isLiveLaravel = dataSource === "LIVE_API" && isAuthenticated;
  const apiBase = authApiBase ?? (isLaravelApiUrl(apiUrl) ? resolveLaravelApiBase(apiUrl) : null);

  const [credentials, setCredentials] = useState<DeviceCredentialRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [issuedPlainToken, setIssuedPlainToken] = useState<{
    unitId: string;
    token: string;
  } | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<number | null>(null);

  const refresh = useCallback(async () => {
    if (!canManage || !isLiveLaravel || !apiBase) return;
    setLoading(true);
    const list = await fetchDeviceCredentials(apiBase, getAuthHeaders());
    setCredentials(list);
    setLoading(false);
  }, [canManage, isLiveLaravel, apiBase, getAuthHeaders]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!canManage) return null;

  const cardClass = isGcui
    ? "rounded-[2px] border border-[var(--gc-border)] bg-[var(--gc-surface)] p-4 text-[var(--gc-ink)]"
    : "rounded-[2px] border border-hairline bg-card p-4 text-foreground";

  const btnSecondary = isGcui
    ? "gcui-focus gcui-btn-secondary inline-flex min-h-[32px] cursor-pointer items-center gap-1 rounded-[2px] border px-2.5 text-xs font-medium"
    : "inline-flex min-h-[32px] cursor-pointer items-center gap-1 rounded-[2px] border border-input bg-background px-2.5 text-xs font-medium text-foreground hover:bg-secondary";

  if (!isLiveLaravel || !apiBase) {
    return (
      <section className={cn(cardClass, "space-y-1.5")} aria-label="Token Perangkat ESP32">
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 shrink-0" aria-hidden="true" />
          <h3 className="text-sm font-semibold">Token Perangkat ESP32 (X-Device-Token)</h3>
        </div>
        <p
          className={cn(
            "text-xs leading-relaxed",
            isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground",
          )}
        >
          Penerbitan dan pencabutan token unik perangkat hanya aktif pada mode LIVE_API yang
          terhubung ke server Laravel (/api/v1).
        </p>
      </section>
    );
  }

  const credByUnit = new Map(credentials.map((c) => [c.unit_id, c]));

  const handleIssue = async (unitId: string) => {
    const res = await issueDeviceCredential(apiBase, getAuthHeaders(), unitId);
    if (!res.ok) {
      toast.error(res.message);
      return;
    }
    setIssuedPlainToken({ unitId, token: res.data.plain_token });
    setConfirmRevokeId(null);
    toast.success(`Token baru diterbitkan untuk ${unitId}.`);
    void refresh();
  };

  const handleConfirmRevoke = async (credId: number) => {
    const res = await revokeDeviceCredential(apiBase, getAuthHeaders(), credId);
    setConfirmRevokeId(null);
    if (!res.ok) {
      toast.error(res.message);
      return;
    }
    toast.warning("Token perangkat dicabut.");
    void refresh();
  };

  return (
    <section className={cn(cardClass, "space-y-3")} aria-label="Token Perangkat ESP32">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 shrink-0" aria-hidden="true" />
            <h3 className="text-sm font-semibold">Token Perangkat ESP32 (X-Device-Token)</h3>
          </div>
          <p
            className={cn(
              "text-xs",
              isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground",
            )}
          >
            Token unik per unit untuk autentikasi ingest pada produksi
            (NODE_REQUIRE_DEVICE_TOKEN=true).
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void refresh()}
          className={btnSecondary}
        >
          <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} aria-hidden="true" />
          <span>Segarkan</span>
        </button>
      </div>

      {/* One-time plain token banner (solid background, zero blur) */}
      {issuedPlainToken && (
        <div
          role="alert"
          className={cn(
            "space-y-2 rounded-[2px] border p-3 text-xs",
            isGcui
              ? "border-[var(--gc-warning)] bg-[var(--gc-warning-bg)] text-[var(--gc-ink)]"
              : "border-amber/60 bg-amber/15 text-foreground",
          )}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber" aria-hidden="true" />
              <span>Token Baru {issuedPlainToken.unitId} (Hanya Ditampilkan Sekali)</span>
            </div>
            <button
              type="button"
              onClick={() => setIssuedPlainToken(null)}
              className={btnSecondary}
            >
              Tutup
            </button>
          </div>
          <p className="leading-relaxed">
            Salin dan simpan ke NVS ESP32 melalui USB Serial (<code>SET_TOKEN:...</code>). Token
            tidak dapat dilihat kembali setelah peringatan ini ditutup.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="num flex-1 break-all rounded-[2px] border border-current/20 bg-background px-2.5 py-1.5 text-xs">
              {issuedPlainToken.token}
            </code>
            <button
              type="button"
              onClick={async () => {
                const ok = await copyTextToClipboard(issuedPlainToken.token);
                if (ok) toast.success("Token disalin ke clipboard.");
                else toast.error("Gagal menyalin token.");
              }}
              className={btnSecondary}
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Salin Token</span>
            </button>
          </div>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-current/15 font-semibold">
              <th className="px-2 py-2">Unit ID</th>
              <th className="px-2 py-2">Status Token</th>
              <th className="px-2 py-2">Fingerprint</th>
              <th className="px-2 py-2">Terakhir Dipakai</th>
              <th className="px-2 py-2 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {units.map((u) => {
              const cred = credByUnit.get(u.unit_id);
              const statusLabel = !cred ? "Belum Terbit" : cred.is_active ? "Aktif" : "Dicabut";
              const isConfirming = cred && confirmRevokeId === cred.id;

              return (
                <tr key={u.unit_id} className="border-b border-current/10 num">
                  <td className="px-2 py-2 font-medium">{u.unit_id}</td>
                  <td className="px-2 py-2 font-sans font-semibold">{statusLabel}</td>
                  <td className="px-2 py-2">{cred ? `${cred.token_fingerprint}...` : "-"}</td>
                  <td className="px-2 py-2">{cred?.last_used_at ?? "-"}</td>
                  <td className="px-2 py-2">
                    <div className="flex flex-wrap items-center justify-end gap-1.5 font-sans">
                      <button
                        type="button"
                        onClick={() => void handleIssue(u.unit_id)}
                        className={btnSecondary}
                      >
                        <KeyRound className="h-3 w-3" aria-hidden="true" />
                        <span>Terbitkan / Rotasi Token</span>
                      </button>

                      {cred &&
                        cred.is_active &&
                        (isConfirming ? (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleConfirmRevoke(cred.id)}
                              className="inline-flex min-h-[32px] cursor-pointer items-center gap-1 rounded-[2px] border border-crimson/60 bg-crimson/15 px-2.5 text-xs font-semibold text-crimson"
                            >
                              Konfirmasi Cabut
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRevokeId(null)}
                              className={btnSecondary}
                            >
                              Batal
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmRevokeId(cred.id)}
                            className={cn(btnSecondary, "text-crimson")}
                          >
                            <ShieldOff className="h-3 w-3" aria-hidden="true" />
                            <span>Cabut (Revoke)</span>
                          </button>
                        ))}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
