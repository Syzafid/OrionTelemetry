/**
 * ============================================================================
 * ORION - Onboard Reporting for Inventory & Operational Notifications
 * Firmware Version : v1.6.4 (Auto-Protocol ISO 15765-4 + Mirage 3A92 Speed-Density + ECU 0x7E8 Lock + Anti-ETACS Bus Silence + RTC CRC-32)
 * Target Hardware  : ESP32 DevKit V1 + Expansion Base (PCB v1.0 / v3.3 & v2.0)
 * ============================================================================
 * Pinout Summary (PCB v1.0/v3.3 -> PCB v2.0 Step 2.1 Header H kolom c23):
 *   - GPIO 21 (SDA), GPIO 22 (SCL) : DS3231SN RTC I2C 0x68 (H: c23r15 / c23r16)
 *   - GPIO 32                      : DS3231 SQW/INT Wakeup Active-LOW (H: c23r17)
 *   - GPIO 26 (X7)                 : Q1 AO3401A CAN Power Switch Active-LOW (H: c23r8)
 *   - GPIO 27 (X5)                 : Q3 2N3904 + Q2 AO3401A ADC Switch Active-HIGH (H: c23r12)
 *   - GPIO 34 (X6 / ADC1_CH6)      : Battery Voltage Sense Node M (H: c23r11)
 *   - GPIO 5 (CTX), GPIO 4 (CRX)   : SN65HVD230 WCMCU-230 TWAI CAN (H: c23r5 / c23r4)
 * ============================================================================
 */

#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <Wire.h>
#include <Preferences.h>
#include <LittleFS.h>
#include <stdarg.h>
#include "driver/twai.h"
#include "esp_sleep.h"
#include "esp_wifi.h"
#include <lwip/dns.h>

// Forward Declaration untuk Arduino IDE Preprocessor (C++ prototype resolver)
struct TelemetryItem;
void consolePrintf(const char* fmt, ...);
void consolePrintln(const String &msg);
void processConsoleCommand(char c);

// ======================== PILIH VERSI HARDWARE PCB ===========================
// Pilih 1 untuk PCB v1.0 (R1=300k, R2=68k) atau 2 untuk PCB v2.0 (R1=100k, R2=27k)
#define ORION_PCB_VERSION 2
#define ORION_FW_VERSION  "1.6.4"
// 0 = Produksi / Mobil Nyata (jangan buat data RPM/Coolant/BBM palsu saat ECU mati)
// 1 = Bench-Test Simulator Fallback saat sensor/ECU belum terpasang
#define ORION_BENCH_SIM_FALLBACK 0

// =================== WIRELESS SERIAL CONSOLE (BENCH AUDIT) ===================
// Wajib 0 untuk produksi DIPO (tidak ada port TCP 2323 / UDP 4210 terbuka).
// Ubah sementara ke 1 hanya saat audit meja lokal.
#define ORION_WIFI_DEBUG_CONSOLE 0
#define WIFI_CONSOLE_PORT        2323
#define WIFI_BEACON_PORT         4210

#if ORION_WIFI_DEBUG_CONSOLE
  #include <WiFiUdp.h>
  WiFiServer wifiConsoleServer(WIFI_CONSOLE_PORT);
  WiFiClient wifiConsoleClient;
  WiFiUDP    wifiBeaconUdp;
  bool       wifiConsoleServerStarted = false;
  uint32_t   lastWifiBeaconMs         = 0;
#endif

// ===================== OTA AMAN (COMPILE-TIME GUARDED) =======================
// Default 0 untuk produksi (nol overhead RAM/Flash, tidak ada port OTA terbuka).
// Jika diubah ke 1, password OTA wajib diisi lewat Serial USB (`SET_OTA_PASS:<min8>`).
// Tidak ada password atau token hardcoded di dalam source code.
#define ORION_OTA_ENABLED 0
#if ORION_OTA_ENABLED
  #include <ArduinoOTA.h>
  String cfgOtaPassword = "";
  bool   otaStarted     = false;
#endif

// ==============================================================================
// ORION DUAL-SSID WI-FI PROFILES (KONFIGURASI UTAMA LAPANGAN)
// Cukup ganti nilai di dalam tanda kutip di bawah ini saat beralih dari pengujian
// ke jaringan riil bengkel/gudang & HP teknisi.
// Perangkat otomatis mengikat Profil #1 sebagai Yard Gateway (Prioritas Tertinggi)
// dan Profil #2 sebagai Hotspot Teknisi (Fallback Saat di Luar Yard).
// ==============================================================================

// PROFIL 1: WI-FI UTAMA GUDANG / WORKSHOP (YARD GATEWAY - PRIORITAS #1 MUTLAK)
// Status Zona: NET_ZONE_YARD. Begitu sinyal ini terdeteksi (>= -75 dBm), perangkat
// WAJIB langsung terhubung ke sini (memutus hotspot teknisi jika masih aktif).
const char* DEFAULT_YARD_SSID = "POCOF6";             // <-- Ganti dengan SSID Wi-Fi Gudang riil (misal: "DIPO-WORKSHOP")
const char* DEFAULT_YARD_PASS = "88888888";           // <-- Ganti dengan Password Wi-Fi Gudang riil

// PROFIL 2: WI-FI HOTSPOT TEKNISI LAPANGAN (SECONDARY / ROAD-TEST FALLBACK)
// Status Zona: NET_ZONE_TECH. Digunakan saat unit dibawa keluar gudang & sinyal gudang hilang.
// Catatan: Pastikan tethering HP disetel ke pita frekuensi 2.4 GHz (bukan 5 GHz).
const char* DEFAULT_TECH_SSID = "POCOF5";             // <-- Ganti dengan SSID Hotspot Teknisi riil (misal: "HOTSPOT-TEKNISI")
const char* DEFAULT_TECH_PASS = "88888888";           // <-- Ganti dengan Password Hotspot Teknisi riil
// ==============================================================================

String wifiYardSsid = DEFAULT_YARD_SSID;
String wifiYardPass = DEFAULT_YARD_PASS;
String wifiTechSsid = DEFAULT_TECH_SSID;
String wifiTechPass = DEFAULT_TECH_PASS;
String lastSeenYardSsid = "";
String lastSeenTechSsid = "";

const char* API_ENDPOINT  = "https://www.oriontelemetry.tech/dipo_api/simpan_data.php";
// Fallback Heroku URL    : "https://<nama-app-heroku>.herokuapp.com/dipo_api/simpan_data.php"
// Fallback LAN Lokal     : "http://10.73.83.110/dipo_api/simpan_data.php"
const char* UNIT_ID       = "MITSUBISHI-STOCK-01";
// Token unik perangkat wajib diisi lewat USB Serial (`SET_TOKEN:<token>`) ke NVS, bukan hardcoded di repo.
const char* DEFAULT_DEVICE_TOKEN = "";

// ======================== ENUM ZONA JARINGAN =================================
enum OrionNetZone : uint8_t {
  NET_ZONE_UNKNOWN = 0, // "UNKNOWN" - Default untuk rekaman lama di flash / sebelum evaluasi pertama
  NET_ZONE_YARD    = 1, // "YARD" - SSID Gudang terlihat dengan RSSI >= -85 dBm, baik asosiasi/internet berhasil maupun gagal
  NET_ZONE_TECH    = 2, // "TECH_HOTSPOT" - SSID Gudang absen melewati batas debounce keluar + ESP32 terhubung ke Hotspot Teknisi
  NET_ZONE_OFFLINE = 3  // "OFFLINE" - SSID Gudang absen melewati batas debounce keluar + Hotspot Teknisi tidak tersedia; unit di luar gudang dan merekam ke buffer
};

// ======================== DEFINISI PIN HARDWARE ==============================
#define PIN_I2C_SDA       21
#define PIN_I2C_SCL       22
#define PIN_RTC_IRQ       32
#define PIN_GATE_CAN      26   // Active-LOW  (LOW = 3V3_CAN ON, HIGH = OFF)
#define PIN_GATE_ADC      27   // Active-HIGH (HIGH = Q3/Q2 ON, LOW = OFF 0uA)
#define PIN_ADC_BAT       34   // Node M (X6)
#define PIN_CAN_TX        5    // D5 -> CTX WCMCU-230
#define PIN_CAN_RX        4    // D4 -> CRX WCMCU-230

// Konstanta Sampling ADC Pembagi Tegangan (W-04: PULSED 40ms)
// PCB v2.0 memakai modul MP1584 disetel 3.3V fix langsung ke pin 3V3 ESP32.
// Peringatan keselamatan H8: JANGAN sambungkan kabel USB laptop bersamaan dengan suplai 12V.
#define ADC_GATE_PULSE_MS      40
#define ADC_RAW_MIN_VEHICLE_MV 400
// Batas linearitas ESP32 ADC_11db ~2500-3100 mV (PCB v2.0 divider 100k/27k: 14.4V -> ~3027 mV < 3100 mV).
#define ADC_RAW_MAX_VALID_MV   3100

#define DS3231_I2C_ADDR   0x68

// ======================== KONFIGURASI TWO-TIER BUFFER ========================
#define TIER1_RTC_CAP     20                     // 20 Slot di RTC Slow SRAM
#define TIER2_FILE_PATH   "/tier2_queue.bin"     // File biner permanen di LittleFS Flash
#define TIER2_MAX_RECORDS 2000                   // 2.000 Slot x 88 Byte = 176 KB
#define FLUSH_BATCH_SIZE  5                      // Maksimum 5 rekaman (~3.1 KB) per HTTP Batch POST agar aman dari batas TCP/TLS ESP32

// Struktur Rekaman Telemetri Padat 88-Byte (Kelompok 32-bit -> 16-bit -> 8-bit)
struct __attribute__((packed)) TelemetryItem {
  // 1. Kelompok 32-bit (15 field x 4B = 60B | Offset 0..59)
  uint32_t seq;
  uint32_t boot;
  uint32_t ts_epoch;
  float    v_bat;
  float    rtc_temp_c;
  float    load_pct;       // PID 0x04 Engine Load (%)
  float    tps_pct;        // PID 0x11 Throttle Position (%)
  float    ign_deg;        // PID 0x0E Ignition Timing Advance (deg)
  float    maf_gs;         // PID 0x10 Mass Air Flow (g/s)
  uint32_t run_time_s;     // PID 0x1F Engine Run Time (s)
  float    fuel_pct;       // PID 0x2F Fuel Tank Level (%)
  float    fuel_rate_lh;   // PID 0x5E / MAF Fuel Rate (L/h)
  float    o2_v;           // PID 0x14 O2 Sensor Voltage (V)
  float    stft_pct;       // PID 0x06 Short Term Fuel Trim (%)
  float    ecu_v;          // PID 0x42 Control Module Voltage (V)

  // 2. Kelompok 16-bit (6 field x 2B = 12B | Offset 60..71)
  uint16_t adc_raw_mv;
  uint16_t shunt_sleep_ua;
  uint16_t rpm;            // PID 0x0C Engine RPM
  uint16_t dist_clr_km;    // PID 0x31 Distance Since Codes Cleared (km)
  int16_t  iat_c;          // PID 0x0F Intake Air Temp (C)
  uint16_t map_kpa;        // PID 0x0B Manifold Absolute Pressure (kPa)

  // 3. Kelompok 8-bit & char[8] (8B + 8 x 1B = 16B | Offset 72..87)
  char     dtc[8];
  uint8_t  engine_on;
  uint8_t  crit_alert;
  uint8_t  temp_c;         // PID 0x05 Coolant Temp (C)
  uint8_t  dtc_cnt;
  int8_t   rssi;
  uint8_t  can_ok;         // Bit 0: CAN OK, Bits 1..2: OrionNetZone, Bits 3..7: exit_lag_steps (20s/step)
  uint8_t  speed_kmh;      // PID 0x0D Vehicle Speed (km/h)
  uint8_t  mil_on;         // PID 0x01 Bit A7 Check Engine MIL (Read-Only)
};

static_assert(sizeof(TelemetryItem) == 88, "TelemetryItem size must be 88 bytes");

// 4 Fungsi Helper Wajib Bit-Packing pada Byte can_ok (Ukuran Struct Tetap 88-Byte)
// Bit 0    (0x01): can_ok (0 = ERR, 1 = OK)
// Bit 1..2 (0x06): OrionNetZone (0..3)
// Bit 3..7 (0xF8): exit_lag_steps (0..31, resolusi 20 detik per step, jangkauan 0..620 detik)
static inline uint8_t packCanZoneAndLag(bool canOk, uint8_t zone, uint8_t lagSteps20s) {
  return (canOk ? 0x01 : 0x00) | ((zone & 0x03) << 1) | ((lagSteps20s & 0x1F) << 3);
}

static inline bool getRecordCanOk(const TelemetryItem &p) {
  return (p.can_ok & 0x01) != 0;
}

static inline uint8_t getRecordNetZone(const TelemetryItem &p) {
  return (p.can_ok >> 1) & 0x03;
}

static inline uint16_t getRecordExitLagSec(const TelemetryItem &p) {
  return (uint16_t)((p.can_ok >> 3) & 0x1F) * 20U;
}

static inline const char* netZoneToString(uint8_t z) {
  switch (z) {
    case NET_ZONE_YARD:    return "YARD";
    case NET_ZONE_TECH:    return "TECH_HOTSPOT";
    case NET_ZONE_OFFLINE: return "OFFLINE";
    case NET_ZONE_UNKNOWN:
    default:               return "UNKNOWN";
  }
}

// Normalisasi pencocokan SSID (tahan spasi, huruf besar/kecil, dash, dll)
static bool isSsidMatch(const String &scanned, const String &target) {
  if (scanned.length() == 0 || target.length() == 0) return false;
  if (scanned.equalsIgnoreCase(target)) return true;

  String s1 = "";
  s1.reserve(scanned.length());
  for (unsigned int i = 0; i < scanned.length(); i++) {
    char c = scanned[i];
    if (c != ' ' && c != '-' && c != '_' && c != '\t' && c != '\r' && c != '\n') {
      s1 += (char)tolower(c);
    }
  }

  String s2 = "";
  s2.reserve(target.length());
  for (unsigned int i = 0; i < target.length(); i++) {
    char c = target[i];
    if (c != ' ' && c != '-' && c != '_' && c != '\t' && c != '\r' && c != '\n') {
      s2 += (char)tolower(c);
    }
  }

  return (s1.length() > 0 && s1 == s2);
}

// Tier 1: Bertahan melewati Deep Sleep di RTC Slow Memory (CRC-32 terpisah agar struct tetap 88 byte)
#define RTC_TIER1_MAGIC 0x4F52494EUL
RTC_DATA_ATTR TelemetryItem tier1RtcBuf[TIER1_RTC_CAP];
RTC_DATA_ATTR uint8_t       tier1Count     = 0;
RTC_DATA_ATTR uint32_t      rtcTier1Magic  = 0;
RTC_DATA_ATTR uint32_t      rtcTier1Crc    = 0;
RTC_DATA_ATTR uint32_t      rtcBootCount   = 0;
RTC_DATA_ATTR uint32_t      rtcSeqCounter  = 0;
RTC_DATA_ATTR bool          rtcInitialized = false;
RTC_DATA_ATTR uint16_t      rtcStructSize  = 0;

static uint32_t computeBufferCrc32(const uint8_t *data, size_t len) {
  uint32_t crc = 0xFFFFFFFFUL;
  for (size_t i = 0; i < len; i++) {
    crc ^= data[i];
    for (uint8_t b = 0; b < 8; b++) {
      uint32_t mask = -(crc & 1UL);
      crc = (crc >> 1) ^ (0xEDB88320UL & mask);
    }
  }
  return ~crc;
}

static void updateTier1Crc() {
  rtcTier1Magic = RTC_TIER1_MAGIC;
  if (tier1Count == 0 || tier1Count > TIER1_RTC_CAP) {
    rtcTier1Crc = 0;
    return;
  }
  rtcTier1Crc = computeBufferCrc32(
    reinterpret_cast<const uint8_t*>(tier1RtcBuf),
    (size_t)tier1Count * sizeof(TelemetryItem)
  );
}

static bool verifyTier1Crc() {
  if (tier1Count == 0) {
    return (rtcTier1Magic == RTC_TIER1_MAGIC && rtcTier1Crc == 0);
  }
  if (tier1Count > TIER1_RTC_CAP || rtcTier1Magic != RTC_TIER1_MAGIC) {
    return false;
  }
  uint32_t calc = computeBufferCrc32(
    reinterpret_cast<const uint8_t*>(tier1RtcBuf),
    (size_t)tier1Count * sizeof(TelemetryItem)
  );
  return (calc == rtcTier1Crc);
}

// State Persistence Zona Jaringan di RTC Memory (Tahan Deep Sleep)
RTC_DATA_ATTR uint8_t       rtcCurrentZone    = NET_ZONE_UNKNOWN;
RTC_DATA_ATTR uint8_t       rtcYardMissCount  = 0;
RTC_DATA_ATTR uint8_t       rtcYardHitCount   = 0;
RTC_DATA_ATTR uint32_t      rtcFirstMissEpoch = 0;

// Protokol Diagnostik ISO 15765-4 CAN (11-bit / 29-bit x 500 kbps / 250 kbps)
enum OrionObdProto : uint8_t {
  OBD_PROTO_NONE     = 0,
  OBD_PROTO_11B_500K = 1,
  OBD_PROTO_29B_500K = 2,
  OBD_PROTO_11B_250K = 3,
  OBD_PROTO_29B_250K = 4
};

RTC_DATA_ATTR uint8_t rtcLockedObdProto = OBD_PROTO_NONE;

static inline bool isObdProtoValid(uint8_t proto) {
  return (proto >= OBD_PROTO_11B_500K && proto <= OBD_PROTO_29B_250K);
}

static inline bool isObdProto29Bit(uint8_t proto) {
  return (proto == OBD_PROTO_29B_500K || proto == OBD_PROTO_29B_250K);
}

static inline bool isObdProto250k(uint8_t proto) {
  return (proto == OBD_PROTO_11B_250K || proto == OBD_PROTO_29B_250K);
}

static inline const char* obdProtoToString(uint8_t proto) {
  switch (proto) {
    case OBD_PROTO_11B_500K: return "ISO15765-4_11B_500K";
    case OBD_PROTO_29B_500K: return "ISO15765-4_29B_500K";
    case OBD_PROTO_11B_250K: return "ISO15765-4_11B_250K";
    case OBD_PROTO_29B_250K: return "ISO15765-4_29B_250K";
    case OBD_PROTO_NONE:
    default:                 return "NONE";
  }
}

// Konfigurasi & Variabel Pengujian Serial Interaktif
#define ORION_DEBUG_SERIAL 1

#if ORION_DEBUG_SERIAL
int8_t  simZoneOverride         = -1;
uint8_t simTransitionLagPending = 0;
#endif

uint32_t lastZoneEvalMs    = 0;
uint8_t  prevEngineOnState = 0;
uint32_t engineStartTimeMs = 0;

// Tier 2: Pointer Ring Buffer di NVS + Data di LittleFS Flash
Preferences nvsStore;
uint16_t tier2Head  = 0;
uint16_t tier2Tail  = 0;
uint16_t tier2Count = 0;
bool     littleFsReady = false;

// Konfigurasi Default Berdasarkan Versi PCB (Hasil Bench-Test Multimeter)
#if ORION_PCB_VERSION == 1
  // PCB v1.0: R1 = 300k, R2 = 68k (Rasio 5.4118 -> 2188 mV = 11.91 V)
  const float DEFAULT_SLOPE_M  = 0.0054118f;
  const float DEFAULT_OFFSET_C = 0.0690f;
#else
  // PCB v2.0: R1 = 100k, R2 = 27k (Rasio 4.7037)
  const float DEFAULT_SLOPE_M  = 0.0047037f;
  const float DEFAULT_OFFSET_C = 0.1600f;
#endif

