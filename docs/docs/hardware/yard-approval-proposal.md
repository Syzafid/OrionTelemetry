---
id: yard-approval-proposal
title: Dokumen Teknis Uji Coba Unit Gudang (PDF) & Memo
---

import useBaseUrl from "@docusaurus/useBaseUrl";

# Dokumen Teknis Uji Coba Kendaraan Gudang (PDF 11 Halaman)

Halaman ini menyediakan dokumen teknis resmi dalam format **PDF 11 halaman A4** (5 halaman utama dan 6 halaman lampiran A-F, termasuk arsitektur perangkat lunak Laravel multi-cabang serta dokumentasi foto dan statistik uji lapangan Mitsubishi Xpander 2017) sebagai acuan kerja dan keselamatan operasional perangkat ORION v2.0. Dokumen memisahkan secara tegas data yang sudah terukur dari empat gerbang fisik tersisa (`T5.2`) sebelum uji parkir jangka panjang tanpa pengawasan.

<p>
  <a
    href={useBaseUrl("/pdf/ORION_Dokumen_Izin_Teknis_Gudang.pdf")}
    download="ORION_Dokumen_Izin_Teknis_Gudang.pdf"
    className="orion-export-btn"
  >
    Unduh Dokumen Teknis Uji Coba (.pdf - 11 Halaman + Foto Lapangan)
  </a>
</p>

