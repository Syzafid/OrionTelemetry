import { useMemo, useState } from "react";
import { BatteryWarning, CheckCircle2, Clock, Flame, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { useTelemetry } from "@/context/TelemetryContext";
import { ALT_VERIFY_V, voltageHistory } from "@/data/mockTelemetry";
import { computeBatteryPrediction } from "@/lib/battery-analytics";
import { classifyUnitHealthCategory } from "@/lib/fleet-filter";
import { formatGcuiPredictionStatus } from "./gcui-formatters";
import {
  GcuiCard,
  GcuiEmptyState,
  GcuiKpiCard,
  GcuiPageHeader,
  GcuiProgressBar,
  GcuiStatusPill,
} from "./GcuiPrimitives";
import { useGcuiIsCompact } from "./use-gcui-media";
import { cn } from "@/lib/utils";

interface GcuiWarmupPageProps {
  onInspectUnit: (unitId: string) => void;
}

type WarmupFilter = "ALL" | "URGENT" | "ACTIVE";

export function GcuiWarmupPage({ onInspectUnit }: GcuiWarmupPageProps) {
  const { units, configs, history, dispatchWarmup } = useTelemetry();
  const [filter, setFilter] = useState<WarmupFilter>("ALL");
  const isCompact = useGcuiIsCompact();

  const rows = useMemo(() => {
    return units
      .map((u) => {
        const critV = configs[u.unit_id]?.crit_v ?? 11.8;
        const hist =
          history[u.unit_id] && history[u.unit_id]!.length >= 1
            ? history[u.unit_id]!
            : voltageHistory(u.telemetry.v_bat, u.telemetry.engine_on);
        const pred = computeBatteryPrediction(
          hist,
          u.telemetry.v_bat,
          critV,
          u.telemetry.engine_on,
          u.telemetry.rtc_temp_c,
        );
        const category = classifyUnitHealthCategory(u, critV);
        const priorityScore =
          category === "CRITICAL"
            ? 0
            : category === "WARNING"
              ? 1
              : u.telemetry.engine_on || u.state === "WARMUP"
                ? 2
                : 3;

        return { unit: u, critV, pred, category, priorityScore };
      })
      .sort(
        (a, b) =>
          a.priorityScore - b.priorityScore || a.unit.telemetry.v_bat - b.unit.telemetry.v_bat,
      );
  }, [units, configs, history]);

  const counts = useMemo(() => {
    let urgent = 0;
    let standbyWarn = 0;
    let warming = 0;
    let healthy = 0;
    for (const r of rows) {
      if (r.category === "CRITICAL") urgent++;
      else if (r.category === "WARNING") standbyWarn++;
      else if (r.unit.telemetry.engine_on || r.unit.state === "WARMUP") warming++;
      else healthy++;
    }
    return { urgent, standbyWarn, warming, healthy };
  }, [rows]);

  const visibleRows = useMemo(() => {
    if (filter === "URGENT") {
      return rows.filter((r) => r.category !== "HEALTHY");
    }
    if (filter === "ACTIVE") {
      return rows.filter((r) => r.unit.telemetry.engine_on || r.unit.state === "WARMUP");
    }
    return rows;
  }, [rows, filter]);

  return (
    <div className="flex flex-col">
      <GcuiPageHeader
        groupLabel="Operasional"
        title="Antrean Pemanasan Mesin"
        subtitle="Prioritas penjadwalan pemanasan unit untuk menjaga tegangan aki tetap di atas batas starter"
      />

      <div className="space-y-5 p-4 sm:p-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <GcuiKpiCard
            label="Prioritas Segera"
            value={counts.urgent}
            unit="unit"
            deltaText="Tegangan di bawah ambang kritis"
            tone={counts.urgent > 0 ? "danger" : "success"}
            icon={<BatteryWarning className="h-4 w-4" aria-hidden="true" />}
          />
          <GcuiKpiCard
            label="Siaga Penurunan"
            value={counts.standbyWarn}
            unit="unit"
            deltaText="Di bawah 12.30 V tanpa mesin menyala"
            tone={counts.standbyWarn > 0 ? "warning" : "success"}
            icon={<Clock className="h-4 w-4" aria-hidden="true" />}
          />
          <GcuiKpiCard
            label="Sedang Pemanasan"
            value={counts.warming}
            unit="unit"
            deltaText="Alternator sedang mengisi aki"
            tone="info"
            icon={<Flame className="h-4 w-4" aria-hidden="true" />}
          />
          <GcuiKpiCard
            label="Cadangan Sehat"
            value={counts.healthy}
            unit="unit"
            deltaText="Tegangan stabil di atas 12.30 V"
            tone="success"
            icon={<ShieldCheck className="h-4 w-4" aria-hidden="true" />}
          />
        </div>

        <GcuiCard
          title="Daftar Prioritas Pemanasan"
          subtitle="Diurutkan berdasarkan tingkat urgensi dan prediksi waktu menuju kritis (TTC)"
          noPadding
          actions={
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label="Filter antrean"
            >
              {(
                [
                  { id: "ALL", label: "Semua Unit" },
                  { id: "URGENT", label: "Butuh Pemanasan" },
                  { id: "ACTIVE", label: "Sedang Aktif" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFilter(opt.id)}
                  className={`gcui-focus min-h-[44px] rounded-full border px-3 text-xs font-medium transition-colors lg:min-h-[32px] ${
                    filter === opt.id
                      ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
                      : "border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          }
        >
          {visibleRows.length === 0 ? (
            <div className="p-6">
              <GcuiEmptyState
                title="Tidak ada unit pada kategori ini"
                description="Pilih filter Semua Unit untuk melihat seluruh armada di gudang"
              />
            </div>
          ) : isCompact ? (
            <ul
              aria-label="Daftar antrean pemanasan"
              className="divide-y divide-[var(--gc-border)]"
            >
              {visibleRows.map(({ unit, pred, category }) => {
                const isWarming = unit.telemetry.engine_on || unit.state === "WARMUP";
                const pillTone =
                  category === "CRITICAL"
                    ? "danger"
                    : category === "WARNING"
                      ? "warning"
                      : isWarming
                        ? "info"
                        : "success";
                const pillLabel =
                  category === "CRITICAL"
                    ? "Segera"
                    : category === "WARNING"
                      ? "Perlu Pantau"
                      : isWarming
                        ? "Mengisi"
                        : "Stabil";
                const altPct = Math.min(
                  100,
                  Math.max(
                    0,
                    Math.round(((unit.telemetry.v_bat - 11.8) / (ALT_VERIFY_V - 11.8)) * 100),
                  ),
                );

                return (
                  <li key={unit.unit_id} className="space-y-3 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onInspectUnit(unit.unit_id)}
                        className="gcui-focus min-h-[44px] min-w-0 flex-1 text-left"
                      >
                        <p className="truncate text-sm font-medium text-[var(--gc-primary)]">
                          {unit.bay} · {unit.model} {unit.trim}
                        </p>
                        <p className="gcui-mono text-xs text-[var(--gc-ink-muted)]">
                          {unit.unit_id}
                        </p>
                      </button>
                      <GcuiStatusPill label={pillLabel} tone={pillTone} />
                    </div>

                    <div className="grid grid-cols-2 gap-3 rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] p-3 text-xs">
                      <div className="space-y-1">
                        <span className="text-[var(--gc-ink-muted)]">Voltase & Target</span>
                        <p className="gcui-mono text-sm font-medium text-[var(--gc-ink)]">
                          {unit.telemetry.v_bat.toFixed(2)} V
                        </p>
                        {isWarming ? (
                          <GcuiProgressBar
                            value={altPct}
                            tone="info"
                            label={`Target pengisian ${unit.unit_id}`}
                          />
                        ) : (
                          <p className="gcui-mono text-[var(--gc-ink-muted)]">
                            {pred.slopeMvPerHour >= 0
                              ? `+${pred.slopeMvPerHour} mV/jam`
                              : `${pred.slopeMvPerHour} mV/jam`}
                          </p>
                        )}
                      </div>
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[var(--gc-ink-muted)]">SOC 25°C</span>
                          <span className="gcui-mono font-medium text-[var(--gc-ink)]">
                            {pred.tempCompensatedSocPct}%
                          </span>
                        </div>
                        <GcuiProgressBar
                          value={pred.tempCompensatedSocPct}
                          tone={pillTone}
                          label={`SOC ${unit.unit_id}`}
                        />
                        <p className="truncate text-[var(--gc-ink-muted)]">
                          {formatGcuiPredictionStatus(pred.statusText)}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        dispatchWarmup(unit.unit_id);
                        toast.success(`Instruksi pemanasan dikirim ke ${unit.unit_id}`);
                      }}
                      disabled={isWarming}
                      className={cn(
                        "gcui-focus gcui-btn-secondary inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-[4px] px-3 text-xs font-medium disabled:opacity-50",
                      )}
                    >
                      {isWarming ? (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5 text-[var(--gc-success)]" />
                          <span>Sedang Pemanasan (Target {ALT_VERIFY_V.toFixed(1)} V)</span>
                        </>
                      ) : (
                        <>
                          <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Kirim Pemanasan</span>
                        </>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-label="Tabel prioritas pemanasan"
              className="gcui-table-region overflow-x-auto"
            >
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-[var(--gc-border)] bg-[var(--gc-surface-alt)] text-xs font-medium text-[var(--gc-ink-secondary)]">
                  <tr>
                    <th className="py-2.5 pl-4 pr-3">Unit & Bay</th>
                    <th className="px-3 py-2.5">Kondisi</th>
                    <th className="px-3 py-2.5 text-right">Voltase</th>
                    <th className="px-3 py-2.5 text-right">Laju Kuras</th>
                    <th className="px-3 py-2.5">SOC 25°C</th>
                    <th className="px-3 py-2.5">Estimasi / TTC</th>
                    <th className="py-2.5 pl-3 pr-4 text-right">Tindakan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--gc-border)]">
                  {visibleRows.map(({ unit, pred, category }) => {
                    const isWarming = unit.telemetry.engine_on || unit.state === "WARMUP";
                    const pillTone =
                      category === "CRITICAL"
                        ? "danger"
                        : category === "WARNING"
                          ? "warning"
                          : isWarming
                            ? "info"
                            : "success";
                    const pillLabel =
                      category === "CRITICAL"
                        ? "Segera"
                        : category === "WARNING"
                          ? "Perlu Pantau"
                          : isWarming
                            ? "Mengisi"
                            : "Stabil";
                    const altPct = Math.min(
                      100,
                      Math.max(
                        0,
                        Math.round(((unit.telemetry.v_bat - 11.8) / (ALT_VERIFY_V - 11.8)) * 100),
                      ),
                    );

                    return (
                      <tr
                        key={unit.unit_id}
                        onClick={() => onInspectUnit(unit.unit_id)}
                        className="cursor-pointer hover:bg-[var(--gc-hover)]"
                      >
                        <td className="py-3 pl-4 pr-3 whitespace-nowrap">
                          <span className="font-medium text-[var(--gc-primary)]">
                            {unit.bay} · {unit.model} {unit.trim}
                          </span>
                          <span className="block gcui-mono text-xs text-[var(--gc-ink-muted)]">
                            {unit.unit_id}
                          </span>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <GcuiStatusPill label={pillLabel} tone={pillTone} />
                        </td>
                        <td className="px-3 py-3 text-right gcui-mono font-medium whitespace-nowrap">
                          <div>{unit.telemetry.v_bat.toFixed(2)} V</div>
                          {isWarming && (
                            <div className="mt-1 ml-auto w-20">
                              <GcuiProgressBar
                                value={altPct}
                                tone="info"
                                label={`Target pengisian ${unit.unit_id}`}
                              />
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right gcui-mono text-[var(--gc-ink-secondary)] whitespace-nowrap">
                          {pred.slopeMvPerHour >= 0
                            ? `+${pred.slopeMvPerHour} mV/jam`
                            : `${pred.slopeMvPerHour} mV/jam`}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <div className="w-24 space-y-1">
                            <div className="gcui-mono text-xs font-medium text-[var(--gc-ink)]">
                              {pred.tempCompensatedSocPct}%
                            </div>
                            <GcuiProgressBar
                              value={pred.tempCompensatedSocPct}
                              tone={pillTone}
                              label={`SOC ${unit.unit_id}`}
                            />
                          </div>
                        </td>
                        <td className="px-3 py-3 text-[var(--gc-ink-secondary)] whitespace-nowrap">
                          {formatGcuiPredictionStatus(pred.statusText)}
                        </td>
                        <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              dispatchWarmup(unit.unit_id);
                              toast.success(`Instruksi pemanasan dikirim ke ${unit.unit_id}`);
                            }}
                            disabled={isWarming}
                            className="gcui-focus gcui-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[4px] px-3 text-xs font-medium disabled:opacity-50 lg:min-h-[34px]"
                          >
                            {isWarming ? (
                              <>
                                <CheckCircle2 className="h-3.5 w-3.5 text-[var(--gc-success)]" />
                                <span>Aktif</span>
                              </>
                            ) : (
                              <>
                                <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Kirim Pemanasan</span>
                              </>
                            )}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </GcuiCard>
      </div>
    </div>
  );
}