float    cfgAdcSlopeM   = DEFAULT_SLOPE_M;
float    cfgAdcOffsetC  = DEFAULT_OFFSET_C;
float    cfgCritVoltage = 11.80f;
String   cfgSleepMode        = "6 Hours";
bool     cfgDeepSleepEnabled = false;
String   cfgDeviceToken      = "";
String   cfgApiEndpoint = "";

// Variabel Simulasi Gelombang & Pengujian Interaktif
enum WaveMode { WAVE_IDLE_STANDBY = 0, WAVE_ALTERNATOR_CHARGE = 1, WAVE_PARASITIC_DRAIN = 2 };
WaveMode currentWaveMode     = WAVE_IDLE_STANDBY;
bool     simOfflineMode      = false;
bool     simDtcActive        = false;
bool     rtcHardwareOk       = false;
bool     canLoopbackOk       = false;
bool     benchWaveRequested  = false;
uint32_t lastCycleActiveMs   = 1840;
uint32_t lastPollMs          = 0;
uint32_t pollIntervalMs      = 5000;  // Default 5 detik sesuai ORION Hardware Blueprint (hemat kuota & stabil)
uint32_t lastWifiRetryMs     = 0;
const uint32_t WIFI_RETRY_MS = 15000; // Auto-reconnect tiap 15 detik

// Fallback kapasitas silinder untuk kalkulasi Speed-Density saat ECU (seperti Mirage 3A92) tanpa sensor MAF
#define ORION_FALLBACK_DISP_L 1.193f
#define ORION_FALLBACK_VE     0.80f

// Cache Bitmask PID, Alamat Fisik ECU Engine & VIN Otomatis (Mode 0x09 PID 0x02) Per Sesi ECU Menyala
static bool     obdPidMaskCached    = false;
static uint32_t obdSupported01_20   = 0;
static uint32_t obdSupported21_40   = 0;
static uint32_t obdSupported41_60   = 0;
static uint32_t obdEngineTxId       = 0;
static bool     obdVinQueried       = false;
static char     detectedEcuVin[20]  = "";

uint32_t parseSleepModeSeconds(const String &mode) {
  if (mode.equalsIgnoreCase("6 Hours")) return 21600UL;
  if (mode.equalsIgnoreCase("1 Hour")) return 3600UL;
  if (mode.equalsIgnoreCase("30 Minutes")) return 1800UL;
  if (mode.equalsIgnoreCase("5 Minutes")) return 300UL;
  long parsed = mode.toInt();
  return (parsed > 0) ? (uint32_t)parsed : 300UL;
}

uint32_t getZoneMissStaleWindowSec() {
  uint32_t sleepSec = parseSleepModeSeconds(cfgSleepMode);
  uint32_t dyn = (sleepSec * 7UL) / 2UL;
  return (dyn > 620UL) ? dyn : 620UL;
}

// =================== NVS PERSISTENCE (CONFIG, BOOT & SEQ) ====================
void initAndLoadNvsState() {
  // 1. Pulihkan konfigurasi kalibrasi & operasional dari NVS
  cfgAdcSlopeM   = nvsStore.getFloat("cfg_slope",  DEFAULT_SLOPE_M);
  cfgAdcOffsetC  = nvsStore.getFloat("cfg_offset", DEFAULT_OFFSET_C);
  cfgCritVoltage = nvsStore.getFloat("cfg_critv",  11.80f);
  cfgSleepMode        = nvsStore.getString("cfg_sleep", "6 Hours");
  cfgDeepSleepEnabled = nvsStore.getBool("cfg_dsleep", false);
  cfgDeviceToken      = nvsStore.getString("dev_token", DEFAULT_DEVICE_TOKEN);
  cfgApiEndpoint = nvsStore.getString("api_url", API_ENDPOINT);
  if (cfgApiEndpoint.length() == 0) cfgApiEndpoint = API_ENDPOINT;
#if ORION_OTA_ENABLED
  cfgOtaPassword = nvsStore.getString("ota_pass", "");
#endif

  // Pulihkan override kredensial Dual-SSID dari NVS jika ada
  wifiYardSsid = nvsStore.getString("yard_ssid", DEFAULT_YARD_SSID);
  wifiYardPass = nvsStore.getString("yard_pass", DEFAULT_YARD_PASS);
  wifiTechSsid = nvsStore.getString("tech_ssid", DEFAULT_TECH_SSID);
  wifiTechPass = nvsStore.getString("tech_pass", DEFAULT_TECH_PASS);
  if (wifiYardSsid.length() == 0) wifiYardSsid = DEFAULT_YARD_SSID;
  if (wifiYardPass.length() == 0) wifiYardPass = DEFAULT_YARD_PASS;
  if (wifiTechSsid.length() == 0) wifiTechSsid = DEFAULT_TECH_SSID;
  if (wifiTechPass.length() == 0) wifiTechPass = DEFAULT_TECH_PASS;

  // 2. Pulihkan boot & seq secara monotonik (tahan cabut baterai / cold boot)
  uint32_t nvsBoot = nvsStore.getULong("boot_cnt", 0);
  uint32_t nvsSeq  = nvsStore.getULong("seq_cnt",  1000);
  if (nvsSeq < 1000) {
    nvsSeq = 1000;
    nvsStore.putULong("seq_cnt", nvsSeq);
  }

  if (!rtcInitialized || esp_sleep_get_wakeup_cause() == ESP_SLEEP_WAKEUP_UNDEFINED) {
    // Cold Boot / Hard Reset: naikkan nomor boot & ambil seq terakhir dari NVS
    if (!rtcInitialized) {
      tier1Count    = 0;
      rtcStructSize = sizeof(TelemetryItem);
      updateTier1Crc();
    }
    rtcBootCount      = nvsBoot + 1;
    rtcSeqCounter     = (rtcSeqCounter > nvsSeq) ? rtcSeqCounter : nvsSeq;
    rtcInitialized    = true;
    nvsStore.putULong("boot_cnt", rtcBootCount);
    // Reset status zona, debounce & cache protokol CAN pada cold boot agar pindah mobil selalu bersih
    rtcCurrentZone    = NET_ZONE_UNKNOWN;
    rtcYardMissCount  = 0;
    rtcYardHitCount   = 0;
    rtcFirstMissEpoch = 0;
    rtcLockedObdProto = OBD_PROTO_NONE;
  } else {
    // Bangun dari Deep Sleep: pastikan tetap sinkron dengan NVS
    if (rtcBootCount < nvsBoot) rtcBootCount = nvsBoot;
    if (rtcSeqCounter < nvsSeq) rtcSeqCounter = nvsSeq;
    if (!isObdProtoValid(rtcLockedObdProto)) rtcLockedObdProto = OBD_PROTO_NONE;
  }

  if (rtcStructSize != sizeof(TelemetryItem)) {
    tier1Count    = 0;
    rtcStructSize = sizeof(TelemetryItem);
    updateTier1Crc();
  } else if (!verifyTier1Crc()) {
    Serial.printf("[RTC WARN] Integritas Tier-1 RTC tidak valid (count=%u). Mereset antrean RTC demi keamanan.\n",
                  (unsigned)tier1Count);
    tier1Count = 0;
    updateTier1Crc();
  }

  Serial.printf("[NVS OK] Boot #%lu | Seq Awal: %lu | Slope: %.6f | Offset: %.4f | CritV: %.2fV | Sleep: %s\n",
                (unsigned long)rtcBootCount, (unsigned long)rtcSeqCounter,
                cfgAdcSlopeM, cfgAdcOffsetC, cfgCritVoltage, cfgSleepMode.c_str());
  Serial.printf("[NVS WIFI] Yard SSID: %s | Tech SSID: %s\n", wifiYardSsid.c_str(), wifiTechSsid.c_str());
}

uint32_t nextMonotonicSeq() {
  rtcSeqCounter++;
  // Kurangi keausan Flash NVS: simpan pointer tiap 10 siklus (atau saat spillover ke LittleFS)
  if ((rtcSeqCounter % 10UL) == 0UL) {
    nvsStore.putULong("seq_cnt", rtcSeqCounter);
  }
  return rtcSeqCounter;
}

// Helper ekstraksi nilai dari JSON string sederhana tanpa library eksternal
bool extractJsonFloat(const String &json, const char *key, float &outVal) {
  String pattern = String("\"") + key + "\":";
  int idx = json.indexOf(pattern);
  if (idx == -1) return false;
  idx += pattern.length();
  while (idx < (int)json.length() && (json[idx] == ' ' || json[idx] == '\"')) idx++;
  int endIdx = idx;
  while (endIdx < (int)json.length() &&
         (isDigit(json[endIdx]) || json[endIdx] == '.' || json[endIdx] == '-')) {
    endIdx++;
  }
  if (endIdx > idx) {
    outVal = json.substring(idx, endIdx).toFloat();
    return true;
  }
  return false;
}

bool extractJsonString(const String &json, const char *key, String &outStr) {
  String pattern = String("\"") + key + "\":\"";
  int idx = json.indexOf(pattern);
  if (idx == -1) return false;
  idx += pattern.length();
  int endIdx = json.indexOf('\"', idx);
  if (endIdx > idx) {
    outStr = json.substring(idx, endIdx);
    return true;
  }
  return false;
}

bool extractJsonBool(const String &json, const char *key, bool &outVal) {
  String pattern = String("\"") + key + "\":";
  int idx = json.indexOf(pattern);
  if (idx == -1) return false;
  idx += pattern.length();
  while (idx < (int)json.length() && (json[idx] == ' ' || json[idx] == '\"')) idx++;
  if (json.startsWith("true", idx) || json.startsWith("TRUE", idx) || json.startsWith("1", idx)) {
    outVal = true;
    return true;
  }
  if (json.startsWith("false", idx) || json.startsWith("FALSE", idx) || json.startsWith("0", idx)) {
    outVal = false;
    return true;
  }
  return false;
}

void applyPiggybackAck(const String &resp) {
  bool updated = false;
  float fVal = 0.0f;
  bool bVal = false;
  String sVal;

  if (extractJsonFloat(resp, "crit_v", fVal) && fVal > 5.0f && fVal < 16.0f) {
    cfgCritVoltage = fVal;
    nvsStore.putFloat("cfg_critv", cfgCritVoltage);
    updated = true;
  }
  if (extractJsonFloat(resp, "slope_m", fVal) && fVal > 0.001f && fVal < 0.02f) {
    cfgAdcSlopeM = fVal;
    nvsStore.putFloat("cfg_slope", cfgAdcSlopeM);
    updated = true;
  }
  if (extractJsonFloat(resp, "offset_c", fVal) && fVal > -2.0f && fVal < 2.0f) {
    cfgAdcOffsetC = fVal;
    nvsStore.putFloat("cfg_offset", cfgAdcOffsetC);
    updated = true;
  }
  if (extractJsonString(resp, "sleep_cfg", sVal) && sVal.length() > 0) {
    cfgSleepMode = sVal;
    nvsStore.putString("cfg_sleep", cfgSleepMode);
    updated = true;
  } else if (extractJsonFloat(resp, "sleep_cfg", fVal) && fVal > 0.0f) {
    uint32_t sec = (uint32_t)(fVal + 0.5f);
    if (sec == 21600UL)      cfgSleepMode = "6 Hours";
    else if (sec == 3600UL)  cfgSleepMode = "1 Hour";
    else if (sec == 1800UL)  cfgSleepMode = "30 Minutes";
    else if (sec == 300UL)   cfgSleepMode = "5 Minutes";
    else                     cfgSleepMode = String(sec) + " Seconds";
    nvsStore.putString("cfg_sleep", cfgSleepMode);
    updated = true;
  }
  if (extractJsonBool(resp, "deep_sleep", bVal)) {
    cfgDeepSleepEnabled = bVal;
    nvsStore.putBool("cfg_dsleep", cfgDeepSleepEnabled);
    updated = true;
  }

  if (updated) {
    consolePrintf("[PIGGYBACK APPLIED] tersimpan ke NVS -> CritV=%.2fV | Slope=%.6f | Offset=%.4f | Sleep=%s | DeepSleep=%s\n",
                  cfgCritVoltage, cfgAdcSlopeM, cfgAdcOffsetC, cfgSleepMode.c_str(),
                  cfgDeepSleepEnabled ? "ON" : "OFF");
  }
}

void consolePrintf(const char* fmt, ...) {
  char buf[768];
  va_list args;
  va_start(args, fmt);
  vsnprintf(buf, sizeof(buf), fmt, args);
  va_end(args);
  Serial.print(buf);
#if ORION_WIFI_DEBUG_CONSOLE
  if (wifiConsoleClient && wifiConsoleClient.connected()) {
    wifiConsoleClient.print(buf);
  }
#endif
}

void consolePrintln(const String &msg) {
  Serial.println(msg);
#if ORION_WIFI_DEBUG_CONSOLE
  if (wifiConsoleClient && wifiConsoleClient.connected()) {
    wifiConsoleClient.println(msg);
  }
#endif
}

// ========================== UTILITAS I2C DS3231SN ============================
static uint8_t bcd2dec(uint8_t val) { return ((val / 16 * 10) + (val % 16)); }
static uint8_t dec2bcd(uint8_t val) { return ((val / 10 * 16) + (val % 10)); }

bool setDS3231Time(uint32_t epoch) {
  time_t rawtime = (time_t)epoch;
  struct tm t;
  gmtime_r(&rawtime, &t);

  Wire.beginTransmission(DS3231_I2C_ADDR);
  Wire.write(0x00);
  Wire.write(dec2bcd(t.tm_sec));
  Wire.write(dec2bcd(t.tm_min));
  Wire.write(dec2bcd(t.tm_hour));
  Wire.write(dec2bcd((uint8_t)(t.tm_wday == 0 ? 7 : t.tm_wday)));
  Wire.write(dec2bcd(t.tm_mday));
  Wire.write(dec2bcd(t.tm_mon + 1));
  uint8_t yearOffset = (t.tm_year >= 100) ? (uint8_t)(t.tm_year - 100) : (uint8_t)t.tm_year;
  Wire.write(dec2bcd(yearOffset));
  return (Wire.endTransmission() == 0);
}

bool probeAndReadDS3231(uint32_t &outEpoch, float &outTempC);

static uint32_t lastNtpCheckMs = 0;
void checkNtpRtcSync() {
  if (WiFi.status() != WL_CONNECTED) return;
  if (lastNtpCheckMs > 0 && (millis() - lastNtpCheckMs < 30000UL)) return;
  lastNtpCheckMs = millis();

  time_t nowNtp = 0;
  time(&nowNtp);
  if (nowNtp < 1700000000L) {
    return; // NTP belum tersinkron atau belum valid
  }

  uint32_t rtcEpoch = 0;
  float rtcTemp = 0.0f;
  if (!probeAndReadDS3231(rtcEpoch, rtcTemp)) {
    return;
  }

  int32_t diff = (int32_t)nowNtp - (int32_t)rtcEpoch;
  if (diff > 5 || diff < -5) {
    uint32_t oldEpoch = rtcEpoch;
    if (setDS3231Time((uint32_t)nowNtp)) {
      Serial.printf("[RTC] sync dari NTP: sebelum=%lu sesudah=%lu\n",
                    (unsigned long)oldEpoch, (unsigned long)nowNtp);
    }
  }
}

bool probeAndReadDS3231(uint32_t &outEpoch, float &outTempC) {
  uint32_t fallbackEpoch = 1778000000UL + (rtcSeqCounter * 5UL);
  Wire.beginTransmission(DS3231_I2C_ADDR);
  Wire.write(0x00);
  if (Wire.endTransmission(false) != 0) {
    outEpoch = fallbackEpoch;
    outTempC = 33.5f;
    return false;
  }

  if (Wire.requestFrom(DS3231_I2C_ADDR, 19) < 19) {
    outEpoch = fallbackEpoch;
    outTempC = 33.5f;
    return false;
  }

  uint8_t sec   = bcd2dec(Wire.read() & 0x7F);
  uint8_t min   = bcd2dec(Wire.read() & 0x7F);
  uint8_t hour  = bcd2dec(Wire.read() & 0x3F);
  Wire.read(); // Day of week
  uint8_t day   = bcd2dec(Wire.read() & 0x3F);
  uint8_t month = bcd2dec(Wire.read() & 0x1F);
  uint16_t year = 2000 + bcd2dec(Wire.read());

  for (int i = 0; i < 10; i++) Wire.read();
  int8_t  tempMsb = (int8_t)Wire.read();
  uint8_t tempLsb = Wire.read() >> 6;
  outTempC = (float)tempMsb + (tempLsb * 0.25f);

  struct tm t = {0};
  t.tm_year = (year >= 2025) ? (year - 1900) : (2026 - 1900);
  t.tm_mon  = (month >= 1 && month <= 12) ? (month - 1) : 4;
  t.tm_mday = (day >= 1 && day <= 31) ? day : 1;
  t.tm_hour = hour;
  t.tm_min  = min;
  t.tm_sec  = sec;
  time_t ep = mktime(&t);
  outEpoch  = (ep > 1700000000L) ? (uint32_t)ep : fallbackEpoch;
  return true;
}

// ==================== TIER 2: LITTLEFS NON-VOLATILE FLASH ====================
void initTier2LittleFS() {
  if (!LittleFS.begin(true)) {
    Serial.println("[FLASH ERR] Gagal melakukan mount partisi LittleFS!");
    littleFsReady = false;
    return;
  }
  littleFsReady = true;
  tier2Head  = nvsStore.getUShort("t2_head", 0);
  tier2Tail  = nvsStore.getUShort("t2_tail", 0);
  tier2Count = nvsStore.getUShort("t2_cnt",  0);

  // Periksa versi skema NVS: jika belum versi 2, naikkan ke v2 tanpa hapus file selama ukuran struct 88B
  uint8_t schemaVer = nvsStore.getUChar("schema_ver", 1);
  if (schemaVer != 2) {
    nvsStore.putUChar("schema_ver", 2);
    Serial.println("[NVS] Schema upgraded to v2 (bit-packed can_ok + net_zone + exit_lag)");
  }

  uint16_t savedStructSize = nvsStore.getUShort("t2_ssz", 0);
  bool exists = LittleFS.exists(TIER2_FILE_PATH);
  size_t fileSize = 0;
  if (exists) {
    File chk = LittleFS.open(TIER2_FILE_PATH, "r");
    if (chk) {
      fileSize = chk.size();
      chk.close();
    }
  }

  bool sizeMismatch = (savedStructSize != sizeof(TelemetryItem)) ||
                      (fileSize % sizeof(TelemetryItem) != 0) ||
                      (tier2Count > TIER2_MAX_RECORDS);

  if (!exists || sizeMismatch) {
    if (exists && sizeMismatch) {
      LittleFS.remove(TIER2_FILE_PATH);
      Serial.printf("[FLASH MIGRATE] Struct antrean berubah (%uB -> %uB / file=%uB). Mereset /tier2_queue.bin...\n",
                    savedStructSize, (unsigned)sizeof(TelemetryItem), (unsigned)fileSize);
    }
    File f = LittleFS.open(TIER2_FILE_PATH, "w");
    if (f) f.close();
    tier1Count = 0;
    updateTier1Crc();
    tier2Head = tier2Tail = tier2Count = 0;
    nvsStore.putUShort("t2_head", 0);
    nvsStore.putUShort("t2_tail", 0);
    nvsStore.putUShort("t2_cnt",  0);
    nvsStore.putUShort("t2_ssz",  (uint16_t)sizeof(TelemetryItem));
  }
  Serial.printf("[FLASH OK] ORION LittleFS Tier-2 Siap (%uB/slot)! Antrean Non-Volatile saat boot: %u/%u slot\n",
                (unsigned)sizeof(TelemetryItem), tier2Count, TIER2_MAX_RECORDS);
}

