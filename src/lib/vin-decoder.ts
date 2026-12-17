/**
 * Offline ISO 3779 Vehicle Identification Number (VIN) Decoder.
 * Mirrors backend/dipo_api/vin_decoder.php 1:1 with zero external API calls.
 */

export interface VinDecodedMetadata {
  vin: string;
  wmi: string;
  brand: string | null;
  manufacturer: string | null;
  country: string | null;
  vds: string;
  chassis_code: string | null;
  model: string | null;
  body_type: string | null;
  engine_family: string | null;
  year: number | null;
  confidence: "high" | "medium" | "low";
  is_placeholder: boolean;
  summary: string;
}

const WMI_TABLE: Record<string, { brand: string; manufacturer: string; country: string }> = {
  MMB: {
    brand: "Mitsubishi",
    manufacturer: "Mitsubishi Motors Thailand (MMTh)",
    country: "Thailand",
  },
  MMT: {
    brand: "Mitsubishi",
    manufacturer: "Mitsubishi Motors Thailand (MMTh)",
    country: "Thailand",
  },
  ML3: {
    brand: "Mitsubishi",
    manufacturer: "Mitsubishi Motors Thailand (MMTh Export)",
    country: "Thailand",
  },
  MK2: {
    brand: "Mitsubishi",
    manufacturer: "Mitsubishi Motors Krama Yudha Indonesia (MMKI)",
    country: "Indonesia",
  },
  JMB: {
    brand: "Mitsubishi",
    manufacturer: "Mitsubishi Motors Corporation (RHD)",
    country: "Japan",
  },
  JA3: {
    brand: "Mitsubishi",
    manufacturer: "Mitsubishi Motors Corporation (Passenger)",
    country: "Japan",
  },
  JA4: {
    brand: "Mitsubishi",
    manufacturer: "Mitsubishi Motors Corporation (MPV/SUV)",
    country: "Japan",
  },
  MHF: {
    brand: "Toyota",
    manufacturer: "Toyota Motor Manufacturing Indonesia (TMMIN)",
    country: "Indonesia",
  },
  MR0: { brand: "Toyota", manufacturer: "Toyota Motor Thailand (TMT)", country: "Thailand" },
  JTD: { brand: "Toyota", manufacturer: "Toyota Motor Corporation", country: "Japan" },
  JTE: { brand: "Toyota", manufacturer: "Toyota Motor Corporation", country: "Japan" },
  JTJ: { brand: "Toyota", manufacturer: "Toyota Motor Corporation", country: "Japan" },
  MHR: { brand: "Honda", manufacturer: "Honda Prospect Motor (HPM)", country: "Indonesia" },
  JHM: { brand: "Honda", manufacturer: "Honda Motor Co.", country: "Japan" },
  MHY: { brand: "Suzuki", manufacturer: "Suzuki Indomobil Motor", country: "Indonesia" },
  JS2: { brand: "Suzuki", manufacturer: "Suzuki Motor Corporation", country: "Japan" },
  JSA: { brand: "Suzuki", manufacturer: "Suzuki Motor Corporation", country: "Japan" },
  MHK: { brand: "Daihatsu", manufacturer: "Astra Daihatsu Motor (ADM)", country: "Indonesia" },
  MNT: { brand: "Nissan", manufacturer: "Nissan Motor Thailand", country: "Thailand" },
  JN1: { brand: "Nissan", manufacturer: "Nissan Motor Co.", country: "Japan" },
  MHL: {
    brand: "Hyundai",
    manufacturer: "Hyundai Motor Manufacturing Indonesia (HMMI)",
    country: "Indonesia",
  },
  KMH: { brand: "Hyundai", manufacturer: "Hyundai Motor Company", country: "South Korea" },
  MHE: { brand: "Wuling", manufacturer: "SGMW Motor Indonesia", country: "Indonesia" },
  LZW: { brand: "Wuling", manufacturer: "SAIC-GM-Wuling", country: "China" },
  MP1: { brand: "Isuzu", manufacturer: "Isuzu Motors Thailand", country: "Thailand" },
};

