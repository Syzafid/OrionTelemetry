import { describe, expect, it } from "vitest";
import { AUDIT_LOGS, DEFAULT_CONFIG, MOVEMENT_LOG, UNITS } from "@/data/mockTelemetry";
import {
  buildAuditLogsCsv,
  buildConfigAckSummary,
  buildDiagnosticsReportCsv,
  buildFleetDtcSummary,
  buildGateMovementCsv,
  buildVoltageSeriesCsv,
  buildWarmupHistoryCsv,
  DEFAULT_TEMPORAL_FILTER,
  filterAuditLogsAdvanced,
  filterMovementTrips,
  filterWarmupSessions,
  formatShortDayLabel,
  matchesTemporalFilter,
  parseOrionTimestamp,
  suggestNextUnitSlot,
  summarizeMovementTrips,
} from "@/lib/log-filters";
import { resolveObdDisplayState } from "@/lib/obd-diagnostics";
import { buildMovementTripRows } from "@/lib/presence-analytics";

describe("Advanced Operational Log Filtering & CSV Engine", () => {
  const refNow = new Date(2026, 9, 15, 14, 0, 0); // Kamis, 2026-10-15 14:00 WIB

  it("parses MySQL timestamps accurately into Indonesian weekdays and date parts", () => {
    const p = parseOrionTimestamp("2026-10-15 11:15:22");
    expect(p).not.toBeNull();
    expect(p?.isoDate).toBe("2026-10-15");
    expect(p?.dayOfWeek).toBe(4);
    expect(p?.dayNameId).toBe("Kamis");
    expect(p?.shortDayId).toBe("Kam");
    expect(p?.hour).toBe(11);
    expect(formatShortDayLabel("2026-10-14 15:10:51")).toBe("Rab");
    expect(parseOrionTimestamp("invalid-ts")).toBeNull();
  });

  it("matches time presets (TODAY, 7D, THIS_MONTH, CUSTOM), weekday, and shift windows", () => {
    expect(
      matchesTemporalFilter(
        "2026-10-15 11:15:22",
        { ...DEFAULT_TEMPORAL_FILTER, timePreset: "TODAY" },
        refNow,
      ),
    ).toBe(true);
    expect(
      matchesTemporalFilter(
        "2026-10-14 15:10:51",
        { ...DEFAULT_TEMPORAL_FILTER, timePreset: "TODAY" },
        refNow,
      ),
    ).toBe(false);
    expect(
      matchesTemporalFilter(
        "2026-10-12 08:30:00",
        { ...DEFAULT_TEMPORAL_FILTER, timePreset: "7D" },
        refNow,
      ),
    ).toBe(true);
    expect(
      matchesTemporalFilter(
        "2026-10-15 11:15:22",
        { ...DEFAULT_TEMPORAL_FILTER, dayOfWeek: "4", shift: "MORNING" },
        refNow,
      ),
    ).toBe(true);
    expect(
      matchesTemporalFilter(
        "2026-10-15 11:15:22",
        { ...DEFAULT_TEMPORAL_FILTER, dayOfWeek: "4", shift: "AFTERNOON" },
        refNow,
      ),
    ).toBe(false);
    expect(
      matchesTemporalFilter(
        "2026-10-13 19:21:40",
        {
          ...DEFAULT_TEMPORAL_FILTER,
          timePreset: "CUSTOM",
          fromDate: "2026-10-13",
          toDate: "2026-10-14",
          shift: "NIGHT",
        },
        refNow,
      ),
    ).toBe(true);
  });

  it("filters movement trips by unit, day-of-week, status, and computes duration summary", () => {
    const trips = buildMovementTripRows(MOVEMENT_LOG, [], false);
    const thursdayTrips = filterMovementTrips(
      trips,
      UNITS,
      {
        unitId: "ALL",
        status: "ALL",
        zone: "ALL",
        query: "",
        temporal: { ...DEFAULT_TEMPORAL_FILTER, dayOfWeek: "4" },
      },
      refNow,
    );
    expect(thursdayTrips.length).toBe(3);

    const stock03Only = filterMovementTrips(
      trips,
      UNITS,
      {
        unitId: "MITSUBISHI-STOCK-03",
        status: "RETURNED",
        zone: "ALL",
        query: "",
        temporal: DEFAULT_TEMPORAL_FILTER,
      },
      refNow,
    );
    expect(stock03Only.length).toBe(2);
    const summary = summarizeMovementTrips(thursdayTrips);
    expect(summary.totalTrips).toBe(3);
    expect(summary.activeAwayCount).toBe(2);
    expect(summary.avgDurationSec).toBeGreaterThan(0);
  });

  it("filters system audit logs by unit_id, event_type, severity, and weekday", () => {
    const logs = [
      ...AUDIT_LOGS,
      {
        id: 999,
        unit_id: "MITSUBISHI-STOCK-01",
        event_type: "VIN_CHANGED",
        severity: "WARN" as const,
        message: "VIN ECU berbeda",
        created_at: "2026-12-17 10:15:00",
      },
    ];

    const filtered = filterAuditLogsAdvanced(logs, {
      query: "",
      severity: "WARN",
      unitId: "MITSUBISHI-STOCK-01",
      eventType: "VIN_CHANGED",
      temporal: { ...DEFAULT_TEMPORAL_FILTER, dayOfWeek: "4" },
    });
    expect(filtered).toHaveLength(1);
    expect(filtered[0]?.id).toBe(999);
  });

  it("filters warmup sessions and emits UTF-8 BOM CSV exports cleanly", () => {
    const sessions = [
      {
        id: "W-1",
        unit_id: "MITSUBISHI-STOCK-01",
        bay: "A-01",
        model: "MIRAGE",
        timestamp: "08:15 WIB",
        rawTimestamp: "2026-10-15 08:15:00",
        durationSec: 620,
        peakV: 14.2,
        sopStatus: "PASS" as const,
      },
      {
        id: "W-2",
        unit_id: "MITSUBISHI-STOCK-02",
        bay: "A-02",
        model: "XPANDER",
        timestamp: "13:10 WIB",
        rawTimestamp: "2026-10-14 13:10:00",
        durationSec: 180,
        peakV: 13.8,
        sopStatus: "INCOMPLETE" as const,
      },
    ];

    const thursPass = filterWarmupSessions(sessions, {
      unitId: "MITSUBISHI-STOCK-01",
      sopStatus: "PASS",
      temporal: { ...DEFAULT_TEMPORAL_FILTER, dayOfWeek: "4" },
    });
    expect(thursPass).toHaveLength(1);

    const trips = buildMovementTripRows(MOVEMENT_LOG, [], false);
    expect(buildGateMovementCsv(trips.slice(0, 2), UNITS)).toContain("ID Sesi,Unit ID");
    expect(buildAuditLogsCsv(AUDIT_LOGS.slice(0, 2))).toContain("Tipe Event");
    expect(buildWarmupHistoryCsv(thursPass)).toContain("MITSUBISHI-STOCK-01");
    expect(buildVoltageSeriesCsv(UNITS[0]!, [{ t: "08:00", v: 12.6, temp_c: 29 }])).toContain(
      "12.60",
    );
  });

  it("summarizes fleet DTC units, Piggyback ACK states, and exports OBD-II diagnostics CSV", () => {
    const dtcUnits = UNITS.map((u, idx) =>
      idx === 0
        ? { ...u, telemetry: { ...u.telemetry, dtc: "P0102, P0562", dtc_cnt: 2, mil_on: true } }
        : u,
    );
    const dtcSummary = buildFleetDtcSummary(dtcUnits);
    expect(dtcSummary.unitsWithDtc.length).toBeGreaterThanOrEqual(1);
    expect(dtcSummary.unitsWithDtc[0]?.dtcCodes).toEqual(["P0102", "P0562"]);
    expect(dtcSummary.totalDtcCodes).toBeGreaterThanOrEqual(2);

    const cfgMap = {
      [UNITS[0]!.unit_id]: { ...DEFAULT_CONFIG(UNITS[0]!.unit_id), pending_ack: true },
      [UNITS[1]!.unit_id]: { ...DEFAULT_CONFIG(UNITS[1]!.unit_id), pending_ack: false },
    };
    const ackSummary = buildConfigAckSummary(UNITS.slice(0, 2), cfgMap);
    expect(ackSummary.pendingUnits).toHaveLength(1);
    expect(ackSummary.pendingUnits[0]?.unit_id).toBe(UNITS[0]!.unit_id);
    expect(ackSummary.syncedCount).toBe(1);

    const target = dtcUnits[0]!;
    const obd = resolveObdDisplayState(target);
    const obdCsv = buildDiagnosticsReportCsv(target, obd, ["P0102"]);
    expect(obdCsv).toContain("Sensor PCB 24/7");
    expect(obdCsv).toContain("OBD-II Mode 01");
    expect(obdCsv).toContain("P0102");
  });

  it("suggests the next unused MITSUBISHI-STOCK unit ID and bay slot cleanly", () => {
    const suggested = suggestNextUnitSlot(UNITS);
    const existingIds = new Set(UNITS.map((u) => u.unit_id.toUpperCase()));
    const existingBays = new Set(UNITS.map((u) => u.bay.toUpperCase()));
    expect(existingIds.has(suggested.unitId)).toBe(false);
    expect(existingBays.has(suggested.bay)).toBe(false);
    expect(suggested.unitId).toMatch(/^MITSUBISHI-STOCK-\d{2,}$/);
  });
});