void spilloverTier1ToLittleFS() {
  if (!littleFsReady) return;
  File f = LittleFS.open(TIER2_FILE_PATH, "r+");
  if (!f) f = LittleFS.open(TIER2_FILE_PATH, "w+");
  if (!f) {
    Serial.println("[FLASH ERR] Gagal membuka /tier2_queue.bin untuk spillover!");
    return;
  }

  for (uint8_t i = 0; i < tier1Count; i++) {
    size_t offset = (size_t)tier2Head * sizeof(TelemetryItem);
    f.seek(offset, SeekSet);
    f.write((const uint8_t*)&tier1RtcBuf[i], sizeof(TelemetryItem));

    tier2Head = (tier2Head + 1) % TIER2_MAX_RECORDS;
    if (tier2Count == TIER2_MAX_RECORDS) {
      tier2Tail = (tier2Tail + 1) % TIER2_MAX_RECORDS;
    } else {
      tier2Count++;
    }
  }
  f.close();

  uint8_t moved = tier1Count;
  tier1Count = 0;
  updateTier1Crc();
  nvsStore.putUShort("t2_head", tier2Head);
  nvsStore.putUShort("t2_tail", tier2Tail);
  nvsStore.putUShort("t2_cnt",  tier2Count);
  nvsStore.putULong("seq_cnt",  rtcSeqCounter);

  Serial.printf("[SPILLOVER] %u slot Tier-1 (RTC) dipindahkan permanen ke Tier-2 LittleFS! (Tier-2: %u/%u)\n",
                moved, tier2Count, TIER2_MAX_RECORDS);
}

void enqueueOfflineRecord(const TelemetryItem &item) {
  if (tier1Count > 0) {
    const TelemetryItem &last = tier1RtcBuf[tier1Count - 1];
    if ((last.boot == item.boot && last.seq == item.seq) ||
        memcmp(&last, &item, sizeof(TelemetryItem)) == 0) {
      Serial.printf("[BUFFER DEDUP] Paket duplikat boot=%lu seq=%lu dilewati\n",
                    (unsigned long)item.boot, (unsigned long)item.seq);
      return;
    }
  }
  if (tier1Count >= TIER1_RTC_CAP) {
    spilloverTier1ToLittleFS();
    if (tier1Count >= TIER1_RTC_CAP) {
      Serial.println("[BUFFER WARN] Tier-1 penuh dan LittleFS belum siap; mereset slot Tier-1.");
      tier1Count = 0;
      updateTier1Crc();
    }
  }
  tier1RtcBuf[tier1Count++] = item;
  updateTier1Crc();
  Serial.printf("[BUFFER] Disimpan ke Tier-1 RTC (%u/%u) [Zone: %s, Lag: %us] | Total Antrean Offline: %u\n",
                tier1Count, TIER1_RTC_CAP, netZoneToString(getRecordNetZone(item)),
                getRecordExitLagSec(item), (uint16_t)(tier1Count + tier2Count));
  if (tier1Count >= TIER1_RTC_CAP) {
    spilloverTier1ToLittleFS();
  }
}

uint8_t readOldestBatchFromLittleFS(TelemetryItem *outBatch, uint8_t maxCount) {
  if (!littleFsReady || tier2Count == 0) return 0;
  File f = LittleFS.open(TIER2_FILE_PATH, "r");
  if (!f) return 0;

  uint8_t toRead = (tier2Count > maxCount) ? maxCount : (uint8_t)tier2Count;
  for (uint8_t i = 0; i < toRead; i++) {
    uint16_t idx = (tier2Tail + i) % TIER2_MAX_RECORDS;
    f.seek((size_t)idx * sizeof(TelemetryItem), SeekSet);
    f.read((uint8_t*)&outBatch[i], sizeof(TelemetryItem));
  }
  f.close();
  return toRead;
}

void commitFlushedLittleFSBatch(uint8_t flushedCount) {
  if (flushedCount >= tier2Count) {
    tier2Count = 0;
    tier2Head  = 0;
    tier2Tail  = 0;
  } else {
    tier2Tail  = (tier2Tail + flushedCount) % TIER2_MAX_RECORDS;
    tier2Count -= flushedCount;
  }
  nvsStore.putUShort("t2_head", tier2Head);
  nvsStore.putUShort("t2_tail", tier2Tail);
  nvsStore.putUShort("t2_cnt",  tier2Count);
  nvsStore.putULong("seq_cnt",  rtcSeqCounter);
}

// ==================== HELPER OBD-II CAN BUS 100% READ-ONLY ===================
// KEBIJAKAN MUTLAK: Hanya mengizinkan Mode 0x01 (Live Sensor), Mode 0x03/0x07/0x0A (Read DTC),
// dan Mode 0x09 (Read Vehicle Info/VIN). Mode 0x04 (Clear DTC) DILARANG KERAS.
bool queryObdPid(uint8_t mode, uint8_t pid, uint8_t *respData, uint8_t &respLen, uint8_t maxRespLen = 16, uint32_t timeoutMs = 40, bool useExt29Bit = false, uint32_t targetPhysTxId = 0) {
  respLen = 0;
  if (mode != 0x01 && mode != 0x03 && mode != 0x07 && mode != 0x0A && mode != 0x09) {
    return false;
  }

  twai_message_t stale;
  while (twai_receive(&stale, 0) == ESP_OK) {}

  twai_message_t txMsg = {};
  txMsg.identifier = (targetPhysTxId != 0) ? targetPhysTxId : (useExt29Bit ? 0x18DB33F1UL : 0x7DFUL);
  txMsg.extd = useExt29Bit ? 1 : 0;
  txMsg.rtr  = 0;
  txMsg.data_length_code = 8;
  for (int i = 0; i < 8; i++) txMsg.data[i] = 0xCC;

  if (mode == 0x03 || mode == 0x07 || mode == 0x0A) {
    txMsg.data[0] = 0x01;
    txMsg.data[1] = mode;
  } else {
    txMsg.data[0] = 0x02;
    txMsg.data[1] = mode;
    txMsg.data[2] = pid;
  }

  if (twai_transmit(&txMsg, pdMS_TO_TICKS(15)) != ESP_OK) {
    return false;
  }

  bool isDtcMode           = (mode == 0x03 || mode == 0x07 || mode == 0x0A);
  bool sawEmptyDtcResp     = false;
  uint8_t expectedRespMode = mode + 0x40;
  bool inMultiFrame        = false;
  uint16_t targetLen       = 0;
  uint16_t collected       = 0;
  uint8_t nextSeqNib       = 1;
  uint32_t targetEcuId     = 0;

  uint32_t tStart = millis();
  while ((millis() - tStart) < timeoutMs) {
    twai_message_t rxMsg;
    if (twai_receive(&rxMsg, pdMS_TO_TICKS(5)) != ESP_OK) {
      continue;
    }
    bool validRespId = false;
    if (targetPhysTxId != 0) {
      validRespId = useExt29Bit
        ? (rxMsg.extd && rxMsg.identifier == (0x18DAF100UL | ((targetPhysTxId >> 8) & 0xFFUL)))
        : (!rxMsg.extd && rxMsg.identifier == (targetPhysTxId + 8UL));
    } else {
      validRespId = useExt29Bit
        ? (rxMsg.extd && ((rxMsg.identifier & 0x1FFFFF00UL) == 0x18DAF100UL))
        : (!rxMsg.extd && rxMsg.identifier >= 0x7E8UL && rxMsg.identifier <= 0x7EFUL);
    }
    if (!validRespId || rxMsg.data_length_code < 3) {
      continue;
    }

    uint8_t pciType = (rxMsg.data[0] >> 4) & 0x0F;

    if (!inMultiFrame && pciType == 0x00) {
      uint8_t pciLen = rxMsg.data[0] & 0x0F;
      if (rxMsg.data[1] != expectedRespMode) continue;

      if (mode == 0x01 || mode == 0x09) {
        if (rxMsg.data[2] != pid || pciLen < 3) continue;
        uint8_t payloadBytes = pciLen - 2;
        if (payloadBytes > 5) payloadBytes = 5;
        if (payloadBytes > maxRespLen) payloadBytes = maxRespLen;
        for (uint8_t i = 0; i < payloadBytes; i++) {
          respData[i] = rxMsg.data[3 + i];
        }
        respLen = payloadBytes;
        return true;
      } else {
        uint8_t payloadBytes = (pciLen >= 1) ? (pciLen - 1) : 0;
        if (payloadBytes > 6) payloadBytes = 6;
        if (payloadBytes > maxRespLen) payloadBytes = maxRespLen;
        for (uint8_t i = 0; i < payloadBytes; i++) {
          respData[i] = rxMsg.data[2 + i];
        }
        // Pada scan broadcast DTC (targetPhysTxId=0), jangan berhenti pada ECU yang kosong (0 kode)
        if (isDtcMode && targetPhysTxId == 0) {
          bool isEmptyPayload = (payloadBytes == 0)
            || (payloadBytes == 1 && respData[0] == 0)
            || (payloadBytes == 2 && respData[0] == 0 && respData[1] == 0)
            || (payloadBytes >= 3 && respData[0] == 0)
            || (payloadBytes >= 3 && respData[0] <= 15 && (payloadBytes % 2 == 1) && respData[1] == 0 && respData[2] == 0);
          if (isEmptyPayload) {
            sawEmptyDtcResp = true;
            continue;
          }
        }
        respLen = payloadBytes;
        return true;
      }
    } else if (!inMultiFrame && pciType == 0x01 && rxMsg.data_length_code >= 6) {
      // ISO-TP First Frame (Multi-frame response untuk >2 DTC atau VIN 17-karakter)
      uint16_t fullLen = (((uint16_t)(rxMsg.data[0] & 0x0F)) << 8) | rxMsg.data[1];
      if (rxMsg.data[2] != expectedRespMode) continue;
      uint8_t headerOffset = 3;
      uint8_t headerSkip   = 1;
      if (mode == 0x01 || mode == 0x09) {
        if (rxMsg.data[3] != pid) continue;
        headerOffset = 4;
        headerSkip   = 2;
      }
      targetLen   = (fullLen > headerSkip) ? (fullLen - headerSkip) : 0;
      if (targetLen > maxRespLen) targetLen = maxRespLen;
      collected   = 0;
      for (uint8_t i = headerOffset; i < rxMsg.data_length_code && collected < targetLen; i++) {
        respData[collected++] = rxMsg.data[i];
      }
      targetEcuId  = rxMsg.identifier;
      inMultiFrame = true;
      nextSeqNib   = 1;
      timeoutMs    = 120; // Perpanjang jendela untuk Consecutive Frames

      // Kirim ISO-TP Flow Control (CTS, BlockSize=0, STmin=0) ke ECU fisik pengirim
      twai_message_t fcMsg = {};
      if (useExt29Bit) {
        fcMsg.extd       = 1;
        fcMsg.identifier = 0x18DA00F1UL | ((uint32_t)(targetEcuId & 0xFFUL) << 8);
      } else {
        fcMsg.extd       = 0;
        fcMsg.identifier = (targetEcuId >= 0x7E8UL && targetEcuId <= 0x7EFUL) ? (targetEcuId - 8UL) : 0x7E0UL;
      }
      fcMsg.data_length_code = 8;
      fcMsg.data[0] = 0x30;
      fcMsg.data[1] = 0x00;
      fcMsg.data[2] = 0x00;
      for (int i = 3; i < 8; i++) fcMsg.data[i] = 0xCC;
      twai_transmit(&fcMsg, pdMS_TO_TICKS(10));

      if (collected >= targetLen) {
        respLen = (uint8_t)collected;
        return true;
      }
    } else if (inMultiFrame && pciType == 0x02 && rxMsg.identifier == targetEcuId) {
      uint8_t seqNib = rxMsg.data[0] & 0x0F;
      if (seqNib != (nextSeqNib & 0x0F)) continue;
      nextSeqNib = (seqNib + 1) & 0x0F;
      for (uint8_t i = 1; i < rxMsg.data_length_code && collected < targetLen; i++) {
        respData[collected++] = rxMsg.data[i];
      }
      if (collected >= targetLen) {
        respLen = (uint8_t)collected;
        return true;
      }
    }
  }

  if (inMultiFrame && collected > 0) {
    respLen = (uint8_t)collected;
    return true;
  }
  if (isDtcMode && sawEmptyDtcResp && maxRespLen >= 1) {
    respData[0] = 0;
    respLen = 1;
    return true;
  }
  return false;
}

static bool isObdPidSupported(uint8_t pid) {
  if (!obdPidMaskCached) return true;
  if (pid == 0x00 || pid == 0x20 || pid == 0x40) return true;
  if (pid >= 0x01 && pid <= 0x20) {
    return ((obdSupported01_20 >> (32 - pid)) & 0x01UL) != 0;
  }
  if (pid >= 0x21 && pid <= 0x40) {
    return ((obdSupported21_40 >> (64 - pid)) & 0x01UL) != 0;
  }
  if (pid >= 0x41 && pid <= 0x60) {
    return ((obdSupported41_60 >> (96 - pid)) & 0x01UL) != 0;
  }
  return false;
}

void decodeObdDtcBytes(uint8_t b1, uint8_t b2, char *outStr, size_t maxLen) {
  static const char prefixes[4] = { 'P', 'C', 'B', 'U' };
  char prefix = prefixes[(b1 >> 6) & 0x03];
  uint8_t d1 = (b1 >> 4) & 0x03;
  uint8_t d2 = b1 & 0x0F;
  uint8_t d3 = (b2 >> 4) & 0x0F;
  uint8_t d4 = b2 & 0x0F;
  snprintf(outStr, maxLen, "%c%u%X%X%X", prefix, d1, d2, d3, d4);
}

static bool extractFirstDtcFromObdPayload(const uint8_t *d, uint8_t len, uint8_t &b1, uint8_t &b2, uint8_t &parsedCnt) {
  parsedCnt = 0;
  // Format standar ISO 15031-5: [count, DTC1_hi, DTC1_lo, ...] (panjang ganjil >= 3)
  if (len >= 3 && (len % 2 == 1) && d[0] >= 1 && d[0] <= 15 && (d[1] != 0 || d[2] != 0)) {
    parsedCnt = d[0];
    b1 = d[1];
    b2 = d[2];
    return true;
  }
  // Fallback format tanpa byte count: [DTC1_hi, DTC1_lo, ...] (panjang genap >= 2)
  if (len >= 2 && (len % 2 == 0) && (d[0] != 0 || d[1] != 0)) {
    parsedCnt = (uint8_t)(len / 2);
    b1 = d[0];
    b2 = d[1];
    return true;
  }
  return false;
}

static void formatDtcRawHex(const uint8_t *d, uint8_t len, char *outStr, size_t maxLen) {
  if (len == 0) {
    snprintf(outStr, maxLen, "EMPTY");
    return;
  }
  size_t pos = 0;
  uint8_t show = (len > 6) ? 6 : len;
  for (uint8_t i = 0; i < show && pos + 3 < maxLen; i++) {
    int written = snprintf(outStr + pos, maxLen - pos, (i == 0) ? "%02X" : " %02X", d[i]);
    if (written <= 0) break;
    pos += (size_t)written;
  }
}

static bool querySingleDtcMode(
  uint8_t mode,
  uint32_t engineTxId,
  bool useExt29,
  char *outCode,
  size_t outMax,
  uint8_t &outCount,
  char *outRawHex,
  size_t hexMax
) {
  uint8_t d[32] = {0};
  uint8_t len = 0;
  uint8_t b1 = 0, b2 = 0, parsedCnt = 0;
  snprintf(outRawHex, hexMax, "NO_RESP");

  // 1. Coba query fisik langsung ke ECU Engine terlebih dahulu (lebih deterministik)
  if (engineTxId != 0 && queryObdPid(mode, 0x00, d, len, sizeof(d), 80, useExt29, engineTxId)) {
    formatDtcRawHex(d, len, outRawHex, hexMax);
    if (extractFirstDtcFromObdPayload(d, len, b1, b2, parsedCnt)) {
      decodeObdDtcBytes(b1, b2, outCode, outMax);
      outCount = parsedCnt;
      return true;
    }
  }

  // 2. Fallback scan broadcast 0x7DF / 0x18DB33F1 (lewati ECU kosong 0 kode agar TCM/CVT ikut terbaca)
  if (queryObdPid(mode, 0x00, d, len, sizeof(d), 100, useExt29, 0)) {
    formatDtcRawHex(d, len, outRawHex, hexMax);
    if (extractFirstDtcFromObdPayload(d, len, b1, b2, parsedCnt)) {
      decodeObdDtcBytes(b1, b2, outCode, outMax);
      outCount = parsedCnt;
      return true;
    }
  }
  return false;
}

// Sniffing pasif tanpa mengirim frame apa pun (Listen-Only) untuk mendeteksi baudrate bus CAN aman
// Return: 1 = ada trafik bersih (bus_error == 0), 0 = bus senyap (gateway tidur/terisolasi), -1 = bus error (baud salah)
int8_t sniffCanBaudPassive(bool use250k, uint32_t listenMs = 60) {
  twai_general_config_t g_config = TWAI_GENERAL_CONFIG_DEFAULT((gpio_num_t)PIN_CAN_TX, (gpio_num_t)PIN_CAN_RX, TWAI_MODE_LISTEN_ONLY);
  g_config.rx_queue_len          = 16;
  const twai_timing_config_t t_config_250k = TWAI_TIMING_CONFIG_250KBITS();
  const twai_timing_config_t t_config_500k = TWAI_TIMING_CONFIG_500KBITS();
  twai_timing_config_t  t_config = use250k ? t_config_250k : t_config_500k;
  twai_filter_config_t  f_config = TWAI_FILTER_CONFIG_ACCEPT_ALL();

  if (twai_driver_install(&g_config, &t_config, &f_config) != ESP_OK) {
    return 0;
  }
  if (twai_start() != ESP_OK) {
    twai_driver_uninstall();
    return 0;
  }

  uint32_t rxCount = 0;
  uint32_t t0      = millis();
  while ((millis() - t0) < listenMs) {
    twai_message_t rxMsg;
    if (twai_receive(&rxMsg, pdMS_TO_TICKS(5)) == ESP_OK) {
      rxCount++;
    }
  }

  twai_status_info_t st = {};
  bool hasStatus        = (twai_get_status_info(&st) == ESP_OK);

  twai_stop();
  twai_driver_uninstall();

  if (hasStatus && st.bus_error_count > 0) {
    return -1;
  }
  if (rxCount > 0) {
    return 1;
  }
  return 0;
}

bool installTwaiForObdProto(uint8_t proto) {
  twai_general_config_t g_config = TWAI_GENERAL_CONFIG_DEFAULT((gpio_num_t)PIN_CAN_TX, (gpio_num_t)PIN_CAN_RX, TWAI_MODE_NORMAL);
  g_config.rx_queue_len          = 32; // Cegah buffer RX meluap oleh trafik bus CAN mobil asli
  const twai_timing_config_t t_config_250k = TWAI_TIMING_CONFIG_250KBITS();
  const twai_timing_config_t t_config_500k = TWAI_TIMING_CONFIG_500KBITS();
  twai_timing_config_t  t_config = isObdProto250k(proto) ? t_config_250k : t_config_500k;
  twai_filter_config_t  f_config = {};

  if (isObdProto29Bit(proto)) {
    // Filter perangkat keras khusus 29-bit OBD-II ECU response (0x18DAF100..0x18DAF1FF)
    f_config.acceptance_code = ((uint32_t)0x18DAF100UL << 3);
    f_config.acceptance_mask = ~((uint32_t)0x1FFFFF00UL << 3);
  } else {
    // Filter perangkat keras khusus 11-bit OBD-II ECU response (0x7E8..0x7EF)
    f_config.acceptance_code = ((uint32_t)0x7E8UL << 21);
    f_config.acceptance_mask = ~((uint32_t)0x7F8UL << 21);
  }
  f_config.single_filter = true;

  if (twai_driver_install(&g_config, &t_config, &f_config) != ESP_OK) {
    return false;
  }
  if (twai_start() != ESP_OK) {
    twai_driver_uninstall();
    return false;
  }
  return true;
}

