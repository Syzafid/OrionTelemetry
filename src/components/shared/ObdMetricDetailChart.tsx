import { Database } from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  formatMetricDelta,
  formatMetricValue,
  type DiagnosticMetricChartPoint,
  type DiagnosticMetricDetailResponse,
} from "@/lib/obd-metrics";
import { cn } from "@/lib/utils";

export interface ObdMetricDetailChartProps {
  detail: DiagnosticMetricDetailResponse;
  isLiveApi: boolean;
  variant?: "gcui" | "classic" | undefined;
  selectedLogId?: number | null | undefined;
  onSelectPoint?: (point: DiagnosticMetricChartPoint) => void;
}

interface CustomTooltipPayloadItem {
  payload?: DiagnosticMetricChartPoint;
}

function MetricTooltip({
  active,
  payload,
  detail,
  isGcui,
}: {
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
  detail: DiagnosticMetricDetailResponse;
  isGcui: boolean;
}) {
  if (!active || !payload || payload.length === 0 || !payload[0]?.payload) {
    return null;
  }
  const pt = payload[0].payload;
  const m = detail.metric;
  const cmp = detail.compare_metric;

  return (
    <div
      className={cn(
        "min-w-[210px] rounded-[2px] border p-2.5 text-xs shadow-none",
        isGcui
          ? "border-[var(--gc-border-strong)] bg-[var(--gc-surface)] text-[var(--gc-ink)]"
          : "border-border bg-card text-foreground",
      )}
    >
      <div className="mb-1.5 flex items-center justify-between gap-3 border-b pb-1 border-current/15">
        <span className="font-mono font-semibold tabular-nums">{pt.label_time} WIB</span>
        <span className="font-mono tabular-nums opacity-75">
          #{pt.boot}/{pt.seq}
        </span>
      </div>
      <div className="space-y-1 tabular-nums">
        <div className="flex items-center justify-between gap-3">
          <span>Fase</span>
          <span className="font-semibold">{pt.engine_on ? "Mesin Hidup" : "Standby"}</span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span>{m.label}</span>
          <span className="font-mono font-semibold">
            {formatMetricValue(pt.value, m.decimals)} {m.unit}
          </span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span>Delta</span>
          <span className="font-mono">
            {formatMetricDelta(pt.delta, m.decimals)} {m.unit}
          </span>
        </div>
        {cmp && pt.compare_value !== null && (
          <div className="flex items-center justify-between gap-3">
            <span>{cmp.label}</span>
            <span className="font-mono font-semibold">
              {formatMetricValue(pt.compare_value, cmp.decimals)} {cmp.unit}
            </span>
          </div>
        )}
        {pt.is_anomaly && (
          <div className={cn("font-semibold", isGcui ? "text-[#C5221F]" : "text-crimson")}>
            Status: Anomali
          </div>
        )}
        {pt.has_dtc && (
          <div className={cn("font-semibold", isGcui ? "text-[#B06000]" : "text-amber")}>
            Indikator DTC / MIL Aktif
          </div>
        )}
      </div>
    </div>
  );
}