const MITSUBISHI_VDS_LIST: ReadonlyArray<{
  code: string;
  model: string;
  body_type: string;
  engine_family: string;
}> = [
  {
    code: "A03A",
    model: "MITSUBISHI MIRAGE",
    body_type: "Hatchback",
    engine_family: "1.2L 3A92 MIVEC",
  },
  {
    code: "A05A",
    model: "MITSUBISHI MIRAGE",
    body_type: "Hatchback",
    engine_family: "1.0L 3A90 MIVEC",
  },
  {
    code: "A13A",
    model: "MITSUBISHI ATTRAGE",
    body_type: "Sedan",
    engine_family: "1.2L 3A92 MIVEC",
  },
  {
    code: "NC2W",
    model: "MITSUBISHI XPANDER CROSS",
    body_type: "Crossover MPV",
    engine_family: "1.5L 4A91 MIVEC",
  },
  {
    code: "NCXP",
    model: "MITSUBISHI XPANDER CROSS",
    body_type: "Crossover MPV",
    engine_family: "1.5L 4A91 MIVEC",
  },
  {
    code: "NC1W",
    model: "MITSUBISHI XPANDER",
    body_type: "MPV",
    engine_family: "1.5L 4A91 MIVEC",
  },
  {
    code: "NCWP",
    model: "MITSUBISHI XPANDER",
    body_type: "MPV",
    engine_family: "1.5L 4A91 MIVEC",
  },
  {
    code: "NCW",
    model: "MITSUBISHI XPANDER",
    body_type: "MPV",
    engine_family: "1.5L 4A91 MIVEC",
  },
  {
    code: "G05W",
    model: "MITSUBISHI XFORCE",
    body_type: "Compact SUV",
    engine_family: "1.5L 4A91 MIVEC",
  },
  {
    code: "ND1W",
    model: "MITSUBISHI XFORCE",
    body_type: "Compact SUV",
    engine_family: "1.5L 4A91 MIVEC",
  },
  {
    code: "KS1W",
    model: "MITSUBISHI PAJERO SPORT",
    body_type: "SUV",
    engine_family: "2.4L 4N15 / 2.5L 4D56 Diesel",
  },
  {
    code: "KR1W",
    model: "MITSUBISHI PAJERO SPORT",
    body_type: "SUV",
    engine_family: "2.4L 4N15 / 2.5L 4D56 Diesel",
  },
  {
    code: "KS3W",
    model: "MITSUBISHI PAJERO SPORT",
    body_type: "SUV",
    engine_family: "2.4L 4N15 / 2.5L 4D56 Diesel",
  },
  {
    code: "QX1W",
    model: "MITSUBISHI PAJERO SPORT",
    body_type: "SUV",
    engine_family: "2.4L 4N15 / 2.5L 4D56 Diesel",
  },
  {
    code: "LC2T",
    model: "MITSUBISHI TRITON",
    body_type: "Pickup",
    engine_family: "2.4L 4N15 / 4N16 Diesel",
  },
  {
    code: "KL1T",
    model: "MITSUBISHI TRITON",
    body_type: "Pickup",
    engine_family: "2.4L 4N15 / 4N16 Diesel",
  },
  {
    code: "KK1T",
    model: "MITSUBISHI TRITON",
    body_type: "Pickup",
    engine_family: "2.4L 4N15 / 4N16 Diesel",
  },
  {
    code: "KL3T",
    model: "MITSUBISHI TRITON",
    body_type: "Pickup",
    engine_family: "2.4L 4N15 / 4N16 Diesel",
  },
  {
    code: "KJ3T",
    model: "MITSUBISHI TRITON",
    body_type: "Pickup",
    engine_family: "2.4L 4N15 / 4N16 Diesel",
  },
  {
    code: "GA2W",
    model: "MITSUBISHI OUTLANDER SPORT",
    body_type: "Compact SUV",
    engine_family: "2.0L 4B11 MIVEC",
  },
  {
    code: "GA6W",
    model: "MITSUBISHI OUTLANDER SPORT",
    body_type: "Compact SUV",
    engine_family: "2.0L 4B11 MIVEC",
  },
  {
    code: "GF2W",
    model: "MITSUBISHI OUTLANDER",
    body_type: "SUV",
    engine_family: "2.0L / 2.4L MIVEC",
  },
  {
    code: "GF3W",
    model: "MITSUBISHI OUTLANDER",
    body_type: "SUV",
    engine_family: "2.0L / 2.4L MIVEC",
  },
  {
    code: "CW5W",
    model: "MITSUBISHI OUTLANDER",
    body_type: "SUV",
    engine_family: "2.0L / 2.4L MIVEC",
  },
  {
    code: "GK1W",
    model: "MITSUBISHI ECLIPSE CROSS",
    body_type: "Compact SUV",
    engine_family: "1.5L 4B40 Turbo",
  },
  {
    code: "L039",
    model: "MITSUBISHI L300",
    body_type: "Light Commercial",
    engine_family: "2.2L 4N14 / 2.5L 4D56 Diesel",
  },
  {
    code: "L300",
    model: "MITSUBISHI L300",
    body_type: "Light Commercial",
    engine_family: "2.2L 4N14 / 2.5L 4D56 Diesel",
  },
];