// Handshake cepat PID 0x01 / 0x0C. Prioritaskan Engine ECU fisik (0x7E0 -> 0x7E8) agar tidak balapan dengan TCM CVT (0x7E9).
bool tryHandshakeObdProto(uint8_t proto, bool &hasPid01, bool &hasPid0C, uint8_t *d, uint8_t &len, uint8_t *rpmBuf, uint8_t &rpmLen, uint32_t &outPhysTxId) {
  hasPid01     = false;
  hasPid0C     = false;
  len          = 0;
  rpmLen       = 0;
  outPhysTxId  = 0;

  if (!installTwaiForObdProto(proto)) {
    return false;
  }

  bool useExt29    = isObdProto29Bit(proto);
  uint32_t engTx   = useExt29 ? 0x18DA10F1UL : 0x7E0UL;
  hasPid01         = queryObdPid(0x01, 0x01, d, len, 8, 35, useExt29, engTx);
  if (hasPid01) {
    outPhysTxId = engTx;
  } else {
    twai_status_info_t st = {};
    if (twai_get_status_info(&st) == ESP_OK && (st.state == TWAI_STATE_BUS_OFF || st.bus_error_count > 4)) {
      twai_stop();
      twai_driver_uninstall();
      return false;
    }
    hasPid01 = queryObdPid(0x01, 0x01, d, len, 8, 35, useExt29, 0);
  }

  hasPid0C = queryObdPid(0x01, 0x0C, rpmBuf, rpmLen, 8, 35, useExt29, outPhysTxId);
  if (hasPid01 || hasPid0C) {
    return true;
  }

  twai_stop();
  twai_driver_uninstall();
  return false;
}

bool pollRealEcuObd2(TelemetryItem &pkt, bool allowActiveProbeOnSilentBus = true) {
  uint8_t d[32]      = {0};
  uint8_t len        = 0;
  uint8_t rpmBuf[8]  = {0};
  uint8_t rpmLen     = 0;
  bool    hasPid01   = false;
  bool    hasPid0C   = false;
  uint8_t activeProto = OBD_PROTO_NONE;

  // Fast path: gunakan protokol CAN yang sudah terkunci di RTC (0 ms overhead sniff)
  if (isObdProtoValid(rtcLockedObdProto)) {
    if (tryHandshakeObdProto(rtcLockedObdProto, hasPid01, hasPid0C, d, len, rpmBuf, rpmLen, obdEngineTxId)) {
      activeProto = rtcLockedObdProto;
    } else {
      rtcLockedObdProto = OBD_PROTO_NONE;
      obdPidMaskCached  = false;
      obdEngineTxId     = 0;
      obdVinQueried     = false;
      detectedEcuVin[0] = '\0';
    }
  }

  // Auto-detect aman: Listen-Only sniff dulu sebelum mengirim TX agar tidak memicu wake-up ETACS / error frame
  if (activeProto == OBD_PROTO_NONE) {
    uint8_t candidates[4] = {0};
    uint8_t candCount     = 0;

    int8_t sniff500 = sniffCanBaudPassive(false, 60);
    if (sniff500 == 1) {
      candidates[candCount++] = OBD_PROTO_11B_500K;
      candidates[candCount++] = OBD_PROTO_29B_500K;
    } else {
      int8_t sniff250 = sniffCanBaudPassive(true, 60);
      if (sniff250 == 1) {
        candidates[candCount++] = OBD_PROTO_11B_250K;
        candidates[candCount++] = OBD_PROTO_29B_250K;
      } else if (allowActiveProbeOnSilentBus) {
        if (sniff500 == 0) {
          candidates[candCount++] = OBD_PROTO_11B_500K;
          candidates[candCount++] = OBD_PROTO_29B_500K;
        }
        if (sniff250 == 0) {
          candidates[candCount++] = OBD_PROTO_11B_250K;
          candidates[candCount++] = OBD_PROTO_29B_250K;
        }
      }
    }

    for (uint8_t i = 0; i < candCount; i++) {
      uint32_t matchedPhysTx = 0;
      if (tryHandshakeObdProto(candidates[i], hasPid01, hasPid0C, d, len, rpmBuf, rpmLen, matchedPhysTx)) {
        activeProto       = candidates[i];
        rtcLockedObdProto = activeProto;
        obdEngineTxId     = matchedPhysTx;
        obdPidMaskCached  = false;
        obdVinQueried     = false;
        detectedEcuVin[0] = '\0';
        Serial.printf("[OBD PROTO] Terkunci otomatis: %s (ECU TX: 0x%lX)\n",
                      obdProtoToString(activeProto), (unsigned long)(obdEngineTxId != 0 ? obdEngineTxId : (isObdProto29Bit(activeProto) ? 0x18DB33F1UL : 0x7DFUL)));
        break;
      }
    }
  }

  if (activeProto == OBD_PROTO_NONE) {
    obdPidMaskCached = false;
    obdEngineTxId    = 0;
    obdVinQueried    = false;
    return false;
  }

  bool useExt29 = isObdProto29Bit(activeProto);

  // Ekstrak PID 0x01 & 0x0C segera sebelum `d` dan `len` dipakai ulang oleh query bitmask
  if (hasPid01 && len >= 1) {
    pkt.mil_on  = (d[0] & 0x80) ? 1 : 0;
    pkt.dtc_cnt = d[0] & 0x7F;
  }
  if (hasPid0C && rpmLen >= 2) {
    pkt.rpm = (uint16_t)(((uint16_t)rpmBuf[0] * 256U + (uint16_t)rpmBuf[1]) / 4U);
  }

  // Query bitmask Supported-PIDs sekali per sesi ECU menyala agar PID yang tidak ada (misal Diesel vs Bensin) dilewati
  if (!obdPidMaskCached) {
    obdSupported01_20 = 0;
    obdSupported21_40 = 0;
    obdSupported41_60 = 0;
    if (queryObdPid(0x01, 0x00, d, len, 8, 40, useExt29, obdEngineTxId) && len >= 4) {
      obdSupported01_20 = ((uint32_t)d[0] << 24) | ((uint32_t)d[1] << 16) | ((uint32_t)d[2] << 8) | d[3];
      if ((obdSupported01_20 & 0x01UL) && queryObdPid(0x01, 0x20, d, len, 8, 40, useExt29, obdEngineTxId) && len >= 4) {
        obdSupported21_40 = ((uint32_t)d[0] << 24) | ((uint32_t)d[1] << 16) | ((uint32_t)d[2] << 8) | d[3];
        if ((obdSupported21_40 & 0x01UL) && queryObdPid(0x01, 0x40, d, len, 8, 40, useExt29, obdEngineTxId) && len >= 4) {
          obdSupported41_60 = ((uint32_t)d[0] << 24) | ((uint32_t)d[1] << 16) | ((uint32_t)d[2] << 8) | d[3];
        }
      }
      obdPidMaskCached = true;
    }
  }

  // Baca VIN otomatis (Mode 0x09 PID 0x02) sekali per sesi bangun ECU jika belum terbaca
  if (!obdVinQueried) {
    obdVinQueried = true;
    uint8_t vinBuf[24] = {0};
    uint8_t vinLen = 0;
    if (queryObdPid(0x09, 0x02, vinBuf, vinLen, sizeof(vinBuf), 100, useExt29, obdEngineTxId) && vinLen >= 17) {
      uint8_t startIdx = (vinLen >= 18 && vinBuf[0] == 0x01) ? 1 : 0;
      if ((vinLen - startIdx) >= 17) {
        char tmpVin[18] = {0};
        bool vinValid = true;
        for (uint8_t i = 0; i < 17; i++) {
          char ch = (char)vinBuf[startIdx + i];
          if (!isalnum((unsigned char)ch)) {
            vinValid = false;
            break;
          }
          tmpVin[i] = ch;
        }
        if (vinValid) {
          strncpy(detectedEcuVin, tmpVin, sizeof(detectedEcuVin) - 1);
          detectedEcuVin[sizeof(detectedEcuVin) - 1] = '\0';
          Serial.printf("[OBD VIN] Terbaca dari ECU: %s\n", detectedEcuVin);
        }
      }
    }
  }

  if (isObdPidSupported(0x05) && queryObdPid(0x01, 0x05, d, len, 8, 40, useExt29, obdEngineTxId) && len >= 1) {
    pkt.temp_c = (d[0] > 40) ? (uint8_t)(d[0] - 40) : 0;
  }
  if (isObdPidSupported(0x0D) && queryObdPid(0x01, 0x0D, d, len, 8, 40, useExt29, obdEngineTxId) && len >= 1) {
    pkt.speed_kmh = d[0];
  }
  if (isObdPidSupported(0x0F) && queryObdPid(0x01, 0x0F, d, len, 8, 40, useExt29, obdEngineTxId) && len >= 1) {
    pkt.iat_c = (int16_t)d[0] - 40;
  }
  if (isObdPidSupported(0x0B) && queryObdPid(0x01, 0x0B, d, len, 8, 40, useExt29, obdEngineTxId) && len >= 1) {
    pkt.map_kpa = (uint16_t)d[0];
  }
  if (isObdPidSupported(0x04) && queryObdPid(0x01, 0x04, d, len, 8, 40, useExt29, obdEngineTxId) && len >= 1) {
    pkt.load_pct = ((float)d[0] * 100.0f) / 255.0f;
  }
  if (isObdPidSupported(0x11) && queryObdPid(0x01, 0x11, d, len, 8, 40, useExt29, obdEngineTxId) && len >= 1) {
    pkt.tps_pct = ((float)d[0] * 100.0f) / 255.0f;
  }
  if (isObdPidSupported(0x0E) && queryObdPid(0x01, 0x0E, d, len, 8, 40, useExt29, obdEngineTxId) && len >= 1) {
    pkt.ign_deg = ((float)d[0] / 2.0f) - 64.0f;
  }
  if (isObdPidSupported(0x10) && queryObdPid(0x01, 0x10, d, len, 8, 40, useExt29, obdEngineTxId) && len >= 2) {
    pkt.maf_gs = (((float)d[0] * 256.0f) + (float)d[1]) / 100.0f;
  }
  if (isObdPidSupported(0x1F) && queryObdPid(0x01, 0x1F, d, len, 8, 40, useExt29, obdEngineTxId) && len >= 2) {
    pkt.run_time_s = ((uint32_t)d[0] << 8) | (uint32_t)d[1];
  }
  if (isObdPidSupported(0x2F) && queryObdPid(0x01, 0x2F, d, len, 8, 40, useExt29, obdEngineTxId) && len >= 1) {
    pkt.fuel_pct = ((float)d[0] * 100.0f) / 255.0f;
  }
  if (isObdPidSupported(0x5E) && queryObdPid(0x01, 0x5E, d, len, 8, 40, useExt29, obdEngineTxId) && len >= 2) {
    pkt.fuel_rate_lh = (((float)d[0] * 256.0f) + (float)d[1]) * 0.05f;
  } else if (pkt.maf_gs > 0.0f) {
    // Jika PID 0x0E (Ignition Timing) tidak didukung pada ECU aktif -> mesin Diesel (AFR ~22.0, densitas 835 g/L)
    bool likelyDiesel = obdPidMaskCached && !isObdPidSupported(0x0E);
    float afrXdensity = likelyDiesel ? (22.0f * 835.0f) : (14.7f * 740.0f);
    pkt.fuel_rate_lh  = (pkt.maf_gs * 3600.0f) / afrXdensity;
  } else if (pkt.map_kpa > 0 && pkt.rpm > 0) {
    // Speed-Density Fallback (khas Mitsubishi Mirage 1.2L 3A92 tanpa sensor MAF PID 0x10)
    float iatK        = ((pkt.iat_c > -40 && pkt.iat_c < 120) ? (float)pkt.iat_c : 35.0f) + 273.15f;
    float imap        = ((float)pkt.rpm * (float)pkt.map_kpa) / iatK;
    float estMafGs    = (imap / 120.0f) * ORION_FALLBACK_VE * ORION_FALLBACK_DISP_L * (28.97f / 8.314f);
    bool likelyDiesel = obdPidMaskCached && !isObdPidSupported(0x0E);
    float afrXdensity = likelyDiesel ? (22.0f * 835.0f) : (14.7f * 740.0f);
    pkt.fuel_rate_lh  = (estMafGs * 3600.0f) / afrXdensity;
  }
  if (isObdPidSupported(0x14) && queryObdPid(0x01, 0x14, d, len, 8, 40, useExt29, obdEngineTxId) && len >= 1) {
    pkt.o2_v = (float)d[0] / 200.0f;
  }
  if (isObdPidSupported(0x06) && queryObdPid(0x01, 0x06, d, len, 8, 40, useExt29, obdEngineTxId) && len >= 1) {
    pkt.stft_pct = ((float)d[0] - 128.0f) * (100.0f / 128.0f);
  }
  if (isObdPidSupported(0x42) && queryObdPid(0x01, 0x42, d, len, 8, 40, useExt29, obdEngineTxId) && len >= 2) {
    pkt.ecu_v = (((float)d[0] * 256.0f) + (float)d[1]) / 1000.0f;
  } else {
    pkt.ecu_v = pkt.v_bat;
  }
  if (isObdPidSupported(0x31) && queryObdPid(0x01, 0x31, d, len, 8, 40, useExt29, obdEngineTxId) && len >= 2) {
    pkt.dist_clr_km = ((uint16_t)d[0] << 8) | (uint16_t)d[1];
  }

  // Read-Only DTC scan: prioritas Mode 0x03 (Stored) -> Mode 0x07 (Pending) -> Mode 0x0A (Permanent)
  uint8_t dtcFoundCnt = 0;
  char raw03[24] = {0};
  char raw07[24] = {0};
  char raw0A[24] = {0};
  bool dtcDecoded = false;

  if (querySingleDtcMode(0x03, obdEngineTxId, useExt29, pkt.dtc, sizeof(pkt.dtc), dtcFoundCnt, raw03, sizeof(raw03))) {
    dtcDecoded = true;
    if (pkt.dtc_cnt == 0) pkt.dtc_cnt = dtcFoundCnt;
  } else if (pkt.dtc_cnt > 0 && querySingleDtcMode(0x07, obdEngineTxId, useExt29, pkt.dtc, sizeof(pkt.dtc), dtcFoundCnt, raw07, sizeof(raw07))) {
    dtcDecoded = true;
  } else if (pkt.dtc_cnt > 0 && querySingleDtcMode(0x0A, obdEngineTxId, useExt29, pkt.dtc, sizeof(pkt.dtc), dtcFoundCnt, raw0A, sizeof(raw0A))) {
    dtcDecoded = true;
  }

  if (!dtcDecoded) {
    if (pkt.dtc_cnt > 0) {
      strncpy(pkt.dtc, "PENDING", sizeof(pkt.dtc));
      pkt.dtc[sizeof(pkt.dtc) - 1] = '\0';
      consolePrintf("[DTC RAW] dtc_cnt=%u mil=%u | 03:%s | 07:%s | 0A:%s\n", pkt.dtc_cnt, pkt.mil_on, raw03, raw07, raw0A);
    } else {
      strncpy(pkt.dtc, "NONE", sizeof(pkt.dtc));
      pkt.dtc[sizeof(pkt.dtc) - 1] = '\0';
    }
  }

  twai_stop();
  twai_driver_uninstall();
  return true;
}

bool runCanTransceiverLoopbackTest() {
  twai_general_config_t g_config = TWAI_GENERAL_CONFIG_DEFAULT((gpio_num_t)PIN_CAN_TX, (gpio_num_t)PIN_CAN_RX, TWAI_MODE_NO_ACK);
  twai_timing_config_t  t_config = TWAI_TIMING_CONFIG_500KBITS();
  twai_filter_config_t  f_config = TWAI_FILTER_CONFIG_ACCEPT_ALL();

  bool ok = false;
  if (twai_driver_install(&g_config, &t_config, &f_config) == ESP_OK) {
    if (twai_start() == ESP_OK) {
      twai_message_t txMsg = {};
      txMsg.identifier = 0x7DF;
      txMsg.self = 1; // Self-reception loopback test via WCMCU-230
      txMsg.data_length_code = 8;
      txMsg.data[0] = 0x02; txMsg.data[1] = 0x01; txMsg.data[2] = 0x0C;
      ok = (twai_transmit(&txMsg, pdMS_TO_TICKS(25)) == ESP_OK);
      twai_stop();
    }
    twai_driver_uninstall();
  }
  return ok;
}

// ==================== STATE MACHINE ZONA JARINGAN (4-STATE ASINKRON) ==========
static bool     asyncScanRunning       = false;
static uint32_t asyncScanStartMs       = 0;
static uint32_t pendingFirstMissEpoch  = 0;
static uint8_t  yardRecoveryCount      = 0;
static uint32_t lastKnownEpoch         = 0;
static uint8_t  lastKnownSpeed         = 0;

// C.3: Satukan penetapan rtcCurrentZone di satu fungsi setZone(newZone, reason)
void setZone(uint8_t newZone, const char* reason = nullptr) {
  if (rtcCurrentZone == newZone) return;

  uint8_t oldZone = rtcCurrentZone;
  rtcCurrentZone = newZone;

  const char* oldStr = netZoneToString(oldZone);
  const char* newStr = netZoneToString(newZone);

  // C.1: Cetak log transisi spesifik untuk semua jalur
  if (oldZone == NET_ZONE_YARD && newZone == NET_ZONE_OFFLINE) {
    consolePrintf("[ZONE TRANSITION] YARD -> OFFLINE%s%s\n",
                  reason ? " | " : "", reason ? reason : "");
  } else if (oldZone == NET_ZONE_YARD && newZone == NET_ZONE_TECH) {
    consolePrintf("[ZONE TRANSITION] YARD -> TECH_HOTSPOT%s%s\n",
                  reason ? " | " : "", reason ? reason : "");
  } else if ((oldZone == NET_ZONE_TECH || oldZone == NET_ZONE_OFFLINE) && newZone == NET_ZONE_YARD) {
    consolePrintf("[ZONE TRANSITION] OUTSIDE -> YARD%s%s\n",
                  reason ? " | " : "", reason ? reason : "");
  } else if (oldZone == NET_ZONE_TECH && newZone == NET_ZONE_OFFLINE) {
    consolePrintf("[ZONE TRANSITION] TECH_HOTSPOT -> OFFLINE%s%s\n",
                  reason ? " | " : "", reason ? reason : "");
  } else if (oldZone == NET_ZONE_OFFLINE && newZone == NET_ZONE_TECH) {
    consolePrintf("[ZONE TRANSITION] OFFLINE -> TECH_HOTSPOT%s%s\n",
                  reason ? " | " : "", reason ? reason : "");
  } else {
    consolePrintf("[ZONE TRANSITION] %s -> %s%s%s\n",
                  oldStr, newStr,
                  reason ? " | " : "", reason ? reason : "");
  }
}

// B.1: State Machine Rekoneksi WiFi Asinkron (Non-Blocking, Timeout 10s untuk DHCP Hotspot HP)
enum WifiConnectTarget {
  CONN_IDLE = 0,
  CONN_CONNECTING_TECH,
  CONN_CONNECTING_YARD
};

static WifiConnectTarget wifiConnState          = CONN_IDLE;
static uint32_t          wifiConnStartMs        = 0;
static const uint32_t    WIFI_CONNECT_TIMEOUT_MS = 10000UL;

void startWifiConnectNonBlocking(WifiConnectTarget target, const char* ssid, const char* pass, bool forceSwitch = false) {
  if (!forceSwitch && wifiConnState != CONN_IDLE && (millis() - wifiConnStartMs < WIFI_CONNECT_TIMEOUT_MS)) {
    return; // Sedang ada proses penyambungan yang berjalan
  }
  if (WiFi.status() == WL_CONNECTED) {
    WiFi.disconnect(false, false);
  }
  WiFi.begin(ssid, pass);
  wifiConnState   = target;
  wifiConnStartMs = millis();
  Serial.printf("[WIFI ASYNC CONNECT] Memulai koneksi ke '%s' (non-blocking, timeout 10s)...\n", ssid);
}