export function ObdMetricDetailChart({
  detail,
  isLiveApi,
  variant = "gcui",
  selectedLogId = null,
  onSelectPoint,
}: ObdMetricDetailChartProps) {
  const isGcui = variant === "gcui";
  const series = detail.chart_series;
  const metric = detail.metric;
  const compare = detail.compare_metric;
  const th = metric.thresholds;

  const cardClass = isGcui
    ? "rounded-[2px] border border-[var(--gc-border)] bg-[var(--gc-surface)] p-4"
    : "rounded-[2px] border border-hairline bg-card p-4";

  if (series.length === 0) {
    return (
      <div
        className={cn(
          cardClass,
          "flex min-h-[260px] flex-col items-center justify-center gap-2 text-center",
          isGcui ? "text-[var(--gc-ink-secondary)]" : "text-muted-foreground",
        )}
      >
        <Database className="h-6 w-6 opacity-60" aria-hidden="true" />
        <p className="text-sm font-medium">
          {isLiveApi
            ? "Belum ada rekaman untuk parameter dan filter ini."
            : "Data simulator kosong untuk filter yang dipilih."}
        </p>
        <p className="max-w-md text-xs leading-relaxed">
          {isLiveApi
            ? "Mode Live API tidak menampilkan data simulasi pengganti. Perluas rentang tanggal atau reset filter."
            : "Coba ubah filter fase, rentang nilai, atau reset filter."}
        </p>
      </div>
    );
  }

  const gridStroke = isGcui ? "var(--gc-border)" : "var(--border)";
  const tickColor = isGcui ? "var(--gc-ink-muted)" : "var(--muted-foreground)";
  const primaryColor = isGcui ? "#1A73E8" : "#2563EB";
  const compareColor = isGcui ? "#0F9D58" : "#D97706";

  const selectedPoint =
    selectedLogId !== null ? (series.find((p) => p.id === selectedLogId) ?? null) : null;

  const anomalyPoints = series.filter((p) => p.is_anomaly);
  const dtcPoints = series.filter((p) => p.has_dtc && !p.is_anomaly);

  const handleClick = (state: unknown) => {
    if (!onSelectPoint || !state || typeof state !== "object") return;
    const idx = (state as { activeTooltipIndex?: unknown }).activeTooltipIndex;
    if (typeof idx === "number" && idx >= 0 && idx < series.length) {
      onSelectPoint(series[idx]!);
    }
  };

  return (
    <div className={cn(cardClass, "space-y-3")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span
              className="inline-block h-0.5 w-4"
              style={{ backgroundColor: primaryColor }}
              aria-hidden="true"
            />
            <span>
              {metric.label} ({metric.unit})
            </span>
          </span>
          {compare && (
            <span className="inline-flex items-center gap-1.5 font-medium">
              <span
                className="inline-block h-0.5 w-4 border-t-2 border-dashed"
                style={{ borderColor: compareColor }}
                aria-hidden="true"
              />
              <span>
                {compare.label} ({compare.unit})
              </span>
            </span>
          )}
        </div>
        <span
          className={cn(
            "text-xs tabular-nums",
            isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground",
          )}
        >
          {series.length} titik grafik
        </span>
      </div>

      {detail.meta.downsampled && (
        <div
          className={cn(
            "rounded-[2px] border px-3 py-1.5 text-xs",
            isGcui
              ? "border-[var(--gc-border)] bg-[var(--gc-surface-alt)] text-[var(--gc-ink-secondary)]"
              : "border-hairline bg-secondary/40 text-muted-foreground",
          )}
        >
          Grafik menampilkan {detail.meta.chart_points} dari {detail.meta.total_matched} rekaman
          tersampling sambil menjaga puncak, anomali, dan titik DTC.
        </div>
      )}

      <div className="h-[320px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={series}
            margin={{ top: 12, right: compare ? 16 : 12, left: 6, bottom: 8 }}
            onClick={handleClick}
          >
            <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" />
            <XAxis dataKey="label_time" tick={{ fill: tickColor, fontSize: 11 }} minTickGap={24} />
            <YAxis
              yAxisId="left"
              tick={{ fill: tickColor, fontSize: 11 }}
              width={54}
              label={{
                value: metric.unit,
                angle: -90,
                position: "insideLeft",
                fill: tickColor,
                fontSize: 11,
              }}
            />
            {compare && (
              <YAxis
                yAxisId="right"
                orientation="right"
                tick={{ fill: tickColor, fontSize: 11 }}
                width={54}
                label={{
                  value: compare.unit,
                  angle: 90,
                  position: "insideRight",
                  fill: tickColor,
                  fontSize: 11,
                }}
              />
            )}
            <Tooltip content={<MetricTooltip detail={detail} isGcui={isGcui} />} />

            {th.crit_low !== null && (
              <ReferenceLine
                yAxisId="left"
                y={th.crit_low}
                stroke="#DC2626"
                strokeDasharray="4 3"
                label={{ value: `Kritis ${th.crit_low}`, fill: "#DC2626", fontSize: 11 }}
              />
            )}
            {th.warn_low !== null && (
              <ReferenceLine
                yAxisId="left"
                y={th.warn_low}
                stroke="#D97706"
                strokeDasharray="3 3"
                label={{ value: `Waspada ${th.warn_low}`, fill: "#D97706", fontSize: 11 }}
              />
            )}
            {th.warn_high !== null && (
              <ReferenceLine
                yAxisId="left"
                y={th.warn_high}
                stroke="#D97706"
                strokeDasharray="3 3"
                label={{ value: `Waspada ${th.warn_high}`, fill: "#D97706", fontSize: 11 }}
              />
            )}
            {th.crit_high !== null && (
              <ReferenceLine
                yAxisId="left"
                y={th.crit_high}
                stroke="#DC2626"
                strokeDasharray="4 3"
                label={{ value: `Kritis ${th.crit_high}`, fill: "#DC2626", fontSize: 11 }}
              />
            )}

            {selectedPoint && (
              <ReferenceLine
                yAxisId="left"
                x={selectedPoint.label_time}
                stroke={isGcui ? "#202124" : "#E5E7EB"}
                strokeWidth={1.5}
              />
            )}

            <Line
              yAxisId="left"
              type="monotone"
              dataKey="value"
              name={metric.label}
              stroke={primaryColor}
              strokeWidth={2}
              dot={false}
              isAnimationActive={false}
            />

            {compare && (
              <Line
                yAxisId="right"
                type="monotone"
                dataKey="compare_value"
                name={compare.label}
                stroke={compareColor}
                strokeWidth={1.8}
                strokeDasharray="4 3"
                dot={false}
                isAnimationActive={false}
              />
            )}

            {anomalyPoints.slice(0, 60).map((pt) => (
              <ReferenceDot
                key={`anom-${pt.id}`}
                yAxisId="left"
                x={pt.label_time}
                y={pt.value}
                r={4}
                fill="#DC2626"
                stroke="#FFFFFF"
                strokeWidth={1}
              />
            ))}

            {dtcPoints.slice(0, 60).map((pt) => (
              <ReferenceDot
                key={`dtc-${pt.id}`}
                yAxisId="left"
                x={pt.label_time}
                y={pt.value}
                r={3.5}
                fill="#D97706"
                stroke="#FFFFFF"
                strokeWidth={1}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
