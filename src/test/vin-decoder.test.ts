import { describe, expect, it } from "vitest";
import { UNITS } from "@/data/mockTelemetry";
import { applyRemoteUpdate } from "@/lib/telemetry-sync";
import { decodeVinClient, isValidVin, resolveUnitVinMetadata } from "@/lib/vin-decoder";

describe("ISO 3779 Client VIN Decoder & Sync", () => {
  it("decodes Mirage placeholder VIN with Thailand WMI, A03A chassis, and 2015 year", () => {
    const d = decodeVinClient("MMBXNA03AFH001201");
    expect(d).not.toBeNull();
    expect(d?.brand).toBe("Mitsubishi");
    expect(d?.country).toBe("Thailand");
    expect(d?.chassis_code).toBe("A03A");
    expect(d?.model).toBe("MITSUBISHI MIRAGE");
    expect(d?.engine_family).toBe("1.2L 3A92 MIVEC");
    expect(d?.year).toBe(2015);
    expect(d?.confidence).toBe("high");
    expect(d?.is_placeholder).toBe(true);
    expect(d?.summary).toBe("MITSUBISHI MIRAGE (2015, Thailand)");
  });

  it("decodes Indonesian Xpander and Thai Pajero Sport VINs accurately", () => {
    const xpander = decodeVinClient("MK2NCWPARPN012345");
    expect(xpander?.brand).toBe("Mitsubishi");
    expect(xpander?.country).toBe("Indonesia");
    expect(xpander?.model).toBe("MITSUBISHI XPANDER");
    expect(xpander?.year).toBe(2023);
    expect(xpander?.confidence).toBe("high");
    expect(xpander?.is_placeholder).toBe(false);

    const pajero = decodeVinClient("MMBGUKS1WRH004567");
    expect(pajero?.brand).toBe("Mitsubishi");
    expect(pajero?.country).toBe("Thailand");
    expect(pajero?.model).toBe("MITSUBISHI PAJERO SPORT");
    expect(pajero?.year).toBe(2024);
    expect(pajero?.confidence).toBe("high");
  });

  it("rejects empty, placeholder, short, or I/O/Q containing VINs", () => {
    expect(isValidVin("")).toBe(false);
    expect(isValidVin("UNREGISTERED")).toBe(false);
    expect(isValidVin("MMBXNA03AFH00120")).toBe(false);
    expect(decodeVinClient("MMBXNA03AFH00120I")).toBeNull();
    expect(decodeVinClient("")).toBeNull();
  });

  it("preserves vin_decoded across applyRemoteUpdate and maintains referential equality when unchanged", () => {
    const initialUnits = UNITS.map((u) => ({ ...u, telemetry: { ...u.telemetry } }));
    const baseUnit = initialUnits[0]!;
    const decoded = decodeVinClient("MK2NCWPARPN012345")!;
    const payload = {
      units: [
        {
          unit_id: baseUnit.unit_id,
          vin: "MK2NCWPARPN012345",
          vin_decoded: decoded,
          telemetry: { ...baseUnit.telemetry },
        },
      ],
    };

    const next1 = applyRemoteUpdate(initialUnits, payload, baseUnit.unit_id);
    expect(next1).not.toBe(initialUnits);
    expect(next1[0]?.vin_decoded?.model).toBe("MITSUBISHI XPANDER");
    expect(resolveUnitVinMetadata(next1[0]!)?.chassis_code).toBe("NCWP");

    const next2 = applyRemoteUpdate(next1, payload, baseUnit.unit_id);
    expect(next2).toBe(next1);
  });
});