void updateWifiAsyncConnect() {
  if (wifiConnState == CONN_IDLE) return;

  if (WiFi.status() == WL_CONNECTED) {
    if (wifiConnState == CONN_CONNECTING_TECH) {
      Serial.printf("[WIFI ASYNC CONNECT] Terhubung ke Hotspot Teknisi '%s' (IP: %s) dalam %lums\n",
                    WiFi.SSID().c_str(), WiFi.localIP().toString().c_str(), (unsigned long)(millis() - wifiConnStartMs));
      setZone(NET_ZONE_TECH, "Async Connect Tech Berhasil");
    } else if (wifiConnState == CONN_CONNECTING_YARD) {
      Serial.printf("[WIFI ASYNC CONNECT] Terhubung ke Gudang '%s' (IP: %s) dalam %lums\n",
                    WiFi.SSID().c_str(), WiFi.localIP().toString().c_str(), (unsigned long)(millis() - wifiConnStartMs));
      setZone(NET_ZONE_YARD, "Async Connect Yard Berhasil");
    }
    wifiConnState = CONN_IDLE;
    return;
  }

  if (millis() - wifiConnStartMs >= WIFI_CONNECT_TIMEOUT_MS) {
    Serial.printf("[WIFI ASYNC CONNECT] Timeout (%lums) mencoba terhubung.\n", (unsigned long)WIFI_CONNECT_TIMEOUT_MS);
    if (wifiConnState == CONN_CONNECTING_TECH) {
      if (rtcCurrentZone == NET_ZONE_TECH) {
        setZone(NET_ZONE_OFFLINE, "Tech Connect Timeout");
      }
    }
    wifiConnState = CONN_IDLE;
  }
}

// C.2: Rate limiter pesan [INFO TECH] (hanya sekali saat cold boot atau tiap 10 menit)
static uint32_t lastTechInfoPrintMs     = 0;
static bool     coldBootTechInfoPrinted = false;

void printTechInfoIfDue() {
  if (!coldBootTechInfoPrinted) {
    coldBootTechInfoPrinted = true;
    lastTechInfoPrintMs     = millis();
    Serial.printf("  [INFO TECH] Hotspot '%s' tidak terlihat. Pastikan Hotspot disetel ke pita 2.4 GHz di HP!\n", wifiTechSsid.c_str());
    return;
  }
  if (millis() - lastTechInfoPrintMs >= 600000UL) {
    lastTechInfoPrintMs = millis();
    Serial.printf("  [INFO TECH] Hotspot '%s' tidak terlihat. Pastikan Hotspot disetel ke pita 2.4 GHz di HP!\n", wifiTechSsid.c_str());
  }
}

void evaluateNetworkZone(const TelemetryItem &pkt, uint8_t &outZone, uint8_t &outLagSteps) {
  outLagSteps = 0;

  // Catat ts_epoch dan speed_kmh terkini untuk evaluasi async scan
  lastKnownEpoch = pkt.ts_epoch;
  lastKnownSpeed = pkt.speed_kmh;

  if (prevEngineOnState == 0 && pkt.engine_on == 1) {
    engineStartTimeMs = millis();
    lastZoneEvalMs    = 0; // Paksa evaluasi segera saat mesin baru saja menyala
    Serial.println("[ZONE TIMER] Transisi mesin menyala -> Paksa evaluasi scan segera (Jendela 15s aktif)");
  }
  prevEngineOnState = pkt.engine_on;

#if ORION_DEBUG_SERIAL
  if (simZoneOverride != -1) {
    outZone = (uint8_t)simZoneOverride;
    outLagSteps = simTransitionLagPending;
    simTransitionLagPending = 0; // Hanya diberikan pada paket pertama saat transisi
    return;
  }
#endif

  // 1. Pembersihan Counter Basi Saat Bangun Tidur / Evaluasi (>620 Detik)
  // DOKUMENTASI KETERBATASAN ARSITEKTUR (TASK 1.2 D.2):
  // Guard counter basi 620 detik (~10.3 menit) membersihkan akumulasi hit/miss counter
  // agar kondisi keluar palsu dari siklus operasi sebelumnya tidak menggantung.
  // KONSEKUENSI: Jika unit tertidur (deep sleep) > ~5 menit, siklus debounce keluar (membutuhkan
  // 3x miss scan atau 2x miss + pergerakan speed) tidak dapat selesai pada siklus bangun pertama
  // karena counter basi di-reset ke 0. Ini adalah trade-off yang diterima secara sengaja untuk
  // memastikan integritas data terhadap kendaraan yang ditarik (towing) saat mesin mati.
  uint32_t staleWindowSec = getZoneMissStaleWindowSec();
  if (rtcFirstMissEpoch > 0 && pkt.ts_epoch > rtcFirstMissEpoch && (pkt.ts_epoch - rtcFirstMissEpoch) > staleWindowSec) {
    rtcYardMissCount  = 0;
    rtcFirstMissEpoch = 0;
    yardRecoveryCount = 0;
    Serial.printf("[ZONE] Stale miss counter reset (>%lus expired)\n", (unsigned long)staleWindowSec);
  }

  // 2. Optimasi Tanpa Scan Saat Terhubung ke Gudang (Zero-Scan Yard Hold)
  // Anti-Flapping Gerbang (Task 1.4 C.1):
  // Jika rtcYardMissCount > 0, koneksi baru pulih sesaat atau sedang berada di batas gerbang.
  // Jangan mereset rtcYardMissCount dan rtcFirstMissEpoch jika belum diverifikasi lewat minimal 2 scan stabil.
  if (WiFi.status() == WL_CONNECTED && isSsidMatch(WiFi.SSID(), wifiYardSsid) && WiFi.RSSI() >= -85) {
    if (rtcYardMissCount > 0) {
      Serial.printf("[ZERO-SCAN HOLD] Anti-flapping aktif (missCount=%u, recoveryScan=%u/2). Debounce miss dipertahankan.\n",
                    rtcYardMissCount, yardRecoveryCount);
      setZone(NET_ZONE_YARD, "Zero-Scan Yard Hold (Anti-Flap Holding)");
      outZone     = NET_ZONE_YARD;
      outLagSteps = 0;
      return;
    }
    setZone(NET_ZONE_YARD, "Zero-Scan Yard Hold (Evaluate)");
    rtcYardHitCount   = 0;
    outZone           = NET_ZONE_YARD;
    outLagSteps       = 0;
    return;
  }

  // 3. Kembalikan zona yang telah dievaluasi oleh background scan (0ms latency, bebas blocking)
  // Cold boot tetap melaporkan UNKNOWN sebelum 3x miss terverifikasi agar tidak memicu EXIT_YARD palsu.
  outZone = rtcCurrentZone;
  if (pendingFirstMissEpoch > 0 && (outZone == NET_ZONE_OFFLINE || outZone == NET_ZONE_TECH)) {
    uint32_t lagSec = (pkt.ts_epoch > pendingFirstMissEpoch) ? (pkt.ts_epoch - pendingFirstMissEpoch) : 0UL;
    if (lagSec > staleWindowSec) {
      outLagSteps = 0;
    } else {
      uint32_t steps = lagSec / 20UL; // floor division
      outLagSteps = (uint8_t)(steps > 31UL ? 31UL : steps);
    }
    Serial.printf("[ZONE LAG PACK] ts_epoch=%lu pendingFirstMissEpoch=%lu -> lagSec=%lus steps=%u\n",
                  (unsigned long)pkt.ts_epoch, (unsigned long)pendingFirstMissEpoch,
                  (unsigned long)lagSec, (unsigned)outLagSteps);
    pendingFirstMissEpoch = 0; // Reset tepat setelah digunakan sekali
  } else {
    outLagSteps = 0;
  }
}

static uint32_t lastMeasuredScanDurationMs = 1800UL;

void updateAsyncWifiScan() {
  // 1. Optimasi Tanpa Scan Saat Terhubung ke Gudang (Zero-Scan Yard Hold)
  // Anti-Flapping Gerbang (Task 1.4 C.1):
  // Jangan batalkan scan asinkron jika rtcYardMissCount > 0 agar scan verifikasi tetap berjalan
  // sampai sinyal gudang terbukti benar-benar stabil minimal 2 scan berturut-turut.
  if (WiFi.status() == WL_CONNECTED && isSsidMatch(WiFi.SSID(), wifiYardSsid) && WiFi.RSSI() >= -85) {
    if (rtcYardMissCount == 0) {
      if (asyncScanRunning) {
        WiFi.scanDelete();
        asyncScanRunning = false;
      }
      setZone(NET_ZONE_YARD, "Zero-Scan Yard Hold (UpdateScan)");
      rtcYardHitCount   = 0;
      return;
    }
  }

  // 2. Jika Scan Asinkron Sedang Berjalan, Periksa Apakah Sudah Selesai (Non-Blocking)
  if (asyncScanRunning) {
    int16_t scanRes = WiFi.scanComplete();
    if (scanRes == WIFI_SCAN_RUNNING) {
      // Masih berlangsung di latar belakang. Cek timeout 10 detik sebagai proteksi
      if (millis() - asyncScanStartMs > 10000UL) {
        Serial.println("[WIFI SCAN ASYNC] Timeout (>10s), membatalkan scan.");
        WiFi.scanDelete();
        asyncScanRunning = false;
        lastZoneEvalMs   = millis();
      }
      return;
    }
    if (scanRes == WIFI_SCAN_FAILED) {
      Serial.println("[WIFI SCAN ASYNC] Gagal, me-reset scan state.");
      WiFi.scanDelete();
      asyncScanRunning = false;
      lastZoneEvalMs   = millis();
      return;
    }

    // scanRes >= 0: Scan Selesai!
    // A.3: Ukur durasi scan sebenarnya dengan millis() dan cetak format tepat:
    lastMeasuredScanDurationMs = millis() - asyncScanStartMs;
    int nNetworks              = scanRes;
    Serial.printf("[SCAN] durasi=%lums hasil=%d\n", (unsigned long)lastMeasuredScanDurationMs, nNetworks);

    // A.3: Ambil ts_epoch mutakhir tepat saat SCAN SELESAI diproses dari RTC fisik
    uint32_t scanFinishedEpoch = 0;
    float unusedTemp = 0.0f;
    if (!probeAndReadDS3231(scanFinishedEpoch, unusedTemp)) {
      Serial.println("[RTC ERR] probeAndReadDS3231() gagal saat scan selesai!");
      scanFinishedEpoch = (lastKnownEpoch > 0) ? lastKnownEpoch : 0;
    }

    int16_t yardRssi = -127;
    int16_t techRssi = -127;
    for (int i = 0; i < nNetworks; i++) {
      String s = WiFi.SSID(i);
      int32_t r = WiFi.RSSI(i);
      uint8_t ch = WiFi.channel(i);
      bool mYard = isSsidMatch(s, wifiYardSsid);
      bool mTech = isSsidMatch(s, wifiTechSsid);
      Serial.printf("  [%d] '%s' (%d dBm, Ch:%d)%s%s\n",
                    i + 1, s.c_str(), (int)r, (int)ch,
                    mYard ? " <-- YARD MATCH" : "",
                    mTech ? " <-- TECH MATCH" : "");
      if (mYard && r > yardRssi) {
        yardRssi = (int16_t)r;
        lastSeenYardSsid = s;
      }
      if (mTech && r > techRssi) {
        techRssi = (int16_t)r;
        lastSeenTechSsid = s;
      }
    }
    Serial.printf("  -> Evaluasi Gudang  ('%s'): %s (%d dBm)\n",
                  wifiYardSsid.c_str(), (yardRssi >= -85) ? "TERDETEKSI" : "ABSEN/LEMAH", yardRssi);
    Serial.printf("  -> Evaluasi Teknisi ('%s'): %s (%d dBm)\n",
                  wifiTechSsid.c_str(), (techRssi > -90) ? "TERDETEKSI" : "ABSEN/LEMAH", techRssi);
    if (techRssi <= -90) {
      printTechInfoIfDue();
    }

    WiFi.scanDelete();
    asyncScanRunning = false;
    lastZoneEvalMs   = millis();

    // Jalankan Logika Debounce & Hysteresis State Machine (Aturan 1, 2, 3)
    if (rtcCurrentZone == NET_ZONE_UNKNOWN) {
      if (yardRssi >= -85) {
        setZone(NET_ZONE_YARD, "Cold Boot Yard Confirmed");
        rtcYardMissCount      = 0;
        rtcFirstMissEpoch     = 0;
        pendingFirstMissEpoch = 0;
        yardRecoveryCount     = 0;
        rtcYardHitCount       = 0;
        if (WiFi.status() != WL_CONNECTED && wifiConnState == CONN_IDLE) {
          const char* connectSsid = lastSeenYardSsid.length() > 0 ? lastSeenYardSsid.c_str() : wifiYardSsid.c_str();
          startWifiConnectNonBlocking(CONN_CONNECTING_YARD, connectSsid, wifiYardPass.c_str());
        }
        return;
      }
      if (WiFi.status() == WL_CONNECTED && isSsidMatch(WiFi.SSID(), wifiTechSsid)) {
        setZone(NET_ZONE_TECH, "Cold Boot Tech Confirmed");
        rtcYardMissCount      = 0;
        rtcFirstMissEpoch     = 0;
        pendingFirstMissEpoch = 0;
        yardRecoveryCount     = 0;
        rtcYardHitCount       = 0;
        return;
      }
      yardRecoveryCount = 0;
      rtcYardMissCount++;
      if (rtcYardMissCount == 1 || rtcFirstMissEpoch == 0) {
        rtcFirstMissEpoch = scanFinishedEpoch;
      }
      if (techRssi > -90 && WiFi.status() != WL_CONNECTED && wifiConnState == CONN_IDLE) {
        const char* connectSsid = lastSeenTechSsid.length() > 0 ? lastSeenTechSsid.c_str() : wifiTechSsid.c_str();
        startWifiConnectNonBlocking(CONN_CONNECTING_TECH, connectSsid, wifiTechPass.c_str());
      }
      bool exitConfirmed = (rtcYardMissCount >= 3) || (rtcYardMissCount >= 2 && lastKnownSpeed > 0);
      Serial.printf("[ZONE COLD DEBOUNCE] Yard SSID miss #%u/3 (RSSI=%d dBm, speed=%u km/h) -> %s\n",
                    rtcYardMissCount, yardRssi, (unsigned)lastKnownSpeed,
                    exitConfirmed ? "OFFLINE DISAHKAN" : "TAHAN UNKNOWN");
      if (exitConfirmed) {
        pendingFirstMissEpoch = rtcFirstMissEpoch;
        setZone(NET_ZONE_OFFLINE, "Cold Boot Offline Confirmed (3x Miss)");
        rtcFirstMissEpoch = 0;
        rtcYardMissCount  = 0;
        rtcYardHitCount   = 0;
        yardRecoveryCount = 0;
      }
      return;
    }

    if (rtcCurrentZone == NET_ZONE_YARD) {
      if (yardRssi >= -85) {
        // C.1 Anti-Flapping Gerbang:
        // Jika sebelumnya ada miss (rtcYardMissCount > 0), butuh minimal 2 kali scan berturut-turut
        // dengan sinyal gudang kuat (>= -85 dBm) sebelum rtcYardMissCount di-reset ke 0.
        if (rtcYardMissCount > 0) {
          yardRecoveryCount++;
          if (yardRecoveryCount < 2) {
            Serial.printf("[GATE ANTI-FLAP] Yard sinyal terdeteksi lagi (#%u/2). Debounce miss count (%u) dipertahankan.\n",
                          yardRecoveryCount, rtcYardMissCount);
            return;
          }
          Serial.println("[GATE ANTI-FLAP] Pemulihan sinyal gudang stabil (>=2 scan). Reset miss counter.");
        }
        rtcYardMissCount      = 0;
        rtcFirstMissEpoch     = 0;
        pendingFirstMissEpoch = 0;
        yardRecoveryCount     = 0;
        if (WiFi.status() != WL_CONNECTED && wifiConnState == CONN_IDLE) {
          const char* connectSsid = lastSeenYardSsid.length() > 0 ? lastSeenYardSsid.c_str() : wifiYardSsid.c_str();
          startWifiConnectNonBlocking(CONN_CONNECTING_YARD, connectSsid, wifiYardPass.c_str());
        }
        return;
      }

      // ATURAN 2: Debounce Keluar (SSID Gudang absen / < -85 dBm)
      yardRecoveryCount = 0; // Reset recovery count jika terdeteksi miss lagi
      rtcYardMissCount++;
      if (rtcYardMissCount == 1) {
        rtcFirstMissEpoch = scanFinishedEpoch;
      }
      // speed_kmh diambil dari sampel telemetri terbaru (lastKnownSpeed)
      bool exitConfirmed = (rtcYardMissCount >= 3) || (rtcYardMissCount >= 2 && lastKnownSpeed > 0);
      Serial.printf("[ZONE DEBOUNCE] Yard SSID miss #%u/3 (firstMissEpoch=%lu, RSSI=%d dBm, speed=%u km/h) -> %s\n",
                    rtcYardMissCount, (unsigned long)rtcFirstMissEpoch, yardRssi, (unsigned)lastKnownSpeed,
                    exitConfirmed ? "EXIT DISAHKAN (HANDOVER)" : "MENUNGGU DEBOUNCE (TETAP YARD)");

      if (exitConfirmed) {
        uint32_t rawLag = (rtcFirstMissEpoch > 0 && scanFinishedEpoch > rtcFirstMissEpoch) ? (scanFinishedEpoch - rtcFirstMissEpoch) : 0;
        uint8_t estSteps = (rawLag <= 620UL) ? (uint8_t)(rawLag / 20U) : 0;
        if (estSteps > 31) estSteps = 31;

        // B.2: Log pengesahan transisi zona keluar
        Serial.printf("[ZONE TRANSITION] rawLag=%lus steps=%u firstMiss=%lu nowEpoch=%lu\n",
                      (unsigned long)rawLag, (unsigned)estSteps,
                      (unsigned long)rtcFirstMissEpoch, (unsigned long)scanFinishedEpoch);

        // B.1 & B.2: Simpan pendingFirstMissEpoch untuk dihitung tepat saat record pertama zona luar dibuat
        if (pendingFirstMissEpoch > 0) {
          Serial.printf("[ZONE WARN] pendingFirstMissEpoch tertimpa sebelum dipakai! Lama: %lu, Baru: %lu\n",
                        (unsigned long)pendingFirstMissEpoch, (unsigned long)rtcFirstMissEpoch);
        }
        pendingFirstMissEpoch = rtcFirstMissEpoch;

        // A.1: Zona TECH hanya disetel setelah koneksi benar-benar sukses (WL_CONNECTED).
        // Selama proses connect (CONN_CONNECTING_TECH), zona sementara NET_ZONE_OFFLINE.
        setZone(NET_ZONE_OFFLINE, "Handover Exit Yard Disahkan");
        if (techRssi > -90) {
          const char* connectSsid = lastSeenTechSsid.length() > 0 ? lastSeenTechSsid.c_str() : wifiTechSsid.c_str();
          startWifiConnectNonBlocking(CONN_CONNECTING_TECH, connectSsid, wifiTechPass.c_str());
        }

        rtcFirstMissEpoch = 0;
        rtcYardMissCount  = 0;
        rtcYardHitCount   = 0;
        yardRecoveryCount = 0;
      }
      return;
    }

    // rtcCurrentZone != NET_ZONE_YARD (Sedang di luar gudang: TECH_HOTSPOT atau OFFLINE)
    // ATURAN 3: Hysteresis Masuk (Ambang -75 dBm) & Cross-Reset
    if (yardRssi >= -75) {
      rtcYardHitCount++;
      // PRIORITAS ABSOLUT YARD:
      // 1. Jika sedang terhubung ke Hotspot Teknisi (NET_ZONE_TECH):
      //    Begitu sinyal Gudang terdeteksi >= -75 dBm, LANGSUNG eksekusi handover putus dari Hotspot Teknisi
      //    pada Hit #1 tanpa menunggu Hit #2 (Immediate Override), agar mobil yang kembali ke gudang
      //    tidak tertahan di hotspot teknisi yang lupa dimatikan!
      // 2. Jika sinyal gudang sangat kuat (>= -70 dBm): langsung override juga pada Hit #1.
      // 3. Jika baru masuk dari OFFLINE murni dengan sinyal di batas ambang (-75 s/d -71 dBm): butuh Hit >= 2.
      bool immediateYardOverride = (rtcCurrentZone == NET_ZONE_TECH) || (yardRssi >= -70) || (rtcYardHitCount >= 2);
      Serial.printf("[ZONE HYSTERESIS] Yard SSID '%s' hit #%u (RSSI: %d dBm >= -75) -> %s\n",
                    wifiYardSsid.c_str(), rtcYardHitCount, yardRssi,
                    immediateYardOverride ? "OVERRIDE YARD LANGSUNG (PRIORITAS UTAMA)" : "MENUNGGU HIT #2 (STABILISASI GERBANG)");
      if (immediateYardOverride) {
        const char* connectSsid = lastSeenYardSsid.length() > 0 ? lastSeenYardSsid.c_str() : wifiYardSsid.c_str();
        // forceSwitch = true memastikan perangkat langsung melepas Hotspot Teknisi (jika teknisi lupa mematikan hotspot)
        startWifiConnectNonBlocking(CONN_CONNECTING_YARD, connectSsid, wifiYardPass.c_str(), true);
        setZone(NET_ZONE_YARD, "Handover Confirmed to Yard (Priority Override)");
        rtcYardHitCount       = 0;
        rtcYardMissCount      = 0;
        rtcFirstMissEpoch     = 0;
        pendingFirstMissEpoch = 0;
        yardRecoveryCount     = 0;
        return;
      }
    } else {
      rtcYardHitCount = 0;
    }

    if (WiFi.status() == WL_CONNECTED && isSsidMatch(WiFi.SSID(), wifiTechSsid)) {
      setZone(NET_ZONE_TECH, "WiFi Connected to Tech");
    } else if (techRssi > -90) {
      if (WiFi.status() != WL_CONNECTED && wifiConnState == CONN_IDLE) {
        const char* connectSsid = lastSeenTechSsid.length() > 0 ? lastSeenTechSsid.c_str() : wifiTechSsid.c_str();
        startWifiConnectNonBlocking(CONN_CONNECTING_TECH, connectSsid, wifiTechPass.c_str());
      }
      if (WiFi.status() == WL_CONNECTED && isSsidMatch(WiFi.SSID(), wifiTechSsid)) {
        setZone(NET_ZONE_TECH, "Tech Hotspot Active");
      } else {
        setZone(NET_ZONE_OFFLINE, "Connecting to Tech Hotspot");
      }
    } else {
      setZone(NET_ZONE_OFFLINE, "Tech Signal Absent");
    }
  }
}

