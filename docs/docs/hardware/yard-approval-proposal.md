---
id: yard-approval-proposal
title: Dokumen Teknis Uji Coba Unit Gudang (PDF) & Memo
---

import useBaseUrl from "@docusaurus/useBaseUrl";

# Dokumen Teknis Uji Coba Kendaraan Gudang (PDF 9 Halaman)

Halaman ini menyediakan dokumen teknis resmi dalam format **PDF 9 halaman A4** (4 halaman utama dan 5 halaman lampiran A-E, termasuk dokumentasi foto hasil perakitan fisik aktual) sebagai acuan kerja dan keselamatan sebelum pelaksanaan uji coba terbatas perangkat ORION v2.0 pada unit kendaraan operasional di area gudang. Dokumen memisahkan secara tegas status verifikasi fisik perakitan dari jadwal pengukuran kelistrikan penuh sebelum pemasangan ke kendaraan, tanpa kolom tanda tangan maupun klaim tanpa data ukur.

<p>
  <a
    href={useBaseUrl("/pdf/ORION_Dokumen_Izin_Teknis_Gudang.pdf")}
    download="ORION_Dokumen_Izin_Teknis_Gudang.pdf"
    className="orion-export-btn"
  >
    Unduh Dokumen Teknis Uji Coba (.pdf - 9 Halaman + Foto Fisik)
  </a>
</p>

