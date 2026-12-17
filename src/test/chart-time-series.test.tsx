import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { voltageHistory } from "@/data/mockTelemetry";
import {
  filterSeriesByTimeRange,
  formatCompactCategoryTick,
  prepareChartTimeSeries,
} from "@/lib/chart-time-series";
import { TelemetryChartTooltip } from "@/components/shared/TelemetryChartTooltip";

describe("Multi-Resolution Voltage History & Smart Time-Series Axis", () => {
  it("provides detailed 15m (1-min step) and 1h intra-hour points in simulator voltageHistory()", () => {
    const pts = voltageHistory(12.24, false);
    expect(pts).toHaveLength(64);
    expect(pts[pts.length - 1]!.v).toBe(12.24);
    expect(typeof pts[0]!.rtc_temp_c).toBe("number");

    for (let i = 1; i < pts.length; i++) {
      expect(pts[i]!.ts!).toBeGreaterThan(pts[i - 1]!.ts!);
    }

    const win15m = prepareChartTimeSeries(pts, "15m", { maxTicks: 6 });
    expect(win15m.useNumericAxis).toBe(true);
    expect(win15m.points.length).toBe(16);
    expect(win15m.isSparseWindow).toBe(false);
    expect(win15m.ticks.length).toBeGreaterThanOrEqual(3);
    expect(win15m.ticks.length).toBeLessThanOrEqual(6);

    const win1h = prepareChartTimeSeries(pts, "1h", { maxTicks: 6 });
    expect(win1h.points.length).toBe(31);
    expect(win1h.ticks.length).toBeLessThanOrEqual(6);

    const win6h = prepareChartTimeSeries(pts, "6h", { maxTicks: 6 });
    expect(win6h.points.length).toBeGreaterThanOrEqual(45);
    expect(win6h.ticks.length).toBeLessThanOrEqual(6);
  });

  it("caps 24h and all X-axis ticks cleanly so labels never overlap", () => {
    const pts = voltageHistory(12.62, false);
    const win24h = prepareChartTimeSeries(pts, "24h", { maxTicks: 6 });
    const winAll = prepareChartTimeSeries(pts, "all", { maxTicks: 6 });

    expect(win24h.points).toHaveLength(64);
    expect(win24h.ticks.length).toBeGreaterThanOrEqual(3);
    expect(win24h.ticks.length).toBeLessThanOrEqual(6);
    expect(winAll.ticks.length).toBeLessThanOrEqual(6);

    for (let i = 1; i < win24h.ticks.length; i++) {
      expect(win24h.ticks[i]!).toBeGreaterThan(win24h.ticks[i - 1]!);
    }
    expect(win24h.formatTick(win24h.ticks[0]!)).toMatch(/^\d{2}:\d{2}$/);
  });

  it("never leaks stale 24h deep-sleep records into 15m and discloses sparse windows honestly", () => {
    const baseTs = 1792000000;
    const sleep6hSeries = [
      { t: "18:00", v: 12.68, ts: baseTs },
      { t: "00:00", v: 12.65, ts: baseTs + 6 * 3600 },
      { t: "06:00", v: 12.62, ts: baseTs + 12 * 3600 },
      { t: "12:00", v: 12.59, ts: baseTs + 18 * 3600 },
    ];

    const filtered15m = filterSeriesByTimeRange(sleep6hSeries, "15m");
    expect(filtered15m).toHaveLength(1);
    expect(filtered15m[0]!.t).toBe("12:00");

    const model15m = prepareChartTimeSeries(sleep6hSeries, "15m", { maxTicks: 6 });
    expect(model15m.isSparseWindow).toBe(true);
    expect(model15m.sparseNotice).toContain("Hanya 1 sampel");
  });

  it("uses HH:MM:SS on high-frequency 5s bench captures for 15m and discloses shorter history on 24h", () => {
    const baseTs = 1792040000;
    const bench5s = Array.from({ length: 24 }, (_, idx) => ({
      t: `11:45:${String((idx * 5) % 60).padStart(2, "0")}`,
      v: Number((12.42 - idx * 0.002).toFixed(3)),
      ts: baseTs + idx * 5,
    }));

    const model15m = prepareChartTimeSeries(bench5s, "15m", { maxTicks: 5 });
    expect(model15m.points).toHaveLength(24);
    expect(model15m.formatTick(bench5s[0]!.ts)).toMatch(/^\d{2}:\d{2}:\d{2}$/);
    expect(model15m.isWindowWiderThanData).toBe(true);

    const modelAll = prepareChartTimeSeries(bench5s, "all", { maxTicks: 6 });
    expect(modelAll.isWindowWiderThanData).toBe(false);

    const model24h = prepareChartTimeSeries(bench5s, "24h", { maxTicks: 6 });
    expect(model24h.isWindowWiderThanData).toBe(true);
    expect(model24h.sparseNotice).toContain("Riwayat tersimpan");
  });

  it("formats TelemetryChartTooltip WIB header when Recharts passes numeric epoch ts and compacts dense category ticks", () => {
    expect(formatCompactCategoryTick("11:45:30", 16)).toBe("11:45");
    expect(formatCompactCategoryTick("11:45:30", 6)).toBe("11:45:30");

    const sampleTs = 1792040400;
    render(
      <TelemetryChartTooltip
        active
        label={sampleTs}
        variant="gcui"
        critV={11.8}
        altVerifyV={13.5}
        payload={[
          {
            dataKey: "v",
            name: "Tegangan Aki (V)",
            value: 12.18,
            color: "#1967d2",
            payload: { tooltipTime: "12:00:00 WIB", t: "12:00", ts: sampleTs },
          },
        ]}
      />,
    );

    expect(screen.getByText("Pukul 12:00:00 WIB")).toBeInTheDocument();
    expect(screen.queryByText(String(sampleTs))).not.toBeInTheDocument();
  });
});