// A.2: Pemicu Scan HANYA dijalankan segera setelah POST selesai (window terpanjang sebelum POST berikutnya)
void triggerWifiScanIfDue() {
  if (asyncScanRunning) return;

  // 1. Optimasi Tanpa Scan Saat Terhubung ke Gudang (Zero-Scan Yard Hold)
  // Anti-Flapping Gerbang (Task 1.4 C.1):
  // Jika rtcYardMissCount > 0, jangan lewati pemindaian. Pemindaian harus tetap berjalan
  // untuk memverifikasi apakah sinyal gudang pulih stabil (>=2 scan berturut-turut)
  // atau kendaraan memang sedang bergerak keluar melewati gerbang.
  if (WiFi.status() == WL_CONNECTED && isSsidMatch(WiFi.SSID(), wifiYardSsid) && WiFi.RSSI() >= -85) {
    if (rtcYardMissCount == 0) {
      setZone(NET_ZONE_YARD, "Zero-Scan Yard Hold (TriggerScan)");
      rtcYardHitCount   = 0;
      return;
    }
  }

  // 1b. Jangan memindai 14 channel saat jabat tangan DHCP/WiFi.begin sedang berlangsung
  if (WiFi.status() != WL_CONNECTED && wifiConnState != CONN_IDLE) {
    return;
  }

  // 2. Evaluasi interval scan berdasarkan status koneksi, zona, & mesin
  uint32_t evalIntervalMs = 180000UL;
  if (WiFi.status() != WL_CONNECTED) {
    evalIntervalMs = 3000UL; // Scan tiap 3 detik saat offline agar 3x verifikasi POCOF6 selesai rapi tanpa rebutan radio
  } else if (rtcCurrentZone != NET_ZONE_YARD) {
    // Saat terhubung ke Hotspot Teknisi (POCOF5), tetap pindai sinyal Gudang tiap 15 detik walaupun mesin mati
    // sehingga jika mobil kembali ke gudang dan teknisi lupa mematikan hotspot, perangkat langsung balik ke POCOF6.
    evalIntervalMs = 15000UL;
  } else if (prevEngineOnState == 1) {
    if ((millis() - engineStartTimeMs) <= 120000UL) {
      evalIntervalMs = 15000UL;
    } else {
      evalIntervalMs = 60000UL;
    }
  }

  if (rtcCurrentZone != NET_ZONE_UNKNOWN && (millis() - lastZoneEvalMs) < evalIntervalMs) {
    return; // Belum waktunya scan
  }

  // A.2: Tunda scan hanya ketika WiFi terhubung dan sisa waktu menuju POST berikutnya sangat mepet (< 1200ms)
  uint32_t elapsed = millis() - lastPollMs;
  uint32_t remainingMs = (elapsed < pollIntervalMs) ? (pollIntervalMs - elapsed) : 0;
  if (WiFi.status() == WL_CONNECTED && remainingMs < 1200UL) {
    return; // Beri ruang 1.2s agar transmisi HTTP POST tidak tertumpuk pemindaian radio
  }

  // Mulai Pemindaian Latar Belakang Asinkron (180ms/ch saat offline, 120ms/ch saat online mencari yard)
  uint32_t dwellMs = (WiFi.status() != WL_CONNECTED) ? 180UL : 120UL;
  WiFi.scanDelete();
  int16_t startStatus = WiFi.scanNetworks(true, false, false, dwellMs);
  if (startStatus == WIFI_SCAN_RUNNING || startStatus == 0) {
    asyncScanRunning = true;
    asyncScanStartMs = millis();
    Serial.printf("[WIFI SCAN ASYNC] Memulai scan background asinkron (%lums/ch, sisa window=%lums)...\n",
                  (unsigned long)dwellMs, (unsigned long)remainingMs);
  }
}

// ==================== SAMPLING ADC PULSA 40ms & CAN TWAI =====================
void sampleBatteryAndCan(TelemetryItem &pkt) {
  static uint32_t simEngineStartMs = 0;

  // 1. Aktifkan sakelar Q3+Q2 (GPIO 27 = HIGH) selama ADC_GATE_PULSE_MS (40ms, W-04) untuk mengisi kapasitor C1
  digitalWrite(PIN_GATE_ADC, HIGH);
  delay(ADC_GATE_PULSE_MS);
  uint32_t mvSum = 0;
  for (int i = 0; i < 16; i++) {
    mvSum += analogReadMilliVolts(PIN_ADC_BAT);
    delay(1);
  }
  digitalWrite(PIN_GATE_ADC, LOW); // Matikan kembali jalur pembagi tegangan (0 uA drain)
  uint16_t rawMv = (uint16_t)(mvSum / 16);
  if (rawMv >= ADC_RAW_MAX_VALID_MV) {
    Serial.printf("[ADC WARN] rawMv=%umV mendekati batas saturasi 3.3V MP1584. Periksa pembagi tegangan & referensi 3V3!\n",
                  (unsigned)rawMv);
  }

  // 2. Evaluasi tegangan baterai riil vs generator gelombang simulasi awal
  float phase = (millis() % 60000UL) / 60000.0f * TWO_PI;
  if (rawMv > ADC_RAW_MIN_VEHICLE_MV && !benchWaveRequested) {
    pkt.adc_raw_mv = rawMv;
    pkt.v_bat      = (rawMv * cfgAdcSlopeM) + cfgAdcOffsetC;
    pkt.engine_on  = 0; // Ditentukan jujur oleh respons ECU OBD-II nyata saat mode produksi
  } else {
    if (currentWaveMode == WAVE_ALTERNATOR_CHARGE) {
      pkt.v_bat      = 14.12f + 0.14f * sinf(phase * 3.0f);
      pkt.engine_on  = 1;
    } else if (currentWaveMode == WAVE_PARASITIC_DRAIN) {
      pkt.v_bat      = 11.62f + 0.08f * sinf(phase * 2.0f);
      pkt.engine_on  = 0;
    } else {
      pkt.v_bat      = 12.58f + 0.04f * sinf(phase);
      pkt.engine_on  = 0;
    }
    pkt.adc_raw_mv = (uint16_t)((pkt.v_bat - cfgAdcOffsetC) / cfgAdcSlopeM);
  }

  // 3. Nyalakan sakelar P-MOSFET CAN (GPIO 26 = LOW -> X8 = 3.3V)
  digitalWrite(PIN_GATE_CAN, LOW);
  delay(20); // Tunggu kapasitor filter 10uF (U8) di jalur 3V3_CAN stabil

  static bool coldBootProbePending = true;
  static bool coldBootCanOk        = true;
  bool vehiclePlugged     = (rawMv > ADC_RAW_MIN_VEHICLE_MV && !benchWaveRequested);
  bool allowActiveProbe   = !vehiclePlugged || coldBootProbePending || (pkt.v_bat >= 13.0f);

  bool ecuConnected = pollRealEcuObd2(pkt, allowActiveProbe);
  if (ecuConnected) {
    canLoopbackOk        = true;
    coldBootCanOk        = true;
    coldBootProbePending = false;
    if (pkt.rpm > 0) pkt.engine_on = 1;
  } else {
    // Saat unit terpasang di mobil dan ECU standby/kontak OFF, jalankan TX loopback HANYA sekali saat cold boot
    // agar bus CAN Mitsubishi Mirage / ETACS tidak terbangun setiap 5 detik.
    if (!vehiclePlugged || coldBootProbePending) {
      canLoopbackOk        = runCanTransceiverLoopbackTest();
      coldBootCanOk        = canLoopbackOk;
      coldBootProbePending = false;
    } else {
      canLoopbackOk = coldBootCanOk;
    }

    bool allowBenchFallback = (ORION_BENCH_SIM_FALLBACK == 1) || (rawMv <= 400) || benchWaveRequested || simDtcActive;
    if (allowBenchFallback) {
      if (pkt.engine_on == 1) {
        if (simEngineStartMs == 0) simEngineStartMs = millis();
        pkt.rpm          = (rawMv > 400)
                             ? (uint16_t)(1350 + 45 * sinf(phase * 4.0f))
                             : (uint16_t)(1350 + 220 * sinf(phase * 4.0f));
        pkt.speed_kmh    = 0; // Pemanasan mesin stasioner di tempat
        pkt.temp_c       = (uint8_t)(86 + 3 * sinf(phase));
        pkt.iat_c        = (int16_t)(38 + 2 * sinf(phase));
        pkt.map_kpa      = (uint16_t)(34 + 2 * sinf(phase * 2.0f));
        pkt.load_pct     = 21.5f + 1.8f * sinf(phase * 2.0f);
        pkt.tps_pct      = 14.2f + 0.6f * sinf(phase * 3.0f);
        pkt.ign_deg      = 12.5f + 1.2f * sinf(phase * 2.0f);
        pkt.maf_gs       = 3.85f + 0.25f * sinf(phase * 2.0f);
        pkt.fuel_rate_lh = (pkt.maf_gs * 3600.0f) / (14.7f * 740.0f);
        pkt.o2_v         = 0.68f + 0.18f * sinf(phase * 6.0f);
        pkt.stft_pct     = 1.6f + 0.9f * sinf(phase * 4.0f);
        pkt.run_time_s   = ((millis() - simEngineStartMs) / 1000UL) + 12UL;
        pkt.ecu_v        = pkt.v_bat - 0.08f;
      } else {
        simEngineStartMs = 0;
        pkt.rpm          = 0;
        pkt.speed_kmh    = 0;
        pkt.temp_c       = 0;
        pkt.iat_c        = 0;
        pkt.map_kpa      = 0;
        pkt.load_pct     = 0.0f;
        pkt.tps_pct      = 0.0f;
        pkt.ign_deg      = 0.0f;
        pkt.maf_gs       = 0.0f;
        pkt.fuel_rate_lh = 0.0f;
        pkt.o2_v         = 0.0f;
        pkt.stft_pct     = 0.0f;
        pkt.run_time_s   = 0;
        pkt.ecu_v        = 0.0f;
      }

      pkt.fuel_pct    = (pkt.engine_on == 1) ? 74.5f : 0.0f;
      pkt.dist_clr_km = (pkt.engine_on == 1) ? 1420 : 0;
      pkt.mil_on      = simDtcActive ? 1 : 0;
      pkt.dtc_cnt     = simDtcActive ? 1 : 0;
      strncpy(pkt.dtc, simDtcActive ? "P0133" : "NONE", sizeof(pkt.dtc));
      pkt.dtc[sizeof(pkt.dtc) - 1] = '\0';
    } else {
      // Mode Produksi Jujur: sensor ADC nyata aktif, ECU CAN standby/mati -> nol tanpa fabrikasi
      simEngineStartMs = 0;
      pkt.engine_on    = 0;
      pkt.rpm          = 0;
      pkt.speed_kmh    = 0;
      pkt.temp_c       = 0;
      pkt.iat_c        = 0;
      pkt.map_kpa      = 0;
      pkt.load_pct     = 0.0f;
      pkt.tps_pct      = 0.0f;
      pkt.ign_deg      = 0.0f;
      pkt.maf_gs       = 0.0f;
      pkt.fuel_rate_lh = 0.0f;
      pkt.o2_v         = 0.0f;
      pkt.stft_pct     = 0.0f;
      pkt.run_time_s   = 0;
      pkt.ecu_v        = 0.0f;
      pkt.fuel_pct     = 0.0f;
      pkt.dist_clr_km  = 0;
      pkt.mil_on       = 0;
      pkt.dtc_cnt      = 0;
      strncpy(pkt.dtc, "NONE", sizeof(pkt.dtc));
      pkt.dtc[sizeof(pkt.dtc) - 1] = '\0';
    }
  }

  digitalWrite(PIN_GATE_CAN, HIGH); // Matikan kembali daya WCMCU-230 (X8 = 0V)
  bool rawCanOk = canLoopbackOk;

  pkt.crit_alert     = (pkt.v_bat < cfgCritVoltage || simDtcActive || pkt.mil_on == 1) ? 1 : 0;
  pkt.shunt_sleep_ua = (pkt.engine_on == 1) ? 0 : ((currentWaveMode == WAVE_PARASITIC_DRAIN) ? 620 : 410);

  // 4. Urutan Eksplisit: Sampling Selesai -> Evaluasi Zona Jaringan -> Bit-Packing
  uint8_t activeZone  = NET_ZONE_UNKNOWN;
  uint8_t lagSteps20s = 0;
  evaluateNetworkZone(pkt, activeZone, lagSteps20s);

  // Kemas 3 informasi ke dalam byte can_ok sebagai langkah paling akhir:
  pkt.can_ok = packCanZoneAndLag(rawCanOk, activeZone, lagSteps20s);
}

// ==================== PENGIRIMAN HTTP/HTTPS POST & BURST FLUSH ===============
String sanitizeSsidHeader(const String &rawSsid) {
  String clean = "";
  clean.reserve(32);
  for (size_t i = 0; i < rawSsid.length() && clean.length() < 32; i++) {
    char c = rawSsid[i];
    if (c >= 0x20 && c <= 0x7E) {
      clean += c;
    }
  }
  return clean.length() > 0 ? clean : "UNKNOWN";
}

String buildSingleRecordJson(const TelemetryItem &p, uint16_t totalBufRemaining) {
  char buf[1280];
  uint16_t exitLagSec = getRecordExitLagSec(p);
  uint32_t zoneExitEpoch = (exitLagSec > 0 && p.ts_epoch > exitLagSec) ? (p.ts_epoch - exitLagSec) : 0UL;
  uint32_t activeMsVal = (lastCycleActiveMs > 0 && lastCycleActiveMs < 60000UL) ? lastCycleActiveMs : 1840UL;

  snprintf(buf, sizeof(buf),
    "{\"unit_id\":\"%s\",\"seq\":%lu,\"boot\":%lu,\"ts_epoch\":%lu,"
    "\"v_bat\":%.2f,\"adc_raw_mv\":%u,\"rtc_temp_c\":%.2f,"
    "\"shunt_sleep_ua\":%u,\"engine_on\":%s,\"crit_alert\":%s,"
    "\"rpm\":%u,\"temp_c\":%u,\"dtc_cnt\":%u,\"dtc\":\"%s\","
    "\"rssi\":%d,\"sleep_cfg\":\"%s\",\"buffer_used\":%u,"
    "\"can_ok\":%s,\"obd_proto\":\"%s\",\"net_zone\":\"%s\",\"zone_exit_epoch\":%lu,"
    "\"active_ms\":%lu,\"daily_mah\":4.82,"
    "\"speed_kmh\":%u,\"iat_c\":%d,\"map_kpa\":%u,\"load_pct\":%.1f,"
    "\"tps_pct\":%.1f,\"ign_deg\":%.1f,\"maf_gs\":%.2f,\"run_time_s\":%lu,"
    "\"fuel_pct\":%.1f,\"fuel_rate_lh\":%.2f,\"o2_v\":%.2f,\"stft_pct\":%.1f,"
    "\"mil_on\":%u,\"ecu_v\":%.2f,\"dist_clr_km\":%u%s%s%s}",
    UNIT_ID, (unsigned long)p.seq, (unsigned long)p.boot, (unsigned long)p.ts_epoch,
    p.v_bat, p.adc_raw_mv, p.rtc_temp_c,
    p.shunt_sleep_ua, p.engine_on ? "true" : "false", p.crit_alert ? "true" : "false",
    p.rpm, p.temp_c, p.dtc_cnt, p.dtc,
    (int)p.rssi, cfgSleepMode.c_str(), totalBufRemaining,
    getRecordCanOk(p) ? "true" : "false",
    obdProtoToString(rtcLockedObdProto),
    netZoneToString(getRecordNetZone(p)),
    (unsigned long)zoneExitEpoch,
    (unsigned long)activeMsVal,
    p.speed_kmh, (int)p.iat_c, p.map_kpa, p.load_pct,
    p.tps_pct, p.ign_deg, p.maf_gs, (unsigned long)p.run_time_s,
    p.fuel_pct, p.fuel_rate_lh, p.o2_v, p.stft_pct,
    p.mil_on, p.ecu_v, p.dist_clr_km,
    detectedEcuVin[0] != '\0' ? ",\"ecu_vin\":\"" : "",
    detectedEcuVin[0] != '\0' ? detectedEcuVin : "",
    detectedEcuVin[0] != '\0' ? "\"" : ""
  );
  return String(buf);
}