:::info Memo Revisi & Cara Memperbarui Dokumen PDF
Seluruh 9 halaman PDF (`ORION-DOC-YARD-02 / Rev 4.0`) dibangkitkan otomatis oleh skrip [generate-yard-approval-pdf.mjs](file:///d:/magang/v1/pixel-twin-workbench/scripts/generate-yard-approval-pdf.mjs) dari objek konfigurasi `APPROVAL_DOC_MEMO` serta aset grafis lokal:
- Peta blueprint PCB ORION v2.0 Step 2.2-AG (tampak atas & tampak bawah cermin): `docs/static/img/pcb-v2-step22ag-atas.jpg` dan `docs/static/img/pcb-v2-step22ag-bawah-cermin.jpg`.
- Foto dokumentasi perakitan fisik aktual (Lampiran E): `docs/static/img/pcb-v2-fisik-atas-modul.jpg`, `docs/static/img/pcb-v2-fisik-atas-tanpa-modul.jpg`, dan `docs/static/img/pcb-v2-fisik-bawah-solder.jpg`.
- Aset potongan modul fisik monokrom untuk Lampiran C: `docs/static/img/cirkit-modules/*.png` (`obd2-plug`, `fuse-holder`, `mp1584-buck`, `zs042-rtc`, `wcmcu230-can`, `esp32-devkit`).

Jika pengukuran uji meja penuh sudah selesai (misalnya kontinuitas/nilai 8 resistor, output MP1584 `11,5-14,4 V`, `Vgs Q2`, dan arus tidur `E5`), perbarui PDF dengan 2 langkah berikut:
1. Ubah angka atau status pengujian pada objek `APPROVAL_DOC_MEMO` di [generate-yard-approval-pdf.mjs](file:///d:/magang/v1/pixel-twin-workbench/scripts/generate-yard-approval-pdf.mjs).
2. Jalankan `npm run pdf:yard-approval`, lalu verifikasi dengan `npm run check:hygiene` dan `npm run build`.

**Catatan Penyelarasan Perakitan Fisik Aktual (`Step 2.2-AG`)**: Unit fisik aktual memisahkan konektor `J1_CAN (c2r2-r3)` dan `J1_PWR (c2r7 +12V_F merah ke c4r7, c2r8 GND hitam ke c1r8)` sejauh 3 lubang kosong (`c2r4-c2r6`), memakai kawat email `0,5 mm` (`24 AWG`) dan cincin `GND 0,6 mm`, serta mengangkat modul memakai pasangan header female + male sehingga bebas celah dari komponen PCB di bawahnya.
:::

---

## Ringkasan Struktur 9 Halaman PDF (Rev 4.0)

| Halaman | Bagian Isi | Penekanan Informasi |
| :--- | :--- | :--- |
| **Halaman 1** | Judul Dokumen Teknis, Ringkasan & Tujuan Non-Invasif, Pinout OBD-II 16-Pin Monokrom, dan Tabel 5 Blok Arsitektur | Menjelaskan tujuan uji coba, aturan keselamatan `H8`, firmware `v1.6.2` (Auto-CAN 4-protokol ISO 15765-4 100% read-only), `MP1584 3,3 V Fix`, modifikasi fisik `ZS-042`, serta pemisahan `J1_PWR`/`J1_CAN`. |
| **Halaman 2** | Skema Wiring Monokrom Berpanah Arah Input-Output (`Gambar 2`) dan Bagian Awal Tabel Data Pengujian | Memperlihatkan arah aliran daya (`->`), sinyal ADC (`->`), bus dua arah CAN/I2C (`<->`), serta status verifikasi perakitan fisik, proteksi sekring/dioda/TVS, dan sakelar CAN `Q1`. |
| **Halaman 3** | Lanjutan Tabel Data Pengujian (termasuk pelepasan resistor SMD `121` `WCMCU-230`), dan Matriks Mitigasi Risiko 5 Butir | Mencatat verifikasi fisik pelepasan terminasi `WCMCU-230` & peninggian modul header female+male, jadwal uji listrik penuh (`E1`, `E2`, `E5`), pemutusan `Q1 = 0,00 V`, dan bebas baterai LiPo/Li-Ion. |
| **Halaman 4** | Skenario, Batas Uji Coba, Kebutuhan Jaringan & Urutan Verifikasi Wajib Pra-Pemasangan | Membatasi tahap awal ke 1 unit terpantau langsung di tempat, mensyaratkan kelulusan penuh uji meja (`0 V` & berdaya, termasuk arus tidur `E5`) sebelum uji parkir lama, serta memastikan uji bebas Wi-Fi gudang. |
| **Halaman 5 (Lampiran A)** | Tata Letak Fisik PCB ORION v2.0 Step 2.2-AG Tampak Atas (`70 x 50 mm`, penuh 1 halaman) | Menampilkan proyeksi sisi komponen (`c1` kiri ke `c24` kanan), zona *keep-out* `4 x 3` lubang adaptor 1-sisi `Q1`/`Q2`, pemisahan `J1_CAN`/`J1_PWR` (celah `5,30 mm`), serta peninggian modul via header bertumpuk. |
| **Halaman 6 (Lampiran B)** | Peta Jalur Solder Sisi Bawah Cermin PCB ORION v2.0 Step 2.2-AG (penuh 1 halaman) | Menampilkan proyeksi cermin penyolderan (`c24` kiri ke `c1` kanan), ringkasan `22 net` / `241 segmen` / `0` persilangan sisi bawah / `1` jumper `JV1`, jalur `J1_PWR (c2r7-r8)`, dan syarat cek kontinuitas serta isolasi `0 V`. |
| **Halaman 7 (Lampiran C)** | Diagram Wiring Modular ORION v2.0 Berbasis Aset Modul Fisik Monokrom (penuh 1 halaman) | Merangkai aset fisik `OBD-II`, `Sekring 500 mA`, `MP1584`, `WCMCU-230`, `ZS-042`, dan `ESP32 DevKit` memakai perutean ortogonal berpanah arah lengkap dengan catatan pembacaan pinout & proteksi masuk. |
| **Halaman 8 (Lampiran D)** | Daftar Komponen Utama (`BOM`), Prosedur Pemasangan, Pelepasan & Henti Darurat, serta Referensi Daring | Merinci seluruh komponen aktif-pasif (termasuk header peninggi modul dan kawat email `0,5 mm` / `0,6 mm`), prosedur 6 langkah henti darurat, kotak pelindung non-konduktif, dan tautan web/docs. |
| **Halaman 9 (Lampiran E)** | Dokumentasi Foto Hasil Perakitan Fisik PCB ORION v2.0 (Aktual) | Menampilkan foto berwarna tampak atas dengan modul terpasang (`E.1`), tampak atas tanpa modul (`E.2`), dan tampak bawah cermin jalur solder (`E.3`) beserta ringkasan penyesuaian `J1_PWR (c2r7-r8)` & peninggian header. |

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
