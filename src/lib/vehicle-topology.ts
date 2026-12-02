export type TopologyNodeId =
  "all" | "battery" | "alternator" | "powertrain" | "can_obd" | "esp32_core" | "rf_network";

export interface VehicleElectricalProfile {
  engineCode: string;
  batterySpec: string;
  alternatorSpec: string;
  alternatorAmps: string;
  batteryAh: string;
  idleRpmRange: string;
  cutInRpm: string;
  chassisLabel: string;
  fuelTankLiters: number;
  fuelType: "Bensin" | "Diesel" | "Listrik (EV)";
  rpmMax: number;
  rpmRedline: number;
}

export const MITSUBISHI_MODEL_CATALOG = [
  "PAJERO SPORT",
  "XPANDER",
  "XPANDER CROSS",
  "XFORCE",
  "DESTINATOR",
  "TRITON",
  "L300",
  "ECLIPSE CROSS",
  "OUTLANDER SPORT",
  "OUTLANDER PHEV",
  "MIRAGE",
  "L100 EV",
] as const;

/**
 * Resolves OEM electrical & engine parameters by Mitsubishi vehicle model (12V architectures).
 */
export function getVehicleElectricalProfile(model: string): VehicleElectricalProfile {
  const upper = model.toUpperCase();
  if (upper.includes("DESTINATOR")) {
    return {
      engineCode: "1.5L 4B40 MIVEC Turbo DOHC",
      batterySpec: "Aki 12V 60Ah (Q-85 / 55D23L)",
      alternatorSpec: "Alternator 12V 120A",
      alternatorAmps: "120A",
      batteryAh: "60Ah",
      idleRpmRange: "650 - 750 RPM (Idle)",
      cutInRpm: "600 RPM",
      chassisLabel: "3-Row Midsize SUV Unibody",
      fuelTankLiters: 45,
      fuelType: "Bensin",
      rpmMax: 7000,
      rpmRedline: 6200,
    };
  }
  if (upper.includes("XFORCE") || upper.includes("XPANDER")) {
    const isXforce = upper.includes("XFORCE");
    return {
      engineCode: "1.5L 4A91 MIVEC DOHC",
      batterySpec: "Aki 12V 55Ah (55B24L)",
      alternatorSpec: "Alternator 12V 90A",
      alternatorAmps: "90A",
      batteryAh: "55Ah",
      idleRpmRange: "650 - 750 RPM (Idle)",
      cutInRpm: "600 RPM",
      chassisLabel: "MPV / Compact SUV Unibody",
      fuelTankLiters: isXforce ? 42 : 45,
      fuelType: "Bensin",
      rpmMax: 7000,
      rpmRedline: 6000,
    };
  }
  if (upper.includes("ECLIPSE")) {
    return {
      engineCode: "1.5L 4B40 MIVEC Turbo DOHC",
      batterySpec: "Aki 12V 60Ah (Q-85)",
      alternatorSpec: "Alternator 12V 120A",
      alternatorAmps: "120A",
      batteryAh: "60Ah",
      idleRpmRange: "650 - 750 RPM (Idle)",
      cutInRpm: "600 RPM",
      chassisLabel: "Compact Coupe SUV Unibody",
      fuelTankLiters: 63,
      fuelType: "Bensin",
      rpmMax: 7000,
      rpmRedline: 6200,
    };
  }
  if (upper.includes("OUTLANDER")) {
    if (upper.includes("PHEV")) {
      return {
        engineCode: "2.4L 4B12 Atkinson + Dual Motor PHEV",
        batterySpec: "Aki 12V 60Ah (Aux S46B24R)",
        alternatorSpec: "DC-DC Converter 12V 120A",
        alternatorAmps: "120A",
        batteryAh: "60Ah",
        idleRpmRange: "0 - 1100 RPM (EV / Series Hybrid)",
        cutInRpm: "DC-DC Active",
        chassisLabel: "Plug-In Hybrid SUV Unibody",
        fuelTankLiters: 45,
        fuelType: "Bensin",
        rpmMax: 6500,
        rpmRedline: 5500,
      };
    }
    return {
      engineCode: "2.0L 4B11 MIVEC DOHC",
      batterySpec: "Aki 12V 60Ah (75D23L)",
      alternatorSpec: "Alternator 12V 120A",
      alternatorAmps: "120A",
      batteryAh: "60Ah",
      idleRpmRange: "650 - 750 RPM (Idle)",
      cutInRpm: "600 RPM",
      chassisLabel: "Compact SUV Unibody",
      fuelTankLiters: 63,
      fuelType: "Bensin",
      rpmMax: 7000,
      rpmRedline: 6200,
    };
  }
  if (upper.includes("MIRAGE")) {
    return {
      engineCode: "1.2L 3A92 MIVEC 3-Cyl DOHC",
      batterySpec: "Aki 12V 45Ah (44B19L)",
      alternatorSpec: "Alternator 12V 80A",
      alternatorAmps: "80A",
      batteryAh: "45Ah",
      idleRpmRange: "700 - 800 RPM (Idle)",
      cutInRpm: "650 RPM",
      chassisLabel: "Compact Hatchback Unibody",
      fuelTankLiters: 35,
      fuelType: "Bensin",
      rpmMax: 7000,
      rpmRedline: 6200,
    };
  }
  if (upper.includes("L100") || upper.includes("MINICAB")) {
    return {
      engineCode: "Motor Listrik 31 kW (20.1 kWh HV + 12V Aux)",
      batterySpec: "Aki 12V 38Ah (38B19L Aux)",
      alternatorSpec: "DC-DC Converter 12V 90A",
      alternatorAmps: "90A",
      batteryAh: "38Ah",
      idleRpmRange: "0 RPM (Electric Drive)",
      cutInRpm: "DC-DC Active",
      chassisLabel: "Kei Van Electric",
      fuelTankLiters: 0,
      fuelType: "Listrik (EV)",
      rpmMax: 5000,
      rpmRedline: 4200,
    };
  }
  if (upper.includes("L300")) {
    return {
      engineCode: "2.2L 4N14 Euro-4 Turbo Diesel",
      batterySpec: "Aki 12V 65Ah (75D26R)",
      alternatorSpec: "Alternator Denso 12V 110A",
      alternatorAmps: "110A",
      batteryAh: "65Ah",
      idleRpmRange: "700 - 800 RPM (Idle)",
      cutInRpm: "650 RPM",
      chassisLabel: "Cab-Over Ladder Frame",
      fuelTankLiters: 47,
      fuelType: "Diesel",
      rpmMax: 5000,
      rpmRedline: 4200,
    };
  }
  if (upper.includes("TRITON")) {
    return {
      engineCode: "2.4L 4N16 / 4N15 MIVEC Turbo Diesel",
      batterySpec: "Aki 12V 70Ah (80D26L)",
      alternatorSpec: "Alternator Denso 12V 130A",
      alternatorAmps: "130A",
      batteryAh: "70Ah",
      idleRpmRange: "700 - 800 RPM (Idle)",
      cutInRpm: "650 RPM",
      chassisLabel: "Pick-Up Ladder Frame 4x4",
      fuelTankLiters: 75,
      fuelType: "Diesel",
      rpmMax: 5000,
      rpmRedline: 4200,
    };
  }
  return {
    engineCode: "2.4L 4N15 MIVEC / 2.5L 4D56 Diesel",
    batterySpec: "Aki 12V 70Ah (80D26L)",
    alternatorSpec: "Alternator Denso 12V 130A",
    alternatorAmps: "130A",
    batteryAh: "70Ah",
    idleRpmRange: "700 - 800 RPM (Idle)",
    cutInRpm: "650 RPM",
    chassisLabel: "Ladder Frame Chassis",
    fuelTankLiters: 68,
    fuelType: "Diesel",
    rpmMax: 5000,
    rpmRedline: 4200,
  };
}

/**
 * Formats an elapsed duration in seconds into compact Indonesian telemetry notation.
 */
export function formatDurationCompact(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec)) return "";
  if (sec < 60) return `${sec}d lalu`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m ${sec % 60}d lalu`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}j ${Math.floor((sec % 3600) / 60)}m lalu`;
  return `${Math.floor(sec / 86400)}h ${Math.floor((sec % 86400) / 3600)}j lalu`;
}

/**
 * Formats ESP32 deep-sleep configuration seconds into human-readable Indonesian intervals.
 */
export function formatSleepInterval(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "300 Detik";
  if (sec >= 3600 && sec % 3600 === 0) {
    return `${Math.round(sec / 3600)} Jam`;
  }
  if (sec >= 60 && sec % 60 === 0) {
    return `${Math.round(sec / 60)} Menit`;
  }
  return `${Math.round(sec)} Detik`;
}