bool postBatchRecords(const TelemetryItem *items, uint8_t count, bool isBurst) {
#if ORION_DEBUG_SERIAL
  if (simZoneOverride == NET_ZONE_OFFLINE) return false;
#endif
  if (simOfflineMode || WiFi.status() != WL_CONNECTED || count == 0) return false;

  HTTPClient http;
  WiFiClientSecure client;
  String urlStr = (cfgApiEndpoint.length() > 0) ? cfgApiEndpoint : String(API_ENDPOINT);
  if (urlStr.startsWith("https://")) {
    client.setInsecure();
    client.setTimeout(6);
    http.begin(client, urlStr.c_str());
  } else {
    http.begin(urlStr.c_str());
  }

  http.setTimeout(urlStr.startsWith("https://") ? 6000 : 3500);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Orion-Node", UNIT_ID);
  if (cfgDeviceToken.length() > 0) http.addHeader("X-Device-Token", cfgDeviceToken);
  if (isBurst) http.addHeader("X-Burst-Sync", "true");
  http.addHeader("X-Sync-SSID", sanitizeSsidHeader(WiFi.SSID()));

  uint16_t totalRemaining = tier1Count + tier2Count;
  String payload;
  if (count == 1) {
    payload = buildSingleRecordJson(items[0], totalRemaining);
  } else {
    payload.reserve((size_t)count * 760U);
    payload = "[";
    for (uint8_t i = 0; i < count; i++) {
      if (i > 0) payload += ",";
      uint16_t remAfterThis = (totalRemaining > (i + 1)) ? (totalRemaining - (i + 1)) : 0;
      payload += buildSingleRecordJson(items[i], remAfterThis);
    }
    payload += "]";
  }

  int httpCode = http.POST(payload);
  if (httpCode >= 200 && httpCode < 300) {
    String resp = http.getString();
    if (resp.indexOf("\"pending_ack\":true") != -1 || resp.indexOf("\"pending_ack\":1") != -1) {
      consolePrintf("[PIGGYBACK ACK] Menerima pembaruan konfigurasi dari Server ORION: %s\n", resp.c_str());
      applyPiggybackAck(resp);
    }
    http.end();
    client.stop();
    return true;
  }
  Serial.printf("[HTTP WARN] POST gagal (kode: %d, err='%s', len=%uB)\n",
                httpCode, http.errorToString(httpCode).c_str(), (unsigned)payload.length());
  http.end();
  client.stop();
  return false;
}

void flushAllOfflineBuffers() {
  if (simOfflineMode || WiFi.status() != WL_CONNECTED) return;

  TelemetryItem batch[FLUSH_BATCH_SIZE];
  if (tier2Count > 0) {
    uint8_t n = readOldestBatchFromLittleFS(batch, FLUSH_BATCH_SIZE);
    if (n > 0) {
      consolePrintf("[BURST SYNC] Mengirim %u rekaman dari Tier-2 LittleFS Flash (X-Sync-SSID: %s)...\n",
                    n, sanitizeSsidHeader(WiFi.SSID()).c_str());
      if (postBatchRecords(batch, n, true)) {
        commitFlushedLittleFSBatch(n);
        consolePrintf("[BURST SYNC OK] Batch Tier-2 (%u rekaman) terkirim! Sisa Tier-2: %u | Tier-1: %u\n",
                      n, (unsigned)tier2Count, (unsigned)tier1Count);
      }
    }
    return; // Maksimal 1 batch TLS per siklus agar tidak menumpuk di radio Wi-Fi
  }

  if (tier1Count > 0) {
    uint8_t n = (tier1Count > FLUSH_BATCH_SIZE) ? FLUSH_BATCH_SIZE : tier1Count;
    consolePrintf("[BURST SYNC] Mengirim %u rekaman dari Tier-1 RTC SRAM (X-Sync-SSID: %s)...\n",
                  n, sanitizeSsidHeader(WiFi.SSID()).c_str());
    if (postBatchRecords(tier1RtcBuf, n, true)) {
      if (tier1Count > n) {
        memmove(&tier1RtcBuf[0], &tier1RtcBuf[n], (size_t)(tier1Count - n) * sizeof(TelemetryItem));
      }
      tier1Count -= n;
      updateTier1Crc();
      if (tier1Count == 0) {
        consolePrintln("[BURST SYNC OK] Seluruh antrean Tier-1 & Tier-2 berhasil dikuras (0 tersisa)!");
      } else {
        consolePrintf("[BURST SYNC OK] Batch Tier-1 (%u rekaman) terkirim! Sisa antrean Tier-1: %u\n",
                      n, (unsigned)tier1Count);
      }
    }
  }
}

// =============================== SETUP & LOOP ================================
void printOrionBanner() {
  Serial.println("\n======================================================================");
  Serial.println("  ORION - Onboard Reporting for Inventory & Operational Notifications");
  Serial.printf("  Hardware Architecture : PCB v%d.0 (ESP32 + DS3231SN + WCMCU-230)\n", ORION_PCB_VERSION);
  Serial.println("  Storage Architecture  : Tier-1 (20 RTC SRAM) + Tier-2 (2000 LittleFS)");
  Serial.println("  Network Architecture  : 4-State Network Zone (Dual-SSID Presence Handover)");
  Serial.println("======================================================================");
  Serial.println("Perintah Interaktif Serial Monitor:");
  Serial.println("  [w] Mode Alternator Charging (14.1V, 1400 RPM)");
  Serial.println("  [v] Mode Critical Battery Drain (11.6V)");
  Serial.println("  [n] Mode Normal Standby (12.6V)");
  Serial.println("  [d] Toggle Injeksi Kode Gangguan OBD-II DTC (P0133)");
  Serial.println("  [o] Toggle Simulasi Putus Koneksi WiFi (Offline Mode)");
  Serial.println("  [b] Suntikkan 20 Paket Offline Sekaligus (Uji Spillover LittleFS)");
  Serial.println("  [s] Cetak Status Buffer Tier-1/Tier-2 & Kalibrasi NVS Aktif");
  Serial.println("  [r] Reset Parameter Kalibrasi NVS ke Default PCB");
  Serial.println("  [h] Audit Hardware Bench (ADC OFF/ON, DS3231, CAN Loopback -> JSON)");
  Serial.println("  [j] Cetak Snapshot Status & Konfigurasi Lengkap (-> JSON)");
#if ORION_DEBUG_SERIAL
  Serial.println("  [t] Siklus Uji Simulasi Zona (YARD -> TECH_HOTSPOT -> OFFLINE -> AUTO/BURST)");
  Serial.println("  [m] Paksa Evaluasi Scan Jaringan WiFi Segera (Bypass Timer 15/30/60/180s)");
  Serial.println("  [p] Uji Koneksi Langsung ke Hotspot Teknisi (10 Detik)");
  Serial.println("  [z] Reset State Machine Zona Jaringan ke UNKNOWN");
#endif
  Serial.println("======================================================================\n");
}

void setup() {
  Serial.begin(115200);
  delay(300);

  // Pastikan kedua saklar daya mati saat inisialisasi awal
  pinMode(PIN_GATE_CAN, OUTPUT);
  digitalWrite(PIN_GATE_CAN, HIGH); // Active-LOW: HIGH = OFF (X8 = 0V)

  pinMode(PIN_GATE_ADC, OUTPUT);
  digitalWrite(PIN_GATE_ADC, LOW);  // Active-HIGH: LOW = OFF (X6 = 0V)

  pinMode(PIN_RTC_IRQ, INPUT_PULLUP);
  analogReadResolution(12);
  analogSetPinAttenuation(PIN_ADC_BAT, ADC_11db);

  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  nvsStore.begin("orion_nvm", false);
  initAndLoadNvsState();
  initTier2LittleFS();

  printOrionBanner();

  WiFi.mode(WIFI_STA);
  wifi_country_t country = { "ID", 1, 14, 20, WIFI_COUNTRY_POLICY_AUTO };
  esp_wifi_set_country(&country);
  WiFi.setSleep(false); // Nonaktifkan modem sleep agar latensi HTTP POST rendah & stabil
  WiFi.setAutoReconnect(false); // Kelola rekoneksi secara terpusat agar tidak mengunci radio scan

  // Inisialisasi NTP SNTP client untuk sinkronisasi waktu epoch akurat saat terhubung internet
  configTime(0, 0, "pool.ntp.org", "time.google.com");

  // Daftarkan event handler untuk diagnosa WiFi mendalam
  WiFi.onEvent([](WiFiEvent_t event, WiFiEventInfo_t info) {
    if (event == ARDUINO_EVENT_WIFI_STA_START) {
      Serial.println("[WIFI EVENT] Radio Station siap");
    } else if (event == ARDUINO_EVENT_WIFI_STA_CONNECTED) {
      Serial.printf("[WIFI EVENT] Terhubung fisik ke SSID: '%s' (Channel: %d)\n",
                    WiFi.SSID().c_str(), (int)WiFi.channel());
    } else if (event == ARDUINO_EVENT_WIFI_STA_GOT_IP) {
      Serial.printf("[WIFI EVENT] Mendapatkan IP: %s (Gateway: %s, DNS: %s)\n",
                    WiFi.localIP().toString().c_str(), WiFi.gatewayIP().toString().c_str(),
                    WiFi.dnsIP(0).toString().c_str());
      // Tetapkan DNS publik 8.8.8.8 sebagai sekunder jika DNS resolver internal hotspot bermasalah
      ip_addr_t fallbackDns;
      IP_ADDR4(&fallbackDns, 8, 8, 8, 8);
      dns_setserver(1, &fallbackDns);
    } else if (event == ARDUINO_EVENT_WIFI_STA_DISCONNECTED) {
      uint8_t reason = info.wifi_sta_disconnected.reason;
      Serial.printf("[WIFI EVENT] Terputus / Gagal! Kode: %u (%s)\n",
                    reason, WiFi.disconnectReasonName((wifi_err_reason_t)reason));
      if (reason == WIFI_REASON_NO_AP_FOUND) {
        Serial.println("  -> [SARAN] SSID tidak ditemukan. Pastikan hotspot HP aktif & menggunakan pita 2.4 GHz!");
      } else if (reason == WIFI_REASON_AUTH_FAIL) {
        Serial.println("  -> [SARAN] Password hotspot salah!");
      } else if (reason == WIFI_REASON_HANDSHAKE_TIMEOUT || reason == WIFI_REASON_AUTH_EXPIRE) {
        Serial.println("  -> [SARAN] Masalah WPA3/PMF! Di HP, ganti Security hotspot ke 'WPA2-Personal' dan matikan 'Wi-Fi 6 hotspot'.");
      }
    }
  });

  // Cold Boot Sequence untuk penentuan awal zona jaringan:
  if (rtcCurrentZone == NET_ZONE_UNKNOWN) {
    Serial.println("[WIFI COLD BOOT] Scanning jaringan untuk deteksi kehadiran SSID Gudang...");
    WiFi.disconnect(false, true);
    delay(100);
    uint32_t tScan0 = millis();
    int nNetworks = WiFi.scanNetworks(false, false, false, 120);
    if (nNetworks < 0) {
      delay(50);
      nNetworks = WiFi.scanNetworks(false, false, false, 150);
    }
    uint32_t scanDur = millis() - tScan0;
    Serial.printf("[WIFI COLD BOOT] Scan selesai dalam %lu ms. Ditemukan %d Access Point:\n", (unsigned long)scanDur, nNetworks);
    int16_t yardRssi = -127;
    int16_t techRssi = -127;
    for (int i = 0; i < nNetworks; i++) {
      String s = WiFi.SSID(i);
      int32_t r = WiFi.RSSI(i);
      uint8_t ch = WiFi.channel(i);
      bool mYard = isSsidMatch(s, wifiYardSsid);
      bool mTech = isSsidMatch(s, wifiTechSsid);
      Serial.printf("  [%d] '%s' (%d dBm, Ch:%d)%s%s\n",
                    i + 1, s.c_str(), (int)r, (int)ch,
                    mYard ? " <-- YARD MATCH" : "",
                    mTech ? " <-- TECH MATCH" : "");
      if (mYard && r > yardRssi) {
        yardRssi = (int16_t)r;
        lastSeenYardSsid = s;
      }
      if (mTech && r > techRssi) {
        techRssi = (int16_t)r;
        lastSeenTechSsid = s;
      }
    }
    Serial.printf("  -> Evaluasi Gudang  ('%s'): %s (%d dBm)\n",
                  wifiYardSsid.c_str(), (yardRssi >= -85) ? "TERDETEKSI" : "ABSEN/LEMAH", yardRssi);
    Serial.printf("  -> Evaluasi Teknisi ('%s'): %s (%d dBm)\n",
                  wifiTechSsid.c_str(), (techRssi > -90) ? "TERDETEKSI" : "ABSEN/LEMAH", techRssi);
    if (techRssi <= -90) {
      Serial.printf("  [PETUNJUK] Hotspot '%s' tidak terlihat. Pastikan Hotspot disetel ke pita 2.4 GHz di HP!\n", wifiTechSsid.c_str());
    }
    WiFi.scanDelete();

    if (yardRssi >= -85) {
      setZone(NET_ZONE_YARD, "Cold Boot Yard Detected");
      rtcYardMissCount  = 0;
      rtcYardHitCount   = 0;
      rtcFirstMissEpoch     = 0;
      pendingFirstMissEpoch = 0;
      yardRecoveryCount     = 0;
      const char* connectSsid = lastSeenYardSsid.length() > 0 ? lastSeenYardSsid.c_str() : wifiYardSsid.c_str();
      Serial.printf("[WIFI COLD BOOT] SSID Gudang '%s' terdeteksi (%d dBm >= -85) -> NET_ZONE_YARD\n",
                    connectSsid, yardRssi);
      WiFi.disconnect(false, true);
      delay(50);
      WiFi.begin(connectSsid, wifiYardPass.c_str());
    } else {
      Serial.printf("[WIFI COLD BOOT] SSID Gudang absen (%d dBm < -85). Mencoba Hotspot Teknisi '%s'...\n", yardRssi, wifiTechSsid.c_str());
      if (techRssi > -90) {
        const char* connectSsid = lastSeenTechSsid.length() > 0 ? lastSeenTechSsid.c_str() : wifiTechSsid.c_str();
        WiFi.disconnect(false, true);
        delay(50);
        WiFi.begin(connectSsid, wifiTechPass.c_str());
        uint32_t t0 = millis();
        while (WiFi.status() != WL_CONNECTED && (millis() - t0) < 10000) {
          delay(250);
          Serial.print(".");
        }
        Serial.println("");
      }
      if (WiFi.status() == WL_CONNECTED && isSsidMatch(WiFi.SSID(), wifiTechSsid)) {
        setZone(NET_ZONE_TECH, "Cold Boot Tech Connected");
        Serial.printf("[WIFI COLD BOOT] Terhubung ke Hotspot Teknisi '%s' -> NET_ZONE_TECH\n", WiFi.SSID().c_str());
      } else {
        // Jangan langsung set OFFLINE pada 1x scan cold boot agar reset tidak memicu EXIT_YARD palsu 5 detik.
        rtcCurrentZone    = NET_ZONE_UNKNOWN;
        rtcYardMissCount  = 1;
        rtcFirstMissEpoch = 0;
        Serial.println("[WIFI COLD BOOT] SSID Gudang absen pada scan #1 -> tahan UNKNOWN sampai 3x miss terverifikasi");
      }
    }
  } else if (rtcCurrentZone == NET_ZONE_YARD) {
    const char* connectSsid = lastSeenYardSsid.length() > 0 ? lastSeenYardSsid.c_str() : wifiYardSsid.c_str();
    WiFi.disconnect(false, true);
    delay(50);
    WiFi.begin(connectSsid, wifiYardPass.c_str());
  } else if (rtcCurrentZone == NET_ZONE_TECH) {
    const char* connectSsid = lastSeenTechSsid.length() > 0 ? lastSeenTechSsid.c_str() : wifiTechSsid.c_str();
    WiFi.disconnect(false, true);
    delay(50);
    WiFi.begin(connectSsid, wifiTechPass.c_str());
  }

  uint32_t t0 = millis();
  while (WiFi.status() != WL_CONNECTED && (millis() - t0) < 6000) {
    delay(300);
    Serial.print(".");
  }
  Serial.println(WiFi.status() == WL_CONNECTED ? " TERHUBUNG!" : " OFFLINE (Mode Antrean Aktif)");
  lastWifiRetryMs = millis();
}