:::info Memo Revisi & Cara Memperbarui Dokumen PDF
Seluruh 11 halaman PDF (`ORION-DOC-YARD-02 / Rev 5.0`) dibangkitkan otomatis oleh skrip [generate-yard-approval-pdf.mjs](file:///d:/magang/v1/pixel-twin-workbench/scripts/generate-yard-approval-pdf.mjs) dari objek konfigurasi `APPROVAL_DOC_MEMO` serta aset grafis lokal:
- Peta blueprint PCB ORION v2.0 Step 2.2-AG (tampak atas & tampak bawah cermin): `docs/static/img/pcb-v2-step22ag-atas.jpg` dan `docs/static/img/pcb-v2-step22ag-bawah-cermin.jpg`.
- Foto dokumentasi perakitan fisik aktual (Lampiran E): `docs/static/img/pcb-v2-fisik-atas-modul.jpg`, `docs/static/img/pcb-v2-fisik-atas-tanpa-modul.jpg`, dan `docs/static/img/pcb-v2-fisik-bawah-solder.jpg`.
- Foto uji lapangan unit practice Mitsubishi Xpander 2017 (Lampiran F): `docs/static/img/field-xpander-kabin.jpg.jpeg`, `docs/static/img/field-xpander-box-dashboard.jpg.jpeg`, dan `docs/static/img/field-xpander-box-interior.jpg.jpeg`.
- Aset potongan modul fisik monokrom untuk Lampiran C: `docs/static/img/cirkit-modules/*.png` (`obd2-plug`, `fuse-holder`, `mp1584-buck`, `zs042-rtc`, `wcmcu230-can`, `esp32-devkit`).

Jika pengukuran empat gerbang fisik `T5.2` sudah selesai (flash `v1.6.4`, kalibrasi ulang SOP C.1, arus tidur `E5`, dan finishing Box X5), perbarui PDF dengan 2 langkah berikut:
1. Ubah angka atau status pengujian pada objek `APPROVAL_DOC_MEMO` di [generate-yard-approval-pdf.mjs](file:///d:/magang/v1/pixel-twin-workbench/scripts/generate-yard-approval-pdf.mjs).
2. Jalankan `npm run pdf:yard-approval`, lalu verifikasi dengan `npm run check:hygiene` dan `npm run build`.
:::

---

## Ringkasan Struktur 11 Halaman PDF (Rev 5.0)

| Halaman | Bagian Isi | Penekanan Informasi |
| :--- | :--- | :--- |
| **Halaman 1** | Judul Dokumen Teknis, Ringkasan Uji Meja & Lapangan, Pinout OBD-II 16-Pin, dan Tabel 5 Blok Arsitektur | Menjelaskan firmware `v1.6.4` (`ce8871c` + `X-Device-Token` + `ORION_WIFI_DEBUG_CONSOLE 0`), Auto-CAN 4 protokol Listen-Only 100% Read-Only, Anti-ETACS, Engine ECU Lock `0x7E0 -> 0x7E8`, Speed-Density, Auto-VIN, dan aturan H8. |
| **Halaman 2** | Skema Wiring Monokrom Berpanah (`Gambar 2`) dan Tabel Data Pengujian Bagian 1 | Merangkum uji integrasi meja (`2026-12-18`, LULUS), uji lapangan terbatas Mitsubishi Xpander 2017 (`2026-12-19`, LULUS TERBATAS, 98 paket RAW, 12 PID aktif), DTC bawaan unit practice, dan Burst Sync 5 rekaman. |
| **Halaman 3** | Lanjutan Tabel Data Pengujian & Matriks Mitigasi Risiko 5 Butir | Mencatat offset kalibrasi `+0,82 V`, status Box X5, proteksi sekring/dioda/TVS, sakelar Q1/Q2/Q3, modifikasi ZS-042, pelepasan terminasi 120 Ohm WCMCU-230, dan jadwal arus tidur E5. |
| **Halaman 4** | Arsitektur Perangkat Lunak Laravel Multi-Cabang, Detail Parameter OBD-II & Notifikasi | Diagram & ringkasan firmware `v1.6.4`, Laravel 12 API-only (`BelongsToBranch`, Sanctum, RBAC 4-role, Mass Disconnect Guard, 55 tes, 0 advisory), Tab 04 Detail & Log Per Parameter OBD-II (22 metrik), Web Push/Telegram, dan Asisten AI. |
| **Halaman 5** | Skenario Lanjutan & 4 Gerbang Fisik Wajib (`T5.2`) | Membatasi uji parkir berhari-hari tanpa pengawasan hingga 4 gerbang selesai: flash `v1.6.4` & provisioning token, kalibrasi SOP C.1 & `Node M = 0,00 V`, Deep Sleep & `E5 < 500 uA`, serta finishing Box X5. |
| **Halaman 6 (Lampiran A)** | Tata Letak Fisik PCB ORION v2.0 Step 2.2-AG Tampak Atas | Proyeksi komponen (`70 x 50 mm`), *keep-out* `4 x 3` adaptor `Q1`/`Q2`, pemisahan `J1_CAN`/`J1_PWR` (`5,30 mm`), dan peninggian modul header. |
| **Halaman 7 (Lampiran B)** | Peta Jalur Solder Sisi Bawah Cermin PCB v2.0 Step 2.2-AG | Proyeksi cermin (`c24` kiri ke `c1` kanan), `22 net` / `241 segmen` / `0` persilangan sisi bawah / `1` jumper `JV1`. |
| **Halaman 8 (Lampiran C)** | Diagram Wiring Modular ORION v2.0 Berbasis Aset Modul Fisik | Rangkaian aset fisik `OBD-II`, `Sekring 500 mA`, `MP1584`, `WCMCU-230`, `ZS-042`, dan `ESP32 DevKit` dengan perutean ortogonal berpanah. |
| **Halaman 9 (Lampiran D)** | Daftar Komponen (`BOM`), SOP Pemasangan/Henti Darurat & Referensi | BOM diperbarui ke firmware `v1.6.4`, Box X5 (`145 x 95 x 50 mm`), dan opsi posisi rumah sekring `500 mA`. |
| **Halaman 10 (Lampiran E)** | Dokumentasi Foto Hasil Perakitan Fisik PCB v2.0 | Foto tampak atas dengan modul (`E.1`), tanpa modul (`E.2`), dan jalur solder sisi bawah (`E.3`). |
| **Halaman 11 (Lampiran F)** | Dokumentasi & Hasil Uji Lapangan Mitsubishi Xpander 2017 | 3 foto lapangan nyata di kabin, bawah tombol `START STOP ENGINE`, dan tampak dalam Box X5 aktif plus tabel statistik lengkap 98 paket RAW (`2026-12-19`). |

---

## Arsip Prompt Cirkit AI (`app.cirkitdesigner.com`)

Aset modul fisik pada **Lampiran C** diekstrak menjadi grafis monokrom bersih dan dirangkai ulang mengikuti *netlist* Step 2.1 karena skema otomatis mentah dari Cirkit AI sebelumnya memuat perbedaan jumlah dioda, kapasitor di luar BOM, serta posisi pin `ZS-042`. Prompt di bawah diarsipkan apabila dibutuhkan regenerasi skema pada aplikasi Cirkit.

### Opsi A: Prompt Lengkap (Semua Komponen & Resistor PCB v2.0 Step 2.1)

```text
Design a clean, well-organized automotive OBD-II telemetry and battery monitoring circuit (ORION v2.0) arranged logically from LEFT to RIGHT with no overlapping wires. Use clear orthogonal routing with distinct wire styling.

1. COMPONENTS LIST (BILL OF MATERIALS):
- Two keyed 2-pin JST-XH connectors representing the OBD-II harness input: Connector 1 (Power): +12V_BATT (OBD Pin 16, via 500mA fuse) and GND (OBD Pin 4/5); Connector 2 (CAN Signal): CAN_H (OBD Pin 6) and CAN_L (OBD Pin 14).
- D1: 1N5819 Schottky Diode (reverse polarity protection).
- TVS1: P6KE18A TVS diode parallel to GND (>18V transient clamp).
- R5: 10 Ohm resistor (sleep current sense shunt) in parallel with JP1 (2-pin bypass jumper header).
- U4: MP1584 Fixed 3.3V Buck Converter Module (+12V to 3.3V, common ground topology).
- U1: ESP32 DevKit V1 (30-pin development board) + 100uF electrolytic capacitor (C2) across 3V3 and GND pins.
- U2: DS3231 RTC Module (ZS-042, with power LED and coin-cell charging circuit removed) using pins VCC, GND, SDA, SCL on the 4-pin side and SQW on the 6-pin side.
- U3: SN65HVD230 CAN Bus Transceiver Module (WCMCU-230) with pins 3V3, GND, CTX, CRX, CANH, CANL.
- High-Side Battery ADC Switch & Voltage Divider block:
  - Q2: AO3401A P-Channel MOSFET (S-D-G).
  - Q3: 2N3904 NPN Transistor (C-B-E).
  - R4: 47 kOhm resistor (Q2 Gate pull-up to Source).
  - R6: 27 kOhm resistor (between Q2 Gate and Q3 Collector).
  - R7: 10 kOhm resistor (between ESP32 GPIO27 and Q3 Base).
  - R8: 100 kOhm resistor (Q3 Base pull-down to GND).
  - R1: 100 kOhm resistor (upper divider from Q2 Drain to Node_M).
  - R2: 27 kOhm resistor (lower divider from Node_M to GND).
  - C1: 100 nF ceramic capacitor (filter across Node_M and GND).
- High-Side CAN Transceiver Power Gate block:
  - Q1: AO3401A P-Channel MOSFET (S-D-G).
  - R3: 47 kOhm resistor (Q1 Gate pull-up to 3.3V_MAIN).
  - C3: 100 nF ceramic capacitor (decoupling across 3V3_CAN and GND).

2. PIN-TO-PIN CONNECTIONS (NETLIST):
- Common GND busbar connects OBD Pin 4/5, TVS1 Anode, U4 IN-/OUT-, Q3 Emitter, R8, R2, C1, C3, U3 GND, U2 GND, and ESP32 GND.
- +12V_F -> D1 Anode; D1 Cathode (+12V_D) -> TVS1 Cathode, Q2 Source, R4, R5, JP1; R5/JP1 output -> MP1584 IN+; MP1584 OUT+ -> 3.3V_MAIN -> Q1 Source, R3, U2 VCC, ESP32 3V3, C2 (+).
- ESP32 GPIO27 (Active-HIGH) -> R7 (10k) -> Q3 Base & R8 (100k to GND); Q3 Collector -> R6 (27k) -> Q2 Gate & R4 (47k to +12V_D); Q2 Drain -> R1 (100k) -> Node_M -> R2 (27k to GND), C1 (100nF to GND), and ESP32 GPIO34.
- ESP32 GPIO26 (Active-LOW) -> Q1 Gate & R3 (47k to 3.3V_MAIN); Q1 Drain -> C3 (100nF to GND) and U3 3V3; CAN_L/CAN_H -> U3; U3 CRX/CTX -> ESP32 GPIO4/GPIO5.
- U2 4-pin side SDA/SCL -> ESP32 GPIO21/GPIO22; U2 SQW -> ESP32 GPIO32.
```
