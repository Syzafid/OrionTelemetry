import { useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, ClipboardList, ShieldAlert, Wrench, X } from "lucide-react";
import {
  DTC_SEVERITY_LABELS,
  DTC_STATUS_LABELS,
  formatDtcDuration,
  formatWibTimestamp,
  type DtcEventRecord,
} from "@/lib/dtc-diagnostics";
import { cn } from "@/lib/utils";

interface DtcDetailDrawerProps {
  open: boolean;
  onClose: () => void;
  event: DtcEventRecord | null;
  unitHistory: DtcEventRecord[];
  loading?: boolean;
  canManage: boolean;
  isLiveMode: boolean;
  onAcknowledge: (eventId: number, note: string) => Promise<void>;
  onCreateTicket: (eventId: number, assignedTo: string) => Promise<void>;
  variant?: "gcui" | "classic";
}

export function DtcDetailDrawer({
  open,
  onClose,
  event,
  unitHistory,
  loading = false,
  canManage,
  isLiveMode,
  onAcknowledge,
  onCreateTicket,
  variant = "gcui",
}: DtcDetailDrawerProps) {
  const isGcui = variant === "gcui";
  const [note, setNote] = useState("");
  const [assignedTo, setAssignedTo] = useState("");
  const [submittingAck, setSubmittingAck] = useState(false);
  const [submittingTicket, setSubmittingTicket] = useState(false);

  useEffect(() => {
    setNote(event?.resolution_note ?? "");
    setAssignedTo("");
  }, [event?.id, event?.resolution_note]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const panelClass = isGcui
    ? "bg-[var(--gc-surface)] border-l border-[var(--gc-border)] text-[var(--gc-ink)]"
    : "bg-card border-l border-hairline text-foreground";

  const cardClass = isGcui
    ? "rounded-[2px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] p-3"
    : "rounded-[2px] border border-hairline bg-background p-3";

  const inputClass = isGcui
    ? "gcui-focus gcui-control w-full rounded-[2px] bg-[var(--gc-surface)] px-2.5 py-2 text-xs text-[var(--gc-ink)]"
    : "w-full rounded-[2px] border border-input bg-background px-2.5 py-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

  const mutedClass = isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground";

  const handleAckSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!event || submittingAck) return;
    setSubmittingAck(true);
    try {
      await onAcknowledge(event.id, note.trim());
    } finally {
      setSubmittingAck(false);
    }
  };

  const handleTicketClick = async () => {
    if (!event || submittingTicket) return;
    setSubmittingTicket(true);
    try {
      await onCreateTicket(event.id, assignedTo.trim());
    } finally {
      setSubmittingTicket(false);
    }
  };

  const ff = event?.freeze_frame;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/75"
      role="dialog"
      aria-modal="true"
      aria-label="Detail kejadian DTC"
    >
      <button
        type="button"
        aria-label="Tutup panel detail DTC"
        onClick={onClose}
        className="orion-scrim-in flex-1 cursor-default bg-transparent"
      />
      <aside
        className={cn(
          "orion-drawer-in flex h-dvh w-full max-w-xl flex-col overflow-hidden",
          panelClass,
        )}
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-current/15 px-4 py-3 pt-[calc(0.75rem+env(safe-area-inset-top,0px))]">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0 text-crimson" aria-hidden="true" />
              <h2 className="num truncate text-base font-semibold">
                {event ? `${event.code} · ${event.unit_id}` : "Memuat detail DTC..."}
              </h2>
            </div>
            {event && (
              <p className={cn("mt-0.5 text-xs", mutedClass)}>
                Bay {event.bay ?? "-"} · {event.model ?? "Unit"} · {event.decoded.system_label}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup drawer DTC"
            className="orion-press inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[2px] border border-current/20 transition-colors hover:bg-current/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-9 sm:w-9"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] text-xs">
          {loading && !event ? (
            <div className={cardClass}>Memuat data kejadian DTC...</div>
          ) : !event ? (
            <div className={cardClass}>Pilih salah satu baris DTC untuk melihat rinciannya.</div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    "rounded-[2px] border px-2 py-0.5 font-semibold",
                    event.severity === "critical"
                      ? "border-crimson/50 bg-crimson/10 text-crimson"
                      : event.severity === "warning"
                        ? "border-amber/50 bg-amber/10 text-amber"
                        : "border-current/20 bg-current/5",
                  )}
                >
                  {DTC_SEVERITY_LABELS[event.severity]}
                </span>
                <span
                  className={cn(
                    "rounded-[2px] border px-2 py-0.5 font-semibold",
                    event.status === "cleared"
                      ? "border-emerald/50 bg-emerald/10 text-emerald"
                      : event.status === "acknowledged"
                        ? "border-amber/50 bg-amber/10 text-amber"
                        : "border-crimson/50 bg-crimson/10 text-crimson",
                  )}
                >
                  {DTC_STATUS_LABELS[event.status]}
                </span>
                <span className="num rounded-[2px] border border-current/20 px-2 py-0.5">
                  Kemunculan: {event.occurrence_count}x
                </span>
                <span className="num rounded-[2px] border border-current/20 px-2 py-0.5">
                  Durasi: {formatDtcDuration(event.duration_minutes)}
                </span>
              </div>

              <section className={cn(cardClass, "min-w-0 space-y-2 overflow-hidden")}>
                <h3 className="break-words text-sm font-semibold [overflow-wrap:anywhere]">
                  {event.decoded.title_id}
                </h3>
                <p className={cn("num break-words [overflow-wrap:anywhere]", mutedClass)}>
                  {event.decoded.standard_label}
                </p>
                <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                  <div>
                    <div className={mutedClass}>Pertama Terdeteksi</div>
                    <div className="num font-medium">
                      {event.first_seen_wib ?? formatWibTimestamp(event.first_seen_at)}
                    </div>
                  </div>
                  <div>
                    <div className={mutedClass}>Terakhir Terdeteksi</div>
                    <div className="num font-medium">
                      {event.last_seen_wib ?? formatWibTimestamp(event.last_seen_at)}
                    </div>
                  </div>
                  {event.cleared_at && (
                    <div className="sm:col-span-2">
                      <div className={mutedClass}>Cleared Otomatis (CAN Sehat)</div>
                      <div className="num font-medium text-emerald">
                        {event.cleared_wib ?? formatWibTimestamp(event.cleared_at)}
                      </div>
                    </div>
                  )}
                </div>
              </section>

              <section className={cn(cardClass, "space-y-2")}>
                <h3 className="text-sm font-semibold">Analisa SAE J2012</h3>
                <div>
                  <div className="font-semibold">Kemungkinan Penyebab</div>
                  <ul className="mt-1 list-disc space-y-1 pl-4">
                    {event.decoded.possible_causes.map((cause) => (
                      <li key={cause}>{cause}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <div className="font-semibold">Dampak ke Kendaraan</div>
                  <p className={cn("mt-0.5 leading-relaxed", mutedClass)}>{event.decoded.impact}</p>
                </div>
                <div>
                  <div className="font-semibold">Rekomendasi Tindakan Awal</div>
                  <p className="mt-0.5 leading-relaxed">{event.decoded.recommended_action}</p>
                </div>
              </section>

              <section className={cn(cardClass, "space-y-2")}>
                <h3 className="text-sm font-semibold">Freeze-Frame Snapshot</h3>
                {!ff ? (
                  <p className={mutedClass}>Tidak ada snapshot freeze-frame pada kejadian ini.</p>
                ) : (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {[
                      {
                        label: "Tegangan Aki",
                        val: typeof ff.v_bat === "number" ? `${ff.v_bat.toFixed(2)} V` : "-",
                      },
                      {
                        label: "Tegangan ECU",
                        val:
                          typeof ff.ecu_v === "number" && ff.ecu_v > 0
                            ? `${ff.ecu_v.toFixed(2)} V`
                            : "-",
                      },
                      {
                        label: "Suhu Coolant",
                        val: typeof ff.temp_c === "number" ? `${ff.temp_c} °C` : "-",
                      },
                      {
                        label: "Suhu RTC",
                        val:
                          typeof ff.rtc_temp_c === "number"
                            ? `${ff.rtc_temp_c.toFixed(1)} °C`
                            : "-",
                      },
                      { label: "RPM Mesin", val: typeof ff.rpm === "number" ? `${ff.rpm}` : "-" },
                      {
                        label: "Kecepatan",
                        val: typeof ff.speed_kmh === "number" ? `${ff.speed_kmh} km/h` : "-",
                      },
                      {
                        label: "Sinyal RSSI",
                        val: typeof ff.rssi === "number" ? `${ff.rssi} dBm` : "-",
                      },
                      {
                        label: "Status Mesin",
                        val: ff.engine_on ? "Hidup" : "Standby",
                      },
                    ].map((cell) => (
                      <div
                        key={cell.label}
                        className="rounded-[2px] border border-current/15 px-2.5 py-2"
                      >
                        <div className={mutedClass}>{cell.label}</div>
                        <div className="num mt-0.5 font-semibold">{cell.val}</div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className={cn(cardClass, "space-y-3")}>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">Penanganan &amp; Tiket Servis</h3>
                  {event.ticket_code && (
                    <span className="num rounded-[2px] border border-current/20 px-2 py-0.5 font-semibold">
                      Tiket: {event.ticket_code} ({event.ticket_status ?? "OPEN"})
                    </span>
                  )}
                </div>

                {event.acknowledged_by_name && (
                  <p className={mutedClass}>
                    Terakhir ditangani oleh <strong>{event.acknowledged_by_name}</strong> pada{" "}
                    <span className="num">
                      {event.acknowledged_wib ?? formatWibTimestamp(event.acknowledged_at)}
                    </span>
                  </p>
                )}

                {canManage && isLiveMode ? (
                  <>
                    <form onSubmit={handleAckSubmit} className="space-y-2">
                      <label className="block space-y-1">
                        <span className="font-medium">Catatan Teknisi</span>
                        <textarea
                          rows={2}
                          value={note}
                          onChange={(e) => setNote(e.target.value)}
                          placeholder="Tuliskan hasil pengecekan awal atau tindakan sementara..."
                          className={inputClass}
                        />
                      </label>
                      <button
                        type="submit"
                        disabled={submittingAck}
                        className={cn(
                          "orion-press inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[2px] px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 sm:min-h-[36px]",
                          isGcui
                            ? "gcui-focus gcui-btn-primary"
                            : "bg-foreground text-background hover:bg-foreground/90",
                        )}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{submittingAck ? "Menyimpan..." : "Tandai Ditangani"}</span>
                      </button>
                    </form>

                    <div className="flex flex-wrap items-end gap-2 border-t border-current/15 pt-3">
                      <label className="min-w-[180px] flex-1 space-y-1">
                        <span className="font-medium">Teknisi Penanggung Jawab (Opsional)</span>
                        <input
                          type="text"
                          value={assignedTo}
                          onChange={(e) => setAssignedTo(e.target.value)}
                          placeholder="Nama teknisi"
                          className={inputClass}
                        />
                      </label>
                      <button
                        type="button"
                        disabled={submittingTicket}
                        onClick={() => void handleTicketClick()}
                        className={cn(
                          "orion-press inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[2px] border px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 sm:min-h-[36px]",
                          isGcui
                            ? "gcui-focus gcui-btn-secondary"
                            : "border-input bg-background text-foreground hover:bg-secondary",
                        )}
                      >
                        <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {event.ticket_code ? "Perbarui Tiket Servis" : "Buat Tiket Servis"}
                        </span>
                      </button>
                    </div>
                  </>
                ) : (
                  <p className={mutedClass}>
                    {!isLiveMode
                      ? "Tindakan simpan dan pembuatan tiket aktif pada mode LIVE_API."
                      : "Akun Anda memiliki akses baca saja untuk data DTC."}
                  </p>
                )}
              </section>

              <section className={cn(cardClass, "space-y-2")}>
                <div className="flex items-center gap-1.5">
                  <ClipboardList className="h-4 w-4" aria-hidden="true" />
                  <h3 className="text-sm font-semibold">Riwayat DTC Unit {event.unit_id}</h3>
                </div>
                {unitHistory.length === 0 ? (
                  <p className={mutedClass}>Belum ada riwayat kejadian lain untuk unit ini.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {unitHistory.map((hist) => (
                      <li
                        key={hist.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-current/10 px-2.5 py-1.5"
                      >
                        <div>
                          <span className="num font-semibold">{hist.code}</span>{" "}
                          <span className={mutedClass}>· {DTC_STATUS_LABELS[hist.status]}</span>
                        </div>
                        <span className={cn("num", mutedClass)}>
                          {hist.last_seen_wib ?? formatWibTimestamp(hist.last_seen_at)} (
                          {hist.occurrence_count}x)
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
