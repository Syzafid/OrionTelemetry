---
id: intro
title: Ikhtisar Sistem ORION
slug: /
---

# ORION Telemetry & Digital Twin Workbench

ORION (_Onboard Reporting for Inventory & Operational Notifications_) memantau kesehatan aki 12V, membaca data diagnostik ECU via port OBD-II tanpa menulis ke memori mobil (_read-only_), menjadwalkan pemanasan mesin 10 menit, dan mencatat keluar-masuk kendaraan di area parkir gudang (_stock yard_).

Satu unit alat ORION terpasang non-invasif di soket OBD-II setiap kendaraan stok. Selama kendaraan terparkir berbulan-bulan, modul ESP32 tertidur lelap dengan arus diam di bawah `500 uA`, lalu bangun sejenak setiap siklus (`5 menit` hingga `6 jam`) untuk mengukur voltase aki, memeriksa bus CAN, dan melapor ke server melalui Wi-Fi gudang.

## Arsitektur Sistem dari Kendaraan hingga Layar Operator

```mermaid
flowchart LR
  ECU["Kendaraan (Port J1962 OBD-II)"] -->|"12V Power + Auto-CAN 4-Protokol"| HW["PCB Node ORION v2.0 (AO3401A + WCMCU-230 + DS3231)"]
  HW -->|"GPIO27 40ms Pulse / TWAI RX"| FW["ESP32 Firmware v1.6.4 (20 RTC + 2.000 LittleFS)"]
  FW -->|"HTTPS POST + X-Device-Token + Piggyback ACK"| API["Backend Laravel 12 Multi-Cabang (backend/orion_api/)"]
  API -->|"REST Sanctum + Cache 2s"| HMI["Web HMI (/gcui/dashboard & /classic) + Time-Lapse"]
  API -->|"Laravel Queue"| NOTIF["Web Push VAPID, Telegram Grup & Asisten AI"]
```

## Pembagian Tugas Empat Lapisan Sistem

| Lapisan                | Perangkat & Teknologi                                    | Tugas Utama di Lapangan                                                                                                                                                                                                                                                                                                                                  |
| :--------------------- | :------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node Lapangan (_Edge_) | ESP32-WROOM-32, DS3231 (`ZS-042`), SN65HVD230 (`v1.6.4`) | Mengukur voltase aki lewat sakelar MOSFET `40 ms`, Auto-CAN 4 protokol ISO 15765-4 `Listen-Only`, membaca PID Mode `0x01`, DTC Mode `0x03`/`0x07`, VIN Mode `0x09`, token unik `X-Device-Token`, `ORION_WIFI_DEBUG_CONSOLE 0` untuk produksi, serta buffer cadangan `2.020` rekaman.                                                                        |
| Jaringan Dual-SSID     | Wi-Fi Station 4-Zona                                     | Mengatur perpindahan otomatis antara AP Gudang (`YARD`), Hotspot Teknisi (`TECH_HOTSPOT`), dan mode pencatatan luring (`OFFLINE`) dengan penahan sinyal goyang dan penghitung waktu keluar yang konsisten.                                                                                                                                               |
| Server & Basis Data    | Laravel 12 API-Only (`backend/orion_api/`) + MySQL 8 + Redis (kompatibel paralel dengan `backend/dipo_api/`) | Isolasi multi-cabang (`BelongsToBranch`), Sanctum + RBAC 4-role, *Mass Disconnect Guard* per cabang (`>= 66%`), endpoint Detail & Log Per Parameter OBD-II (`22` metrik), antrean asinkron Web Push VAPID + Telegram Grup Cabang, Asisten AI Knowledge Base (Gemini/Groq), manajemen `device_credentials` (`SHA-256`), serta ekspor CSV/Excel 3 sheet. |
| Konsol Operator (HMI)  | React 19, TanStack Start, Vite 8                         | Menyediakan dua antarmuka penuh: **Google Cloud Console UI** (`/gcui/dashboard`, default terang) dan **Classic HMI** (`/classic`, gelap), lengkap dengan Tab 04 **Detail & Log Parameter OBD-II** (grid 22 kartu, grafik fokus + 1 pembanding opsional, filter nilai/anomali, log paginasi penuh), Sub-Tab Notifikasi, manajemen token perangkat di Modul 06, serta laci **Asisten AI**. |

## Peta Dokumentasi Teknis

1. **[Diagram Alir Data Sistem (DFD Level 0, 1, dan 2)](architecture/data-flow-dfd.md)**: alur perjalanan satu paket data dari pin OBD-II kendaraan hingga penyimpanan MySQL dan unduhan laporan.
2. **Hardware & Kelistrikan PCB**: [Peta Alur PCB v2.0 Step 2.1 & Memo Revisi](hardware/pcb-v2-blueprint-layout.md), [Alur Kelistrikan Lengkap PCB v2.0](hardware/electrical-flow.md), [Skematik & Proteksi Kelistrikan](hardware/electrical-schematic.md), [Pinout ESP32 & Header c23](hardware/pinout-and-wiring.md), dan [Manajemen Daya & Pulsa 40ms](hardware/power-budget.md).
3. **[Firmware ESP32 v1.6.4](firmware/telemetry-struct.md)**: struktur biner `88 byte`, [buffer cadangan dua tingkat RTC + LittleFS](firmware/two-tier-buffer.md), [state machine 4-zona Wi-Fi](firmware/wifi-zone-handover.md), dan [protokol CAN read-only](firmware/obd2-can-protocol.md).
4. **[Backend PHP & Skema MySQL](backend-api/database-schema.md)**: relasi 6 tabel database, [kontrak sinkronisasi Piggyback ACK](backend-api/ingest-and-piggyback.md), [perlindungan Mass Disconnect Guard](backend-api/live-polling-and-guard.md), serta [mutasi dan ekspor laporan](backend-api/mutations-and-exports.md).
5. **[Algoritma & Prognostik](algorithms/adc-ols-calibration.md)**: kalibrasi regresi OLS multimeter SOP C.1, [kompensasi suhu aki dan estimasi waktu kritis](algorithms/battery-prognostics.md), dan [pencocokan perjalanan keluar-masuk pra-NTP](algorithms/pre-ntp-clock-pairing.md).
6. **[Panduan HMI & Operasional](hmi-operations/module-01-topology.md)**: panduan kerja operator Modul `01` hingga `06` serta [arsitektur build dan CI/CD](hmi-operations/deployment-ci-cd.md).