const YEAR_MAP: Record<string, number> = {
  A: 2010,
  B: 2011,
  C: 2012,
  D: 2013,
  E: 2014,
  F: 2015,
  G: 2016,
  H: 2017,
  J: 2018,
  K: 2019,
  L: 2020,
  M: 2021,
  N: 2022,
  P: 2023,
  R: 2024,
  S: 2025,
  T: 2026,
  V: 2027,
  W: 2028,
  X: 2029,
  Y: 2030,
  "1": 2031,
  "2": 2032,
  "3": 2033,
  "4": 2034,
  "5": 2035,
  "6": 2036,
  "7": 2037,
  "8": 2038,
  "9": 2039,
};

/** Validates an ISO 3779 17-character VIN (excludes I, O, Q). */
export function isValidVin(vin: string): boolean {
  const normalized = vin.trim().toUpperCase();
  return /^[A-HJ-NPR-Z0-9]{17}$/.test(normalized);
}

/** Decodes a 17-character ISO 3779 VIN into WMI manufacturer, Mitsubishi VDS chassis/model, and model year. */
export function decodeVinClient(vin: string): VinDecodedMetadata | null {
  const normalized = vin.trim().toUpperCase();
  if (!isValidVin(normalized)) return null;

  const wmi = normalized.slice(0, 3);
  const vds = normalized.slice(3, 9);
  const yearCode = normalized.slice(9, 10);

  const wmiInfo = WMI_TABLE[wmi] ?? null;
  const brand = wmiInfo ? wmiInfo.brand : null;
  const manufacturer = wmiInfo ? wmiInfo.manufacturer : null;
  const country = wmiInfo ? wmiInfo.country : null;

  let chassisCode: string | null = null;
  let model: string | null = null;
  let bodyType: string | null = null;
  let engineFamily: string | null = null;

  if (brand === "Mitsubishi") {
    for (const entry of MITSUBISHI_VDS_LIST) {
      if (vds.includes(entry.code)) {
        chassisCode = entry.code;
        model = entry.model;
        bodyType = entry.body_type;
        engineFamily = entry.engine_family;
        break;
      }
    }
  }

  const year = YEAR_MAP[yearCode] ?? null;
  const confidence: VinDecodedMetadata["confidence"] =
    brand !== null && model !== null ? "high" : brand !== null ? "medium" : "low";
  const isPlaceholder = normalized === "MMBXNA03AFH001201";

  const label = model ?? brand ?? "VIN Valid";
  const detailParts: string[] = [];
  if (year !== null) detailParts.push(String(year));
  if (country !== null) detailParts.push(country);
  const summary = detailParts.length > 0 ? `${label} (${detailParts.join(", ")})` : label;

  return {
    vin: normalized,
    wmi,
    brand,
    manufacturer,
    country,
    vds,
    chassis_code: chassisCode,
    model,
    body_type: bodyType,
    engine_family: engineFamily,
    year,
    confidence,
    is_placeholder: isPlaceholder,
    summary,
  };
}

/** Prefers server-decoded ISO 3779 metadata when aligned with unit.vin, falling back to local decode. */
export function resolveUnitVinMetadata(unit: {
  vin: string;
  vin_decoded?: VinDecodedMetadata | null | undefined;
}): VinDecodedMetadata | null {
  const normalized = unit.vin.trim().toUpperCase();
  if (!isValidVin(normalized)) return null;
  if (unit.vin_decoded && unit.vin_decoded.vin.trim().toUpperCase() === normalized) {
    return unit.vin_decoded;
  }
  return decodeVinClient(normalized);
}