void processConsoleCommand(char c) {
  if (c == 'w') {
    currentWaveMode = WAVE_ALTERNATOR_CHARGE;
    benchWaveRequested = true;
    lastPollMs = 0;
    consolePrintln("[MODE] Alternator Charging (14.1V)");
  } else if (c == 'v') {
    currentWaveMode = WAVE_PARASITIC_DRAIN;
    benchWaveRequested = true;
    lastPollMs = 0;
    consolePrintln("[MODE] Critical Battery Drain (11.6V)");
  } else if (c == 'n') {
    currentWaveMode = WAVE_IDLE_STANDBY;
    benchWaveRequested = false;
    lastPollMs = 0;
    consolePrintln("[MODE] Standby Normal (Produksi / Auto Sensor)");
  } else if (c == 'd') {
    simDtcActive = !simDtcActive;
    lastPollMs = 0;
    consolePrintf("[DTC] Simulasi P0133: %s\n", simDtcActive ? "AKTIF" : "BERSIH");
  } else if (c == 'o') {
    simOfflineMode = !simOfflineMode;
    consolePrintf("[NET] Simulasi Offline: %s\n", simOfflineMode ? "ON (Simpan ke Buffer)" : "OFF (Online Flush)");
  } else if (c == 'b') {
    consolePrintln("[TEST] Menyuntikkan 20 paket ke antrean offline...");
    for (int i = 0; i < 20; i++) {
      TelemetryItem item;
      memset(&item, 0, sizeof(item));
      item.seq  = nextMonotonicSeq();
      item.boot = rtcBootCount;

      uint32_t ep;
      float tc;
      rtcHardwareOk   = probeAndReadDS3231(ep, tc);
      item.ts_epoch   = ep;
      item.rtc_temp_c = tc;

      sampleBatteryAndCan(item);
      item.rssi = -70;
      enqueueOfflineRecord(item);
    }
  }
#if ORION_DEBUG_SERIAL
  else if (c == 't') {
    lastPollMs = 0; // Picu live poll segera
    if (simZoneOverride == -1) {
      simZoneOverride = NET_ZONE_YARD;
      simTransitionLagPending = 0;
      consolePrintln("[TEST SIM] Zone forced: NET_ZONE_YARD (1)");
    } else if (simZoneOverride == NET_ZONE_YARD) {
      simZoneOverride = NET_ZONE_TECH;
      simTransitionLagPending = 2; // Simulasikan lag 2 step (40 detik) pada paket pertama transisi keluar
      consolePrintln("[TEST SIM] Zone forced: NET_ZONE_TECH (2) | lagSteps20s=2 (40s exit lag)");
    } else if (simZoneOverride == NET_ZONE_TECH) {
      simZoneOverride = NET_ZONE_OFFLINE;
      simTransitionLagPending = 0;
      consolePrintln("[TEST SIM] Zone forced: NET_ZONE_OFFLINE (3) | Enqueue to buffer");
    } else {
      simZoneOverride = -1;
      simTransitionLagPending = 0;
      consolePrintln("[TEST SIM] Zone forced: RESET to AUTO/YARD (-1) | Triggering Burst Sync...");
      flushAllOfflineBuffers();
    }
  } else if (c == 'm') {
    lastZoneEvalMs = 0; // Paksa scan jaringan alami segera
    triggerWifiScanIfDue();
    consolePrintln("[MANUAL SCAN] Memicu evaluasi scan jaringan alami segera (bypass timer)...");
  } else if (c == 'p') {
    consolePrintln("\n[TEST DIRECT] Menguji koneksi langsung ke Hotspot Teknisi...");
    consolePrintf("  SSID Target: '%s'\n", wifiTechSsid.c_str());
    WiFi.disconnect(false, true);
    delay(200);
    WiFi.begin(wifiTechSsid.c_str(), wifiTechPass.c_str());
    uint32_t t0 = millis();
    while (WiFi.status() != WL_CONNECTED && (millis() - t0) < 10000) {
      delay(250);
      Serial.print(".");
    }
    Serial.println("");
    if (WiFi.status() == WL_CONNECTED) {
      setZone(NET_ZONE_TECH, "Direct Tech Test Connected");
      consolePrintf("[TEST DIRECT] BERHASIL TERHUBUNG! IP: %s (Zone diset ke NET_ZONE_TECH)\n\n", WiFi.localIP().toString().c_str());
    } else {
      consolePrintln("[TEST DIRECT] GAGAL terhubung ke Hotspot Teknisi! Amati alasan [WIFI EVENT].\n");
    }
  } else if (c == 'z') {
    setZone(NET_ZONE_UNKNOWN, "Manual Reset via Console Command");
    rtcYardMissCount  = 0;
    rtcYardHitCount   = 0;
    rtcFirstMissEpoch     = 0;
    pendingFirstMissEpoch = 0;
    yardRecoveryCount     = 0;
    lastZoneEvalMs    = 0;
    lastPollMs        = 0;
    consolePrintln("[ZONE] State machine zona di-reset ke UNKNOWN. Evaluasi scan segera dipicu!");
  }
#endif
  else if (c == 's') {
    consolePrintf("[STATUS] FW v%s | PCB v%d | API=%s | device_token_set=%s\n",
      ORION_FW_VERSION, ORION_PCB_VERSION,
      (cfgApiEndpoint.length() > 0 ? cfgApiEndpoint.c_str() : API_ENDPOINT),
      (cfgDeviceToken.length() > 0 ? "true" : "false"));
    consolePrintf("[STATUS] Boot: %lu | Seq: %lu | Zone: %s (RTC=%u, Miss=%u, Hit=%u, 1stMiss=%lu) | OBD Proto=%s | Tier-1 RTC: %u/20 | Tier-2 LittleFS: %u/%u | Total Antrean: %u\n",
                  (unsigned long)rtcBootCount, (unsigned long)rtcSeqCounter,
                  netZoneToString(rtcCurrentZone), rtcCurrentZone, rtcYardMissCount, rtcYardHitCount, (unsigned long)rtcFirstMissEpoch,
                  obdProtoToString(rtcLockedObdProto),
                  tier1Count, tier2Count, TIER2_MAX_RECORDS, (uint16_t)(tier1Count + tier2Count));
    consolePrintf("[WIFI CFG] Yard SSID='%s' | Tech SSID='%s'\n",
                  wifiYardSsid.c_str(), wifiTechSsid.c_str());
    consolePrintf("[NVS CFG] Slope=%.6f | Offset=%.4f | CritV=%.2fV | Sleep=%s | DeepSleep=%s\n",
                  cfgAdcSlopeM, cfgAdcOffsetC, cfgCritVoltage, cfgSleepMode.c_str(),
                  cfgDeepSleepEnabled ? "ON" : "OFF");
  } else if (c == 'r') {
    cfgAdcSlopeM        = DEFAULT_SLOPE_M;
    cfgAdcOffsetC       = DEFAULT_OFFSET_C;
    cfgCritVoltage      = 11.80f;
    cfgSleepMode        = "6 Hours";
    cfgDeepSleepEnabled = false;
    nvsStore.putFloat("cfg_slope",  cfgAdcSlopeM);
    nvsStore.putFloat("cfg_offset", cfgAdcOffsetC);
    nvsStore.putFloat("cfg_critv",  cfgCritVoltage);
    nvsStore.putString("cfg_sleep", cfgSleepMode);
    nvsStore.putBool("cfg_dsleep",  cfgDeepSleepEnabled);
    consolePrintf("[NVS RESET] Konfigurasi dikembalikan ke default PCB v%d.0 -> Slope=%.6f | Offset=%.4f | CritV=%.2fV | Sleep=%s | DeepSleep=%s\n",
                  ORION_PCB_VERSION, cfgAdcSlopeM, cfgAdcOffsetC, cfgCritVoltage, cfgSleepMode.c_str(),
                  cfgDeepSleepEnabled ? "ON" : "OFF");
  } else if (c == 'h') {
    // Audit Hardware Bench: ADC OFF, ADC ON (40ms pulse), DS3231, CAN Loopback
    digitalWrite(PIN_GATE_ADC, LOW);
    delay(5);
    uint32_t offSum = 0;
    for (int i = 0; i < 8; i++) {
      offSum += analogReadMilliVolts(PIN_ADC_BAT);
      delay(1);
    }
    uint16_t adcOffMv = (uint16_t)(offSum / 8);

    digitalWrite(PIN_GATE_ADC, HIGH);
    delay(ADC_GATE_PULSE_MS);
    uint32_t onSum = 0;
    for (int i = 0; i < 16; i++) {
      onSum += analogReadMilliVolts(PIN_ADC_BAT);
      delay(1);
    }
    digitalWrite(PIN_GATE_ADC, LOW);
    uint16_t adcOnMv = (uint16_t)(onSum / 16);
    float vBatCalc = (adcOnMv * cfgAdcSlopeM) + cfgAdcOffsetC;

    uint32_t ep = 0;
    float tc = 0.0f;
    bool rtcOk = probeAndReadDS3231(ep, tc);
    rtcHardwareOk = rtcOk;

    digitalWrite(PIN_GATE_CAN, LOW);
    delay(20);
    bool canLoopbackOk = runCanTransceiverLoopbackTest();
    digitalWrite(PIN_GATE_CAN, HIGH);

    consolePrintf(
      "ORION_HW_AUDIT:{\"fw_ver\":\"%s\",\"pcb_ver\":%d,\"adc_off_mv\":%u,\"adc_on_mv\":%u,"
      "\"v_bat_calc\":%.3f,\"rtc_ok\":%s,\"rtc_epoch\":%lu,\"rtc_temp_c\":%.2f,"
      "\"can_loopback_ok\":%s,\"littlefs_ok\":%s,\"free_heap\":%lu}\n",
      ORION_FW_VERSION, ORION_PCB_VERSION,
      (unsigned)adcOffMv, (unsigned)adcOnMv, vBatCalc,
      rtcOk ? "true" : "false", (unsigned long)ep, tc,
      canLoopbackOk ? "true" : "false",
      littleFsReady ? "true" : "false",
      (unsigned long)ESP.getFreeHeap()
    );
  } else if (c == 'j') {
    bool wifiConn = (WiFi.status() == WL_CONNECTED);
    String curSsid = wifiConn ? sanitizeSsidHeader(WiFi.SSID()) : String("");
    String curIp = wifiConn ? WiFi.localIP().toString() : String("0.0.0.0");
    int curRssi = wifiConn ? (int)WiFi.RSSI() : -127;
    uint32_t activeMsVal = (lastCycleActiveMs > 0 && lastCycleActiveMs < 60000UL) ? lastCycleActiveMs : 0UL;

    consolePrintf(
      "ORION_STATUS_JSON:{\"unit_id\":\"%s\",\"fw_ver\":\"%s\",\"pcb_ver\":%d,"
      "\"boot\":%lu,\"seq\":%lu,\"cal_slope\":%.6f,\"cal_offset\":%.4f,"
      "\"crit_v\":%.2f,\"sleep_cfg\":\"%s\",\"deep_sleep_enabled\":%s,\"wifi_connected\":%s,"
      "\"ssid\":\"%s\",\"ip\":\"%s\",\"rssi\":%d,\"net_zone\":\"%s\","
      "\"obd_proto\":\"%s\",\"tier1_cnt\":%u,\"tier2_cnt\":%u,"
      "\"device_token_set\":%s,\"api_url\":\"%s\","
      "\"active_ms\":%lu,\"free_heap\":%lu}\n",
      UNIT_ID, ORION_FW_VERSION, ORION_PCB_VERSION,
      (unsigned long)rtcBootCount, (unsigned long)rtcSeqCounter,
      cfgAdcSlopeM, cfgAdcOffsetC, cfgCritVoltage, cfgSleepMode.c_str(),
      cfgDeepSleepEnabled ? "true" : "false",
      wifiConn ? "true" : "false",
      curSsid.c_str(), curIp.c_str(), curRssi,
      netZoneToString(rtcCurrentZone),
      obdProtoToString(rtcLockedObdProto),
      (unsigned)tier1Count, (unsigned)tier2Count,
      (cfgDeviceToken.length() > 0 ? "true" : "false"),
      (cfgApiEndpoint.length() > 0 ? cfgApiEndpoint.c_str() : API_ENDPOINT),
      (unsigned long)activeMsVal, (unsigned long)ESP.getFreeHeap()
    );
  }
}

void processProvisionLine(const String &rawLine) {
  String line = rawLine;
  line.trim();
  if (line.length() == 0) return;

  if (line.startsWith("SET_TOKEN:")) {
    String tok = line.substring(10);
    tok.trim();
    if (tok.length() >= 8 && tok.length() <= 160) {
      cfgDeviceToken = tok;
      nvsStore.putString("dev_token", cfgDeviceToken);
      consolePrintln("[NVS PROVISION] device_token_set=true (tersimpan, nilai disembunyikan)");
    } else {
      consolePrintln("[NVS PROVISION] ERR: panjang token tidak valid");
    }
    return;
  }
  if (line == "CLEAR_TOKEN") {
    cfgDeviceToken = "";
    nvsStore.remove("dev_token");
    consolePrintln("[NVS PROVISION] device_token_set=false (token dihapus)");
    return;
  }
  if (line.startsWith("SET_API:")) {
    String url = line.substring(8);
    url.trim();
    if ((url.startsWith("http://") || url.startsWith("https://")) && url.length() <= 200) {
      cfgApiEndpoint = url;
      nvsStore.putString("api_url", cfgApiEndpoint);
      consolePrintf("[NVS PROVISION] api_url diperbarui: %s\n", cfgApiEndpoint.c_str());
    } else {
      consolePrintln("[NVS PROVISION] ERR: URL API harus diawali http:// atau https://");
    }
    return;
  }
  if (line == "RESET_API") {
    cfgApiEndpoint = API_ENDPOINT;
    nvsStore.remove("api_url");
    consolePrintf("[NVS PROVISION] api_url direset ke default: %s\n", cfgApiEndpoint.c_str());
    return;
  }
#if ORION_OTA_ENABLED
  if (line.startsWith("SET_OTA_PASS:")) {
    String pass = line.substring(13);
    pass.trim();
    if (pass.length() >= 8 && pass.length() <= 64) {
      cfgOtaPassword = pass;
      nvsStore.putString("ota_pass", cfgOtaPassword);
      otaStarted = false;
      consolePrintln("[NVS PROVISION] ota_pass_set=true (tersimpan, nilai disembunyikan)");
    } else {
      consolePrintln("[NVS PROVISION] ERR: panjang password OTA minimal 8 karakter");
    }
    return;
  }
  if (line == "CLEAR_OTA_PASS") {
    cfgOtaPassword = "";
    nvsStore.remove("ota_pass");
    otaStarted = false;
    consolePrintln("[NVS PROVISION] ota_pass_set=false (password OTA dihapus)");
    return;
  }
#endif

  for (size_t i = 0; i < line.length(); i++) {
    char ch = line.charAt(i);
    if (ch == ' ' || ch == '\t' || ch == '\r' || ch == '\n') continue;
    processConsoleCommand((char)tolower((unsigned char)ch));
  }
}

void handleSerialCommands() {
  static String serialLineBuf = "";
  while (Serial.available()) {
    int raw = Serial.read();
    if (raw < 0) break;
    char ch = (char)raw;
    if (ch == '\r') continue;
    if (ch == '\n') {
      if (serialLineBuf.length() > 0) {
        processProvisionLine(serialLineBuf);
        serialLineBuf = "";
      }
      continue;
    }
    if (serialLineBuf.length() < 240) {
      serialLineBuf += ch;
    }
  }
  // Dukung pengiriman karakter tunggal tanpa newline untuk perintah audit interaktif
  if (serialLineBuf.length() == 1 && !Serial.available()) {
    char single = serialLineBuf.charAt(0);
    if (single != 'S' && single != 'C' && single != 'R') {
      serialLineBuf = "";
      if (single != ' ' && single != '\t') {
        processConsoleCommand((char)tolower((unsigned char)single));
      }
    }
  }
}

void handleWifiConsole() {
#if ORION_WIFI_DEBUG_CONSOLE
  if (WiFi.status() != WL_CONNECTED) {
    if (wifiConsoleClient) {
      wifiConsoleClient.stop();
    }
    return;
  }

  if (!wifiConsoleServerStarted) {
    wifiConsoleServer.begin();
    wifiConsoleServer.setNoDelay(true);
    wifiConsoleServerStarted = true;
  }

  if (wifiConsoleServer.hasClient()) {
    WiFiClient incoming = wifiConsoleServer.accept();
    if (incoming) {
      if (wifiConsoleClient && wifiConsoleClient.connected()) {
        wifiConsoleClient.stop();
      }
      wifiConsoleClient = incoming;
      wifiConsoleClient.setNoDelay(true);
      wifiConsoleClient.println("[ORION WIFI CONSOLE CONNECTED]");
      Serial.printf("[WIFI CONSOLE] Klien TCP terhubung dari %s\n",
                    wifiConsoleClient.remoteIP().toString().c_str());
    }
  }

  if (wifiConsoleClient && wifiConsoleClient.connected()) {
    while (wifiConsoleClient.available()) {
      int raw = wifiConsoleClient.read();
      if (raw < 0) break;
      char ch = (char)raw;
      if (ch == '\r' || ch == '\n' || ch == ' ' || ch == '\t') continue;
      processConsoleCommand((char)tolower((unsigned char)ch));
    }
  } else {
    if (wifiConsoleClient) {
      wifiConsoleClient.stop();
    }
    if (millis() - lastWifiBeaconMs >= 3000UL) {
      lastWifiBeaconMs = millis();
      String cleanSsid = sanitizeSsidHeader(WiFi.SSID());
      String ipStr = WiFi.localIP().toString();
      char beaconBuf[256];
      snprintf(
        beaconBuf, sizeof(beaconBuf),
        "ORION_BEACON:{\"unit_id\":\"%s\",\"ip\":\"%s\",\"port\":%d,\"ssid\":\"%s\",\"rssi\":%d}\n",
        UNIT_ID, ipStr.c_str(), WIFI_CONSOLE_PORT, cleanSsid.c_str(), (int)WiFi.RSSI()
      );
      wifiBeaconUdp.beginPacket(IPAddress(255, 255, 255, 255), WIFI_BEACON_PORT);
      wifiBeaconUdp.write((const uint8_t*)beaconBuf, strlen(beaconBuf));
      wifiBeaconUdp.endPacket();
    }
  }
#endif
}

void handleOtaUpdates() {
#if ORION_OTA_ENABLED
  if (WiFi.status() != WL_CONNECTED ||
      rtcCurrentZone != NET_ZONE_TECH ||
      !isSsidMatch(WiFi.SSID(), wifiTechSsid) ||
      cfgOtaPassword.length() < 8) {
    return;
  }
  if (!otaStarted) {
    ArduinoOTA.setHostname(UNIT_ID);
    ArduinoOTA.setPassword(cfgOtaPassword.c_str());
    ArduinoOTA.onStart([]() {
      digitalWrite(PIN_GATE_CAN, HIGH);
      digitalWrite(PIN_GATE_ADC, LOW);
      Serial.println("[OTA] Memulai pembaruan firmware...");
    });
    ArduinoOTA.onEnd([]() {
      Serial.println("[OTA] Pembaruan firmware selesai.");
    });
    ArduinoOTA.onError([](ota_error_t err) {
      Serial.printf("[OTA ERR] Kode: %u\n", (unsigned)err);
    });
    ArduinoOTA.begin();
    otaStarted = true;
    Serial.printf("[OTA] Siap pada hostname '%s'\n", UNIT_ID);
  }
  ArduinoOTA.handle();
#endif
}

void loop() {
  handleSerialCommands();
  handleWifiConsole();
  handleOtaUpdates();

  // B.2: Sinkronisasi waktu RTC DS3231 dengan NTP jika terhubung WiFi & ada selisih > 5 detik
  checkNtpRtcSync();

  // B.1: State Machine Rekoneksi WiFi Asinkron (Non-Blocking, Timeout 10s)
  updateWifiAsyncConnect();

  // A.1: Pemeriksaan & pengelolaan pemindaian Wi-Fi background asinkron (non-blocking)
  updateAsyncWifiScan();

  // Auto-Reconnect WiFi Periodik setiap 15 detik jika belum terhubung & tidak sedang scanning
  if (!simOfflineMode && WiFi.status() != WL_CONNECTED && wifiConnState == CONN_IDLE && !asyncScanRunning && (millis() - lastWifiRetryMs >= WIFI_RETRY_MS)) {
    lastWifiRetryMs = millis();
    if (rtcCurrentZone == NET_ZONE_TECH) {
      Serial.println("[WIFI] Mencoba menyambung ulang ke Hotspot Teknisi...");
      const char* connectSsid = lastSeenTechSsid.length() > 0 ? lastSeenTechSsid.c_str() : wifiTechSsid.c_str();
      startWifiConnectNonBlocking(CONN_CONNECTING_TECH, connectSsid, wifiTechPass.c_str());
    } else {
      // YARD / OFFLINE / UNKNOWN: pindai AP terlebih dahulu agar prioritas POCOF6 terverifikasi 3x sebelum switch ke POCOF5
      lastZoneEvalMs = 0;
    }
  }

  if (millis() - lastPollMs >= pollIntervalMs) {
    lastPollMs = millis();
    uint32_t cycleStartMs = millis();

    TelemetryItem pkt;
    memset(&pkt, 0, sizeof(pkt));
    pkt.seq  = nextMonotonicSeq();
    pkt.boot = rtcBootCount;

    uint32_t ep;
    float tc;
    rtcHardwareOk  = probeAndReadDS3231(ep, tc);
    pkt.ts_epoch   = ep;
    pkt.rtc_temp_c = tc;

    sampleBatteryAndCan(pkt);
    pkt.rssi = (WiFi.status() == WL_CONNECTED) ? (int8_t)WiFi.RSSI() : -95;
    lastCycleActiveMs = millis() - cycleStartMs;

    bool isOfflineMode = simOfflineMode ||
#if ORION_DEBUG_SERIAL
                         (simZoneOverride == NET_ZONE_OFFLINE) ||
#endif
                         (getRecordNetZone(pkt) == NET_ZONE_OFFLINE);

    if (!isOfflineMode && WiFi.status() == WL_CONNECTED) {
      if (tier1Count > 0 || tier2Count > 0) {
        // Gabungkan sampel terbaru ke ujung antrean FIFO agar hanya 1 HTTP POST per siklus 5 detik
        enqueueOfflineRecord(pkt);
        flushAllOfflineBuffers();
      } else if (postBatchRecords(&pkt, 1, false)) {
        consolePrintf("[ORION LIVE] boot=%lu | seq=%lu | V=%.2fV (%umV) | Zone=%s | RTC=%.2fC | CAN=%s | Proto=%s | Buf=%u\n",
                      (unsigned long)pkt.boot, (unsigned long)pkt.seq,
                      pkt.v_bat, pkt.adc_raw_mv, netZoneToString(getRecordNetZone(pkt)),
                      pkt.rtc_temp_c,
                      getRecordCanOk(pkt) ? "OK" : "ERR",
                      obdProtoToString(rtcLockedObdProto),
                      (uint16_t)(tier1Count + tier2Count));
      } else {
        enqueueOfflineRecord(pkt);
      }
    } else {
      enqueueOfflineRecord(pkt);
      consolePrintf("[ORION OFFLINE] boot=%lu | seq=%lu | V=%.2fV (%umV) | Zone=%s | RTC=%.2fC | CAN=%s | Proto=%s | Buf=%u\n",
                    (unsigned long)pkt.boot, (unsigned long)pkt.seq,
                    pkt.v_bat, pkt.adc_raw_mv, netZoneToString(getRecordNetZone(pkt)),
                    pkt.rtc_temp_c,
                    getRecordCanOk(pkt) ? "OK" : "ERR",
                    obdProtoToString(rtcLockedObdProto),
                    (uint16_t)(tier1Count + tier2Count));
    }

    // A.2: Scan Wi-Fi latar belakang HANYA dipicu segera setelah POST/Enqueue selesai
    // Ini menjamin window waktu terpanjang (~4.5s) sebelum jadwal transmisi berikutnya
    triggerWifiScanIfDue();
  }
}
