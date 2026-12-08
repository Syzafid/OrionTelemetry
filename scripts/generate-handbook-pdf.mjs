import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * ============================================================================
 * GENERATOR BUKU SAKU & PANDUAN TEKNIS PRIBADI: PROYEK ORION v2.0
 * ============================================================================
 * Output: docs/static/pdf/ORION_v2_Buku_Saku_Panduan_Teknis.pdf
 * Jalankan: npm run pdf:handbook
 */

const ROOT = process.cwd();
const OUTPUT_PDF_PATH = path.join(
  ROOT,
  "docs",
  "static",
  "pdf",
  "ORION_v2_Buku_Saku_Panduan_Teknis.pdf",
);
const PCB_TOP_IMG_PATH = path.join(ROOT, "docs", "static", "img", "pcb-v2-tampak-atas.jpg");
const PCB_BOTTOM_IMG_PATH = path.join(
  ROOT,
  "docs",
  "static",
  "img",
  "pcb-v2-tampak-bawah-cermin.jpg",
);

const TOC_ENTRIES = [
  {
    bab: "BAB 1",
    title: "Gambaran Besar, Filosofi Desain & Siklus Kerja ORION v2.0",
    sub: "Koneksi OBD-II non-invasif (5 pin aktif), J_PWR vs J_CAN, kabel pita 1 mm, kabin tanpa LiPo, dan alur 1 siklus kerja v1.6.0.",
    page: 3,
  },
  {
    bab: "BAB 2",
    title: "Bedah Jalur Daya & Proteksi (+12V ke +3,3V)",
    sub: "Alur +12V ke 3V3_MAIN, pola 3-langkah F1 time-lag, D1 1N5819, TVS P6KE18A, common ground MP1584, shunt R5/JP, dan C2.",
    page: 5,
  },
  {
    bab: "BAB 3",
    title: "Rahasia Anti-Kuras Aki (Bedah Q1, Q2, Q3 & Rumus Praktisnya)",
    sub: "MOSFET P-Channel AO3401A, high-side switching, level shifter 2N3904, pull-up/pull-down, serta 3 hitungan ADC & Vgs.",
    page: 7,
  },
  {
    bab: "BAB 4",
    title: "Komunikasi CAN Bus, Isu Terminasi 120 Ohm & Modul RTC",
    sub: "ESP32 DevKit V1, Aturan Emas H8, WCMCU-230 pasif 500 kbps, jebakan 40 Ohm terminasi 120 Ohm, dan modifikasi RTC ZS-042.",
    page: 10,
  },
  {
    bab: "BAB 5",
    title: "Panduan Perakitan PCB, Pemilihan Kawat & Keputusan Mekanis",
    sub: "Grid 24x18 (70x50 mm), aturan balik halaman buku, kawat 22/24/30 AWG, 4 keputusan mekanis, dan status Step 2.1 -> Step 2.2.",
    page: 12,
  },
  {
    bab: "BAB 6",
    title: "Pengujian Bertahap (Tahap 0-C), Tabel Troubleshooting & Aturan H8",
    sub: "Matriks Uji 0-C, daftar Uji B (wajib bunyi vs haram bunyi), tabel troubleshooting cepat, darurat MIL/panas, dan skenario gudang.",
    page: 14,
  },
  {
    bab: "BAB 7",
    title: "Contekan Q&A Menghadapi Teknisi Gudang & Glosarium Mini",
    sub: "10 pertanyaan paling kritis dari teknisi/kepala gudang lengkap dengan jawaban jujur siap ucap serta glosarium 14 istilah inti.",
    page: 16,
  },
];

function findHeadlessBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);

  for (const bin of candidates) {
    if (existsSync(bin)) return bin;
  }
  throw new Error("Chrome/Edge headless browser not found. Set CHROME_PATH environment variable.");
}

function fileToDataUri(filePath, mimeType) {
  const buf = readFileSync(filePath);
  return `data:${mimeType};base64,${buf.toString("base64")}`;
}

function escapeHtml(text) {
  return String(text).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function badgeVerified(label = "SUDAH TERVERIFIKASI") {
  return `<span class="badge badge-ok">${escapeHtml(label)}</span>`;
}

function badgeTarget(label = "TARGET UJI TAHAP B/C") {
  return `<span class="badge badge-target">${escapeHtml(label)}</span>`;
}

function renderConceptCard({ num, title, badge, apa, kenapa, akibat }) {
  return `
    <div class="concept-card avoid-break">
      <div class="concept-head">
        <div class="concept-title-wrap">
          <span class="concept-num">KONSEP ${num}</span>
          <span class="concept-title">${title}</span>
        </div>
        <div>${badge}</div>
      </div>
      <div class="concept-grid">
        <div class="c-step">
          <div class="c-step-lbl">1. APA Fungsinya (+ Analogi)</div>
          <div class="c-step-body">${apa}</div>
        </div>
        <div class="c-step">
          <div class="c-step-lbl">2. KENAPA Dipakai di ORION v2.0</div>
          <div class="c-step-body">${kenapa}</div>
        </div>
        <div class="c-step c-step-warn">
          <div class="c-step-lbl">3. AKIBAT Jika Absen / Salah Nilai</div>
          <div class="c-step-body">${akibat}</div>
        </div>
      </div>
    </div>
  `;
}

function renderAsciiBox(caption, asciiText) {
  return `
    <div class="ascii-wrap avoid-break">
      <div class="ascii-cap">${caption}</div>
      <pre class="ascii-pre">${escapeHtml(asciiText)}</pre>
    </div>
  `;
}

function renderIntiCepat(items) {
  return `
    <div class="callout callout-fast avoid-break">
      <div class="callout-title">INTI CEPAT</div>
      <ul>
        ${items.map((item) => `<li>${item}</li>`).join("\n")}
      </ul>
    </div>
  `;
}

function renderWajibIngat(title, bodyHtml) {
  return `
    <div class="callout callout-warn avoid-break">
      <div class="callout-title">WAJIB INGAT! ${title}</div>
      <div class="callout-body">${bodyHtml}</div>
    </div>
  `;
}

function renderBahayaH8(title, bodyHtml) {
  return `
    <div class="callout callout-danger avoid-break">
      <div class="callout-title">ATURAN KESELAMATAN KRITIS: ${title}</div>
      <div class="callout-body">${bodyHtml}</div>
    </div>
  `;
}

function buildHtmlDocument() {
  const pcbTopUri = existsSync(PCB_TOP_IMG_PATH)
    ? fileToDataUri(PCB_TOP_IMG_PATH, "image/jpeg")
    : "";
  const pcbBottomUri = existsSync(PCB_BOTTOM_IMG_PATH)
    ? fileToDataUri(PCB_BOTTOM_IMG_PATH, "image/jpeg")
    : "";

  const tocRows = TOC_ENTRIES.map(
    (entry) => `
      <div class="toc-row">
        <div class="toc-left">
          <div class="toc-title"><span class="toc-bab">${entry.bab}</span> ${entry.title}</div>
          <div class="toc-sub">${entry.sub}</div>
        </div>
        <div class="toc-dots"></div>
        <div class="toc-page">Hal. ${entry.page}</div>
      </div>
    `,
  ).join("\n");

  const asciiSiklusKerja = `+----------------------------------------------------------------------------+
|               1 SIKLUS KERJA ORION v2.0 (FIRMWARE v1.6.0)                  |
+----------------------------------------------------------------------------+
  [1] MODE TIDUR (DEEP SLEEP)
      * GPIO26 (CAN_EN) = HIGH -> Q1 OFF -> WCMCU-230 mati total (0,00 V)
      * GPIO27 (ADC_TRIG) = LOW -> Q3 OFF -> Q2 OFF -> pembagi ADC = 0 mA
      * ESP32 tidur lelap, hanya modul RTC ZS-042 yang terus berdetak (CR2032)
            |
            v  (Jadwal tiba -> pin SQW RTC turun LOW memicu GPIO32)
  [2] BANGUN & BACA AKI
      * ESP32 terbangun oleh interupsi eksternal pada GPIO32
      * ESP32 set GPIO27 = HIGH -> Q3 ON -> Q2 ON -> aki masuk R1/R2
      * GPIO34 membaca tegangan terbagi + filter C1, lalu konversi via ADC
            |
            v
  [3] BACA CAN PASIF (OBD-II)
      * ESP32 set GPIO26 = LOW -> Q1 ON -> 3V3_CAN aktif (3,33 V ke WCMCU-230)
      * Jalur CRX (GPIO4) / CTX (GPIO5) bekerja di Mode 0x01 / 0x03 (500 kbps)
      * STRICT: Baca pasif / diagnostik baca saja (tanpa Mode 0x04 hapus ECU)
            |
            v
  [4] SIMPAN LOKAL / KIRIM VIA HOTSPOT MANDIRI
      * Catat telemetri ke memori lokal ESP32; bila jadwal kirim aktif &
        hotspot mandiri tersedia, kirim paket JSON tanpa menyentuh Wi-Fi gudang
            |
            v
  [5] BERSIH-BERSIH & TIDUR LAGI
      * Matikan GPIO26 (HIGH -> Q1 OFF) dan GPIO27 (LOW -> Q2 OFF)
      * Atur alarm bangun berikutnya pada DS3231 via I2C (SDA GPIO21, SCL GPIO22)
      * Kembali ke langkah [1] Deep Sleep`;

  const asciiJalurDaya = `DOMAIN +12V (OBD-II MOBIL)                 DOMAIN REGULASI         DOMAIN +3,3V
==========================                 ===============         ============

OBD Pin 16 (+12V)
  |
  +--> [F1: Sekering 500 mA Time-Lag] --+
                                        |
                                        v
                               [D1: 1N5819 Schottky]  (Anoda -> Katoda, drop ~0,15-0,35V)
                                        |
                        ================+================  Node: +12V_D
                        |               |               |
                        v (Katoda/pita) |               +--> Ke Source Q2 (Sensor ADC Aki)
                [TVS1: P6KE18A]         |                    (lihat Bab 3 Cabang B)
                 (buang >18V)           v
                        |       [R5: 10 Ohm Shunt]
                       GND        || dipasang paralel dgn [JP: Jumper 2-Pin]
                                  || (WAJIB terpasang normal; lepas saat ukur E5!)
                                        |
                                        v
                                [VIN -> U4: MP1584]  (Buck Converter 3,3V Fix, Common GND)
                                        |
                        ================+================  Node: 3V3_MAIN (Uji meja: 3,33 V)
                        |               |               |
                        v               v               v
                [Jumper JV1]      [Modul RTC]      [Source Q1] -> 3V3_CAN -> [C3 100nF] -> WCMCU-230
              (ke ESP32 Base)      (ZS-042)
                        |
                        v
            [C2: 100 uF] di pin V/G ESP32 Base (TIDAK di PCB matriks v2.0)

OBD Pin 4 & 5 (Chassis & Signal GND) ---> Disatukan menjadi COMMON GROUND BUS (r1 & c24)`;

  const asciiCabangA = `CABANG A: SAKELAR TRANSCEIVER CAN (Q1 = MOSFET P-Channel AO3401A, 3V3 Rail)

        3V3_MAIN ----+---- [ Source (Pin 2) ] Q1 [ Drain (Pin 3) ] ----> 3V3_CAN ---> WCMCU-230
                     |                          ^                                        |
                 [R3: 47k]                 [ Gate (Pin 1) ]                         [C3: 100 nF]
                  Pull-Up                       |                                        |
                     +--------------------------+----<--- ESP32 GPIO26 (CAN_EN)         GND
                                                          * LOW (0V)  = Vgs -3,3V -> Q1 ON  (3,33V)
                                                          * HIGH/Z    = R3 tarik 3,3V -> Q1 OFF (0,00V)`;

  const asciiCabangB = `CABANG B: SAKELAR PEMBACA AKI (Q2 = AO3401A High-Side, Q3 = NPN 2N3904 Level Shifter)

   +12V_D -----+---- [ Source (Pin 2) ] Q2 [ Drain (Pin 3) ] ---+---> [R1: 100 kOhm]
               |                          ^                     |           |
           [R4: 47k]                 [ Gate (Pin 1) ]           |           +---> Node M (ADC_OUT -> GPIO34)
            Pull-Up                       |                     |           |
               +--------------------------+                     |       [R2: 27k 1/8W] // [C1: 100 nF]
                                          |                     |           |
                                     [R6: 27k]                  |          GND
                                          |
                                 Kolektor (C) Q3 (2N3904)
                                          |
   ESP32 GPIO27 ---> [R7: 10k] ---> Basis (B) Q3    Emitor (E) Q3 ---> GND
   (Aktif-HIGH)                       |
                                  [R8: 100k] Pull-Down -> GND`;

  const asciiCanBus = `   [ECU Mobil]                                                 [WCMCU-230]
   +---------+         Jalur Diferensial CAN_H / CAN_L         +---------+     CRX (GPIO4)
   | R_term  |--+-------------------------------------------+--| 120 Ohm?|---> ESP32
   | 120 Ohm |  |    [ Node Lain / Instrument Cluster ]     |  | (TARGET |     CTX (GPIO5)
   +---------+  |               +-----------+               |  | CEK/    |<---
                |               |  R_term   |               |  | LEPAS   |
                +---------------|  120 Ohm  |---------------+  | B/C!)   |
                                +-----------+                  +---------+
   * Bus normal mobil  : 120 // 120 = 60 Ohm (standar ISO 11898 CAN).
   * Jika WCMCU-230 masih membawa 120 Ohm: 60 // 120 = 40 Ohm (TERLALU BERAT bagi ECU!).`;

  const asciiBalikPapan = `   TAMPAK ATAS (Melihat komponen terpasang)       TAMPAK BAWAH CERMIN (Balik spt halaman buku!)
   Poros vertikal di tepi kanan                   Bukan diputar ke atas-bawah!

     c1   c2  ...  c22  c23  c24                     c24  c23  c22  ...   c2   c1
   r1 +-----------------------+                     +-----------------------+ r1
   r2 |  [F1/D1]        [U1]  |   =============>    |  [U1]        [F1/D1]  | r2
   .. |         Grid          |   BALIK KE KIRI     |         Grid          | ..
   r18+-----------------------+   (Poros Vertikal)  +-----------------------+ r18
      Kiri (c1)       Kanan (c24)                   c24 kini di Kiri    c1 kini di Kanan
                                                    (Baris r1 tetap atas, r18 tetap bawah!)`;

  const asciiTahapUji = `TAHAP 0: Meja Lepas     -> Cek fisik komponen, uji D1 (0,15-0,35V), uji AO3401A (0,5V/OL), uji E7 Q3.
   |
   v
TAHAP A: Blok Daya Kiri -> Pasang F1, D1, TVS1, R5/JP, U4 (MP1584). Uji A: suplai terukur & 3V3 stabil.
   |
   v
TAHAP B: Tanpa Daya!    -> PASANG JV1 DULU! Lalu rakit blok kanan (Q1, Q2, Q3, R1-R8, header, soket).
                           Lakukan UJI B (Kontinuitas Wajib Bunyi vs Isolasi Haram Bunyi) TANPA modul/PSU!
   |
   v
TAHAP C: Integrasi Penuh-> Pasang ESP32, RTC ZS-042, WCMCU-230 (cek/lepas terminasi 120 Ohm).
                           Ukur Vgs Q2, Kalibrasi ADC 4-titik, dan ukur Arus Tidur E5 melintasi R5.`;

  const qaList = [
    {
      q: "Apakah pasang ORION v2.0 ini bakal memotong, mengupas, atau merusak kabel asli kendaraan?",
      a: "Tidak sama sekali. ORION dipasang langsung ke soket diagnostik OBD-II 16-pin bawaan pabrik (plug-and-play) dan hanya memakai 5 pin standar (Pin 16 +12V, Pin 4/5 GND, Pin 6 CAN_H, Pin 14 CAN_L; 11 pin lainnya kosong). Saat dicabut, kondisi kelistrikan mobil 100% kembali standar pabrik.",
    },
    {
      q: "Apakah aman terhadap ECU? Tidak bikin lampu check engine (MIL) atau error di dasbor menyala?",
      a: "Firmware v1.6.0 dirancang hanya mengirim permintaan baca pasif/diagnostik standar (Mode 0x01 dan Mode 0x03), tanpa perintah tulis atau reset memori ECU (Mode 0x04). Selain itu, sebelum uji kendaraan di Tahap B/C, resistor terminasi 120 Ohm bawaan modul CAN wajib dicek/dilepas supaya resistansi bus mobil tetap di 60 Ohm (tidak turun menjadi 40 Ohm yang bisa mengganggu sinyal ECU). Jika sewaktu uji ada gejala MIL menyala, SOP-nya langsung kontak OFF dan cabut alat.",
    },
    {
      q: "Bagaimana kalau di dalam boks alat ada komponen konslet atau kabel ketarik?",
      a: "Jalur masuk +12V langsung dijaga sekering in-line 500 mA time-lag tepat setelah soket OBD-II, jauh di bawah kabel pabrik. Jika terjadi short di dalam boks (melebihi beban kerja nominal 0,20-0,25 A), sekering ini putus duluan untuk memutus aliran dari aki. Plus ada dioda anti-terbalik (D1 1N5819) dan peredam lonjakan tegangan otomotif (TVS P6KE18A) di jalur masuk.",
    },
    {
      q: "Mobil di gudang sering parkir berhari-hari. Apakah alat ini tidak bikin aki tekor?",
      a: "Secara desain, ORION dilengkapi dua sakelar MOSFET high-side (Q1 & Q2/Q3): saat ESP32 masuk Deep Sleep, pembagi tegangan sensor aki diputus penuh (0 mA bocor) dan suplai ke modul CAN WCMCU-230 ikut dimatikan ke 0,00 V (sudah terverifikasi di uji meja) sehingga transceiver tidak terus membangunkan ECU mobil. Sesuai SOP keselamatan kami, uji parkir jangka panjang baru boleh jalan setelah pengukuran arus tidur aktual (uji E5) pada prototipe v2.0 selesai dan terbukti aman di Tahap C.",
    },
    {
      q: "Di gudang tertutup kabin mobil bisa panas 55-65 derajat C. Ada baterai yang rawan meledak?",
      a: "Tidak ada baterai isi ulang LiPo maupun Li-Ion di dalam boks ORION v2.0. Di dalam hanya ada satu baterai koin jam CR2032 di modul RTC ZS-042, dan rangkaian pengisiannya (charger) beserta LED indikator sudah dilepas secara fisik agar aman dari risiko pengisian berlebih atau kembung saat suhu kabin tinggi.",
    },
    {
      q: "Alat ini punya fitur hapus kode error ECU atau reset modul mobil?",
      a: "Tidak. Sesuai kontrak firmware v1.6.0, mode diagnostik dibatasi pada pembacaan pasif/baca parameter dan pembacaan kode DTC (Mode 0x01 & 0x03). Perintah penulisan atau penghapusan memori ECU (Mode 0x04) tidak digunakan.",
    },
    {
      q: "Apakah gudang harus menyediakan akses Wi-Fi kantor atau router khusus untuk alat ini?",
      a: "Tidak perlu menyentuh jaringan Wi-Fi internal gudang sama sekali. Alat menyimpan log secara lokal di perangkat dan, bila perlu sinkronisasi data, memakai hotspot mandiri tim penguji sehingga jaringan operasional gudang tetap bersih dan terisolasi.",
    },
    {
      q: "Saya lihat ada dua konektor putih kecil di luar boks, bagaimana kalau sampai tertukar colokannya?",
      a: "Di PCB memang sengaja dipisah jadi dua konektor terkunci JST-XH 2-pin: satu khusus daya (J_PWR: +12V & GND) dan satu khusus data CAN (J_CAN: CAN_H & CAN_L). Karena bentuk fisiknya sama-sama 2-pin, kami wajib memberi kode warna dan label permanen yang sangat kontras di bodi konektor serta mengecek orientasi sebelum mencolok, karena tertukar bisa memasukkan +12V ke jalur CAN.",
    },
    {
      q: "Sebenarnya apa saja yang sudah benar-benar dites dan apa yang masih tunggu uji lapangan?",
      a: "Terus terang agar transparan: di meja sudah terverifikasi MP1584 menghasilkan 3,33 V pada input 11,91 V, sakelar CAN Q1 mati penuh 0,00 V dan menyala 3,33 V, dioda 1N5819 & AO3401A lolos uji komponen, serta RTC ZS-042 sudah dimodifikasi fisik. Yang masih menunggu tahap B/C pada papan v2.0 final adalah lepas/cek terminasi 120 Ohm WCMCU-230, uji regulator di 12,6 V & ±14 V, ukur Vgs Q2 aktual, kalibrasi ADC 4-titik, dan pengukuran arus tidur E5.",
    },
    {
      q: "Kalau sewaktu tes di unit muncul kejanggalan (lampu indikator aneh atau boks hangat), apa langkah tercepat?",
      a: "Langsung putar kunci kontak ke OFF dan cabut soket OBD-II dari port di bawah dasbor. Karena sifatnya plug-and-play non-invasif, begitu dicabut kelistrikan mobil langsung terputus total dari perangkat dalam hitungan detik.",
    },
  ];

  const glossaryTerms = [
    {
      term: "OBD-II (On-Board Diagnostics II)",
      def: "Port diagnostik standar 16-pin di kabin kendaraan modern; ORION v2.0 hanya menyadap 5 pin (16, 4, 5, 6, 14) tanpa memutus kabel mobil.",
    },
    {
      term: "CAN Bus (CAN_H & CAN_L)",
      def: "Jalur komunikasi data utama antarkomputer mobil memakai sepasang sinyal diferensial pada Pin 6 dan Pin 14 (500 kbps standar).",
    },
    {
      term: "Terminasi CAN 120 Ohm",
      def: "Resistor di dua ujung kabel utama bus CAN mobil agar sinyal tidak memantul; mobil standar sudah terpasang dua buah (total 60 Ohm paralel).",
    },
    {
      term: "MOSFET P-Channel (AO3401A)",
      def: "Sakelar elektronik yang menyambung (ON) saat tegangan Gate jauh lebih rendah/negatif daripada kaki Source (misal Vgs -3,3 V atau -7,6 V).",
    },
    {
      term: "High-Side Switching",
      def: "Teknik memutus/menyambung jalur suplai di sisi positif (+) sebelum masuk ke beban, sehingga jalur ground tetap utuh dan tidak terjadi arus balik lewat pin data.",
    },
    {
      term: "Level Shifter (Q3 2N3904)",
      def: "Rangkaian penerjemah level tegangan agar pin mikrokontroler 3,3 V aman mengendalikan gerbang MOSFET yang hidup di rel +12V_D.",
    },
    {
      term: "Dioda Schottky (1N5819)",
      def: "Dioda cepat dengan drop tegangan maju sangat rendah (uji komponen ~0,15-0,35 V), dipakai seri untuk mencegah kerusakan bila +12V dan GND terbalik.",
    },
    {
      term: "Dioda TVS (P6KE18A)",
      def: "Pengaman lonjakan tegangan kilat; bertindak sebagai jalan buang ke ground bila ada lonjakan transien kelistrikan mobil di atas ~18 V.",
    },
    {
      term: "Sekering Time-Lag (Slow-Blow)",
      def: "Sekering penahan lonjakan sesaat (boot ESP32/Wi-Fi) agar tidak gampang putus palsu, namun memutus aman ketika terjadi korsleting terus-menerus.",
    },
    {
      term: "Common Ground",
      def: "Menyatukan referensi 0 V dari Pin 4 & 5 OBD-II ke seluruh blok daya dan logika (MP1584, ESP32, CAN, RTC) tanpa isolasi galvanik terpisah.",
    },
    {
      term: "Decoupling Capacitor",
      def: "Kapasitor kecil dekat pin IC (seperti C3 100 nF) atau pin daya utama (C2 100 uF) sebagai kantong energi cepat dan peredam riak noise sesaat.",
    },
    {
      term: "Pull-Up & Pull-Down Resistor",
      def: "Resistor lemah pengikat agar jalur kontrol (Gate MOSFET atau Basis transistor) tidak pernah mengambang saat ESP32 reset atau tidur.",
    },
    {
      term: "Deep Sleep & Power Gating",
      def: "Mode tidur paling irit pada ESP32 dikombinasikan pemutusan total sensor ADC & modul CAN lewat MOSFET sehingga konsumsi saat parkir minimal.",
    },
    {
      term: "Shunt Resistor (R5 / Uji E5)",
      def: "Resistor presisi nilai kecil (10 Ohm) yang dijembatani jumper JP saat normal, lalu dilepas saat uji E5 agar penurunan tegangannya bisa dihitung menjadi arus tidur.",
    },
  ];

  return `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="UTF-8" />
<title>Buku Saku & Panduan Teknis Lengkap Proyek ORION v2.0</title>
<style>
  @page {
    size: A4 portrait;
    margin: 14mm 14mm 16mm 14mm;
    @bottom-left {
      content: "Buku Saku & Panduan Teknis Proyek ORION v2.0 (Pegangan Belajar Pribadi)";
      font-family: "Segoe UI", Arial, sans-serif;
      font-size: 7.4pt;
      color: #64748b;
    }
    @bottom-right {
      content: "Halaman " counter(page) " / " counter(pages);
      font-family: "Segoe UI", Arial, sans-serif;
      font-size: 7.4pt;
      font-weight: 700;
      color: #1e3a5f;
    }
  }
  @page :first {
    margin: 13mm 14mm;
    @bottom-left { content: none; }
    @bottom-right { content: none; }
  }
  * {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
  }
  body {
    font-family: "Segoe UI", Arial, sans-serif;
    font-size: 9.2pt;
    line-height: 1.46;
    color: #161b22;
    background: #ffffff;
    font-variant-numeric: tabular-nums;
  }
  code, pre, .math-step {
    font-family: "Consolas", "Courier New", monospace;
    font-variant-ligatures: none;
    font-feature-settings: "liga" 0, "calt" 0;
  }
  code {
    background: #f1f5f9;
    border: 0.5pt solid #cbd5e1;
    border-radius: 2px;
    padding: 0.5px 3.5px;
    font-size: 8.3pt;
    color: #0f172a;
  }
  p {
    margin-bottom: 4.5px;
  }
  ul, ol {
    margin-left: 16px;
    margin-bottom: 4.5px;
  }
  li {
    margin-bottom: 2px;
  }
  .avoid-break {
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .page-break {
    break-before: page;
    page-break-before: always;
  }

  /* Cover */
  .cover {
    min-height: 266mm;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    border: 1pt solid #cbd5e1;
    border-top: 6pt solid #1e3a5f;
    padding: 16px 18px;
    background: #ffffff;
  }
  .cover-kicker {
    font-size: 8pt;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: #1e3a5f;
    margin-bottom: 8px;
  }
  .cover-title {
    font-size: 22pt;
    font-weight: 800;
    line-height: 1.18;
    color: #0f172a;
    margin-bottom: 8px;
  }
  .cover-sub {
    font-size: 11.5pt;
    font-weight: 600;
    color: #334155;
    margin-bottom: 14px;
    padding-bottom: 12px;
    border-bottom: 1pt solid #e2e8f0;
  }
  .cover-intro {
    background: #f8fafc;
    border: 0.8pt solid #cbd5e1;
    border-left: 3.5pt solid #1e3a5f;
    padding: 10px 12px;
    margin-bottom: 12px;
    font-size: 9pt;
    color: #1e293b;
  }
  .cover-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
    margin-bottom: 12px;
  }
  .cover-box {
    border: 0.8pt solid #cbd5e1;
    background: #ffffff;
    padding: 9px 11px;
  }
  .cover-box-title {
    font-size: 8pt;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #1e3a5f;
    margin-bottom: 5px;
    border-bottom: 0.6pt solid #e2e8f0;
    padding-bottom: 3px;
  }
  .cover-kv {
    font-size: 8.4pt;
    margin-bottom: 3px;
    color: #334155;
  }
  .cover-kv strong {
    color: #0f172a;
  }
  .legend-box {
    border: 0.8pt solid #cbd5e1;
    background: #f8fafc;
    padding: 10px 12px;
    margin-bottom: 12px;
  }
  .legend-row {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    margin-top: 6px;
    font-size: 8.5pt;
  }
  .cover-foot {
    border-top: 1pt solid #cbd5e1;
    padding-top: 8px;
    display: flex;
    justify-content: space-between;
    font-size: 8pt;
    color: #475569;
  }

  /* Badges */
  .badge {
    display: inline-block;
    font-size: 7.1pt;
    font-weight: 800;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    padding: 1.5px 6px;
    border-radius: 2px;
    border: 0.7pt solid;
    white-space: nowrap;
  }
  .badge-ok {
    background: #ecfdf5;
    color: #065f46;
    border-color: #059669;
  }
  .badge-target {
    background: #fff7ed;
    color: #9a3412;
    border-color: #ea580c;
  }

  /* TOC */
  .toc-header {
    border-bottom: 2pt solid #1e3a5f;
    padding-bottom: 6px;
    margin-bottom: 12px;
  }
  .toc-header h1 {
    font-size: 16pt;
    font-weight: 800;
    color: #0f172a;
  }
  .toc-header p {
    font-size: 8.6pt;
    color: #475569;
    margin-bottom: 0;
  }
  .toc-row {
    display: flex;
    align-items: baseline;
    gap: 8px;
    padding: 8px 6px;
    border-bottom: 0.6pt solid #e2e8f0;
  }
  .toc-left {
    flex: 1;
  }
  .toc-title {
    font-size: 9.8pt;
    font-weight: 700;
    color: #0f172a;
  }
  .toc-bab {
    display: inline-block;
    background: #1e3a5f;
    color: #ffffff;
    font-size: 7.4pt;
    font-weight: 800;
    padding: 1px 5px;
    border-radius: 2px;
    margin-right: 5px;
  }
  .toc-sub {
    font-size: 8.1pt;
    color: #475569;
    margin-top: 2px;
  }
  .toc-page {
    font-size: 9pt;
    font-weight: 800;
    color: #1e3a5f;
    white-space: nowrap;
  }

  /* Chapters & Headings */
  .chapter-banner {
    background: #1e3a5f;
    color: #ffffff;
    padding: 10px 12px;
    border-radius: 2px;
    margin-bottom: 10px;
  }
  .chapter-kicker {
    font-size: 7.6pt;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: #cbd5e1;
    margin-bottom: 2px;
  }
  .chapter-banner h1 {
    font-size: 14pt;
    font-weight: 800;
    line-height: 1.24;
    color: #ffffff;
  }
  h2 {
    font-size: 10.4pt;
    font-weight: 800;
    color: #1e3a5f;
    border-bottom: 1.1pt solid #cbd5e1;
    padding-bottom: 2.5px;
    margin-top: 8px;
    margin-bottom: 5px;
    break-after: avoid;
    page-break-after: avoid;
  }
  h3 {
    font-size: 9.4pt;
    font-weight: 700;
    color: #0f172a;
    margin-top: 6px;
    margin-bottom: 3.5px;
    break-after: avoid;
    page-break-after: avoid;
  }

  /* Tables */
  table {
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 6px;
    font-size: 8.2pt;
  }
  th, td {
    border: 0.65pt solid #cbd5e1;
    padding: 3.5px 5.5px;
    text-align: left;
    vertical-align: top;
  }
  th {
    background: #f1f5f9;
    font-weight: 700;
    color: #0f172a;
  }
  tr {
    break-inside: avoid;
    page-break-inside: avoid;
  }

  /* Callouts */
  .callout {
    border: 0.8pt solid;
    border-left-width: 3.5pt;
    border-radius: 2px;
    padding: 5px 8px;
    margin-top: 5px;
    margin-bottom: 5px;
    font-size: 8.2pt;
    line-height: 1.38;
  }
  .callout-title {
    font-size: 7.9pt;
    font-weight: 800;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    margin-bottom: 3px;
  }
  .callout ul {
    margin-bottom: 0;
  }
  .callout-fast {
    background: #ecfdf5;
    border-color: #059669;
    color: #064e3b;
  }
  .callout-fast .callout-title {
    color: #065f46;
  }
  .callout-warn {
    background: #fff7ed;
    border-color: #ea580c;
    color: #7c2d12;
  }
  .callout-warn .callout-title {
    color: #9a3412;
  }
  .callout-danger {
    background: #fef2f2;
    border-color: #dc2626;
    color: #7f1d1d;
  }
  .callout-danger .callout-title {
    color: #991b1b;
  }

  /* 3-Step Concept Card */
  .concept-card {
    border: 0.8pt solid #cbd5e1;
    border-radius: 2px;
    margin-bottom: 5px;
    overflow: hidden;
  }
  .concept-head {
    background: #f8fafc;
    border-bottom: 0.7pt solid #cbd5e1;
    padding: 3.5px 7px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
  }
  .concept-title-wrap {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .concept-num {
    background: #1e3a5f;
    color: #ffffff;
    font-size: 6.9pt;
    font-weight: 800;
    padding: 1.5px 5px;
    border-radius: 2px;
  }
  .concept-title {
    font-size: 8.8pt;
    font-weight: 800;
    color: #0f172a;
  }
  .concept-grid {
    display: grid;
    grid-template-columns: 1fr 1fr 1fr;
  }
  .c-step {
    padding: 4.5px 6.5px;
    border-right: 0.6pt solid #e2e8f0;
    font-size: 7.75pt;
    line-height: 1.31;
  }
  .c-step:last-child {
    border-right: none;
  }
  .c-step-warn {
    background: #fffaf5;
  }
  .c-step-lbl {
    font-size: 7.4pt;
    font-weight: 800;
    text-transform: uppercase;
    color: #1e3a5f;
    margin-bottom: 3px;
  }
  .c-step-warn .c-step-lbl {
    color: #9a3412;
  }

  /* Math Box */
  .math-box {
    border: 0.8pt solid #94a3b8;
    background: #f8fafc;
    border-radius: 2px;
    padding: 7px 10px;
    margin-bottom: 8px;
    font-size: 8.4pt;
  }
  .math-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    border-bottom: 0.6pt solid #cbd5e1;
    padding-bottom: 3px;
    margin-bottom: 5px;
  }
  .math-title {
    font-weight: 800;
    color: #0f172a;
    font-size: 8.8pt;
  }
  .math-step {
    font-family: "Cascadia Code", "Consolas", "Courier New", monospace;
    font-size: 8.1pt;
    background: #ffffff;
    border: 0.5pt solid #cbd5e1;
    padding: 4px 7px;
    margin: 4px 0;
    white-space: pre-wrap;
    line-height: 1.42;
  }

  /* ASCII Diagram */
  .ascii-wrap {
    border: 0.8pt solid #cbd5e1;
    background: #f8fafc;
    border-radius: 2px;
    margin-bottom: 6px;
    overflow: hidden;
  }
  .ascii-cap {
    background: #e2e8f0;
    color: #0f172a;
    font-size: 7.5pt;
    font-weight: 800;
    padding: 3px 8px;
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }
  .ascii-pre {
    padding: 5px 8px;
    font-size: 7.2pt;
    line-height: 1.28;
    color: #0f172a;
    white-space: pre;
    overflow: hidden;
  }

  /* PCB Figure Grid */
  .fig-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    margin-bottom: 8px;
  }
  .fig-card {
    border: 0.8pt solid #cbd5e1;
    background: #ffffff;
    padding: 5px;
    text-align: center;
  }
  .fig-card img {
    width: 100%;
    max-height: 170px;
    object-fit: contain;
    display: block;
    margin: 0 auto 4px;
    border: 0.5pt solid #e2e8f0;
  }
  .fig-cap {
    font-size: 7.6pt;
    color: #334155;
    line-height: 1.32;
  }

  /* Q&A */
  .qa-item {
    border: 0.75pt solid #cbd5e1;
    border-radius: 2px;
    margin-bottom: 6px;
    overflow: hidden;
  }
  .qa-q {
    background: #f1f5f9;
    padding: 4.5px 8px;
    font-weight: 700;
    font-size: 8.6pt;
    color: #0f172a;
    border-bottom: 0.6pt solid #cbd5e1;
  }
  .qa-num {
    color: #1e3a5f;
    font-weight: 800;
    margin-right: 4px;
  }
  .qa-a {
    padding: 5px 8px;
    font-size: 8.3pt;
    color: #1e293b;
  }

  /* Dual Column Utility */
  .two-col {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }
</style>
</head>
<body>

  <!-- HALAMAN 1: SAMPUL BUKU SAKU -->
  <section class="cover">
    <div>
      <div class="cover-kicker">DOKUMEN BELAJAR PRIBADI PENGEMBANG · ENGINEERING HANDBOOK</div>
      <div class="cover-title">Buku Saku &amp; Panduan Teknis Lengkap Proyek ORION v2.0</div>
      <div class="cover-sub">OBD-II Diagnostic &amp; Telemetry Logger (Pendekatan Hardware, Firmware &amp; Uji Gudang)</div>

      <div class="cover-intro">
        <strong>Kenapa buku ini dibuat?</strong> Buku saku ini disusun khusus buat pegangan pribadi saat merakit,
        mengkalibrasi, men-debug, sampai menjawab pertanyaan teknisi kendaraan di gudang. Bahasa dibuat lugas
        seperti catatan mentor senior di meja solder: setiap komponen dijelaskan <em>apa fungsinya</em> (pakai analogi),
        <em>kenapa nilainya dipilih begitu</em>, dan <em>apa risikonya kalau lupa dipasang atau salah ukuran</em>.
      </div>

      <div class="cover-grid">
        <div class="cover-box">
          <div class="cover-box-title">Spesifikasi Referensi Proyek</div>
          <div class="cover-kv"><strong>Platform Logika:</strong> ESP32 DevKit V1 (30-Pin Base)</div>
          <div class="cover-kv"><strong>Firmware Acuan:</strong> ORION Firmware v1.6.0</div>
          <div class="cover-kv"><strong>Status Papan PCB:</strong> Matriks 70 x 50 mm (24 x 18)</div>
          <div class="cover-kv"><strong>Tahap Layout:</strong> Transisi Step 2.1 -&gt; Step 2.2</div>
          <div class="cover-kv"><strong>Antarmuka Mobil:</strong> OBD-II 5-Pin Aktif + 2x JST-XH 2-Pin</div>
          <div class="cover-kv"><strong>Sumber Daya:</strong> Aki +12V -&gt; Buck MP1584 (+3,3V Fix)</div>
        </div>
        <div class="cover-box">
          <div class="cover-box-title">Peta Baca Cepat Untuk Pengembang</div>
          <div class="cover-kv"><strong>Mau paham arsitektur?</strong> Baca Bab 1 &amp; Bab 4.</div>
          <div class="cover-kv"><strong>Mau cek nilai R, dioda &amp; MOSFET?</strong> Baca Bab 2 &amp; Bab 3.</div>
          <div class="cover-kv"><strong>Mau mulai menyolder?</strong> Baca Bab 5 + cek status Step 2.2.</div>
          <div class="cover-kv"><strong>Alat mati / ADC 0V / CAN buntu?</strong> Buka Bab 6.</div>
          <div class="cover-kv"><strong>Ditanya kepala gudang/teknisi?</strong> Hafalkan Bab 7.</div>
        </div>
      </div>

      <div class="legend-box">
        <div class="cover-box-title">Aturan Ketat Dokumen (Anti-Halusinasi: Fakta vs Target Uji)</div>
        <p style="font-size: 8.4pt; margin-bottom: 4px;">
          Buku ini memisahkan secara keras mana angka/hasil yang benar-benar sudah diukur di meja dan mana yang masih
          menunggu pengujian pada papan v2.0 Tahap A, B, atau C. Jangan pernah mengklaim hasil target uji sebagai data terukur sebelum dites langsung.
        </p>
        <div class="legend-row">
          <div>${badgeVerified("SUDAH TERVERIFIKASI")}</div>
          <div>Benar-benar sudah diuji secara fisik/komponen/meja pada bahan ORION v2.0 (contoh: <code>3,33 V @ 11,91 V</code>, sakelar Q1 <code>OFF 0,00 V / ON 3,33 V</code>, uji dioda 1N5819 &amp; AO3401A, modifikasi fisik RTC).</div>
        </div>
        <div class="legend-row">
          <div>${badgeTarget("TARGET UJI TAHAP A/B/C")}</div>
          <div>Masih berupa perhitungan desain, syarat rakit, atau agenda pengujian berikutnya (contoh: uji <code>12,6 V &amp; ±14 V</code>, cek/lepas terminasi CAN <code>120 Ohm</code>, ukur <code>Vgs Q2</code>, kalibrasi ADC 4-titik, ukur arus tidur <code>E5</code>).</div>
        </div>
      </div>

      ${renderBahayaH8(
        "PATUHI ATURAN EMAS H8 SEBELUM MENYENTUH KABEL",
        "<strong>DILARANG</strong> menghubungkan suplai <strong>+12V</strong> (aki kendaraan maupun power supply meja) bersamaan dengan kabel <strong>USB pemrograman</strong> ke ESP32 Base. Selalu pastikan hanya satu sumber daya aktif pada satu waktu.",
      )}
    </div>

    <div class="cover-foot">
      <span><strong>Edisi Referensi:</strong> ORION v2.0 Step 2.1 -&gt; 2.2 · Firmware v1.6.0</span>
      <span><strong>Target Pembaca:</strong> Internal Pengembang Proyek ORION</span>
    </div>
  </section>

  <!-- HALAMAN 2: DAFTAR ISI -->
  <section class="page-break">
    <div class="toc-header">
      <h1>Daftar Isi Buku Saku</h1>
      <p>Navigasi 7 bab inti: dari filosofi non-invasif hingga contekan menghadapi pertanyaan lapangan teknisi.</p>
    </div>

    <div>
      ${tocRows}
    </div>

    <div class="callout callout-fast" style="margin-top: 14px;">
      <div class="callout-title">Peta Konsep Wajib (Pola 3-Langkah dalam Buku Ini)</div>
      <p style="margin-bottom: 4px;">Seluruh 11 konsep kunci elektronika/otomotif berikut dijelaskan dengan pola tetap <strong>Apa + Analogi -> Kenapa di ORION -> Akibat Jika Salah/Hilang</strong>:</p>
      <div class="two-col" style="font-size: 8.1pt;">
        <div>
          <ul style="margin-bottom: 0;">
            <li>Bab 2: <strong>Time-Lag Fuse (F1)</strong>, <strong>Schottky Diode (D1)</strong></li>
            <li>Bab 2: <strong>TVS Diode (TVS1)</strong>, <strong>Common Ground</strong></li>
            <li>Bab 2: <strong>Decoupling Capacitor (C2, C1, C3)</strong></li>
            <li>Bab 3: <strong>MOSFET P-Channel (AO3401A)</strong>, <strong>High-Side Switching</strong></li>
          </ul>
        </div>
        <div>
          <ul style="margin-bottom: 0;">
            <li>Bab 3: <strong>Level Shifter NPN (Q3 2N3904)</strong></li>
            <li>Bab 3: <strong>Pull-Up Resistor (R3, R4)</strong> &amp; <strong>Pull-Down (R8)</strong></li>
            <li>Bab 4: <strong>Terminasi CAN 120 Ohm (WCMCU-230)</strong></li>
            <li>Bonus: Peta koordinat c1-c24 / r1-r18 &amp; kawat 22/24/30 AWG (Bab 5)</li>
          </ul>
        </div>
      </div>
    </div>

    <div class="callout callout-warn">
      <div class="callout-title">Status Fisik Saat Buku Ini Dicetak</div>
      <div class="callout-body">
        Desain layout PCB matriks sedang berada pada masa transisi dari <strong>Step 2.1 menuju Step 2.2</strong>
        (penyesuaian <em>keep-out</em> satu sisi papan adaptor 10 x 7,5 mm pada area <code>Q2/R4</code> serta jarak aman antara dua konektor
        <code>JST-XH 2-pin</code> di blok <code>J1</code>). Proses penyolderan menunggu layout Step 2.2 final dan kedatangan pesanan bahan.
      </div>
    </div>
  </section>

  <!-- BAB 1 -->
  <section class="page-break">
    <div class="chapter-banner">
      <div class="chapter-kicker">BAB 1 · ARSITEKTUR DASAR &amp; SIKLUS KERJA</div>
      <h1>Gambaran Besar, Filosofi Desain &amp; Siklus Kerja ORION v2.0</h1>
    </div>

    <p>
      Sebelum menyentuh besi solder, pegang dulu gambaran besarnya: <strong>ORION v2.0 bukan "alat modifikasi mobil"</strong>.
      Ia adalah pencatat data (<em>logger</em>) yang menumpang dengar secara sopan di soket diagnostik standar pabrik (OBD-II).
      Kapan pun kita mau, alat bisa dicabut dalam 3 detik dan mobil kembali 100% seperti kondisi keluar dari showroom.
    </p>

    <h2>1.1 Koneksi OBD-II Non-Invasif: Cukup 5 Pin, 11 Pin Dibiarkan Kosong</h2>
    <p>
      Soket OBD-II standar memang punya 16 lubang pin, karena di dunia otomotif pin-pin lain dipakai berbagai merek untuk protokol lawas (K-Line, J1850, atau pin khusus pabrikan). ORION v2.0 menerapkan prinsip <strong>ambil seperlunya saja</strong>: hanya <strong>5 pin aktif</strong> yang dihubungkan, sedangkan <strong>11 pin lainnya dibiarkan kosong melompong</strong> agar tidak mengganggu jalur rahasia atau jalur vendor lain di ECU.
    </p>

    <table>
      <thead>
        <tr>
          <th style="width: 14%;">Pin OBD-II</th>
          <th style="width: 24%;">Nama Sinyal</th>
          <th style="width: 26%;">Masuk ke Konektor PCB</th>
          <th style="width: 36%;">Peran di ORION v2.0</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>Pin 16</strong></td>
          <td><code>+12V Battery</code></td>
          <td><code>J_PWR</code> (Konektor Daya)</td>
          <td>Sumber daya langsung dari aki (tetap hidup walau kontak OFF) melewati sekering F1 500 mA.</td>
        </tr>
        <tr>
          <td><strong>Pin 4 &amp; Pin 5</strong></td>
          <td><code>Chassis &amp; Signal GND</code></td>
          <td><code>J_PWR</code> (Disatukan ke GND)</td>
          <td>Disatukan di sisi harness/konektor menjadi <strong>Common Ground</strong> referensi tunggal 0 V seluruh sistem.</td>
        </tr>
        <tr>
          <td><strong>Pin 6</strong></td>
          <td><code>CAN_H</code> (High)</td>
          <td><code>J_CAN</code> (Konektor CAN)</td>
          <td>Kabel positif sinyal diferensial CAN Bus menuju pin CANH modul WCMCU-230.</td>
        </tr>
        <tr>
          <td><strong>Pin 14</strong></td>
          <td><code>CAN_L</code> (Low)</td>
          <td><code>J_CAN</code> (Konektor CAN)</td>
          <td>Kabel pasangan sinyal diferensial CAN Bus menuju pin CANL modul WCMCU-230.</td>
        </tr>
        <tr>
          <td><strong>11 Pin Lain</strong></td>
          <td><code>1,2,3,7,8,9,10,11,12,13,15</code></td>
          <td>Tidak dipasang kabel</td>
          <td>Dibiarkan kosong total agar tidak ada risiko nyambung ke jalur K-Line atau bus internal khusus pabrikan.</td>
        </tr>
      </tbody>
    </table>

    <h2>1.2 Dua Konektor JST-XH 2-Pin (J_PWR vs J_CAN) &amp; Kabel Pita ±1 mm</h2>
    <p>
      Dari kabel OBD-II menuju PCB, jalurnya sengaja dipecah menjadi dua konektor terkunci (<em>locking connector</em>) <strong>JST-XH 2-pin yang terpisah</strong>: satu soket <code>J_PWR</code> (+12V &amp; GND), satu soket <code>J_CAN</code> (CAN_H &amp; CAN_L). Kenapa dipisah? Supaya jalur daya +12V punya jarak fisik terhadap jalur sinyal sensitif dan gampang dilepas per bagian saat uji meja.
    </p>

    ${renderWajibIngat(
      "DUA KONEKTOR JST-XH 2-PIN BISA TERTUKAR!",
      "Karena sama-sama memakai bodi konektor JST-XH 2-pin yang ukurannya identik, secara mekanis steker <code>J_PWR</code> bisa saja masuk ke soket <code>J_CAN</code> kalau kita lengah! <strong>Akibatnya fatal:</strong> tegangan +12V aki langsung menghantam jalur CAN_H/CAN_L dan bisa merusak transceiver WCMCU-230 hingga jalur CAN ECU kendaraan. <strong>Wajib:</strong> beri penanda warna dan label permanen yang sangat kontras (misal selongsong merah + tulisan <code>PWR +12V</code> vs selongsong biru/kuning + <code>CAN H/L</code>) di kedua ujung steker maupun PCB.",
    )}

    <p>
      Soal kabel luarnya: kabel pita OBD-II punya diameter luar sekitar <code>±1 mm</code>, dan inti konduktornya setara atau lebih tebal daripada kabel jumper Dupont (<code>±26-28 AWG</code>, bukan kawat super tipis <code>30 AWG</code>). Tapi pegang prinsip aman ini: <strong>selama diameter kawat aslinya belum benar-benar diukur jangka sorong minimal 0,40 mm (setara 26 AWG), arus aman lewat kabel itu wajib dibatasi dengan sekering 500 mA time-lag</strong>. Jangan buru-buru naik ke 1 A atau lebih hanya karena mengira "kabelnya kelihatan tebal".
    </p>

    <h2>1.3 Filosofi Termal Kabin: Kenapa Bebas LiPo / Li-Ion?</h2>
    <p>
      Mobil yang terparkir di bawah atap seng atau lapangan terbuka di gudang suhu kabinnya gampang menembus <strong>55-65 °C</strong>. Baterai isi ulang jenis LiPo atau Li-Ion yang biasa dipakai alat portable sangat rawan menggembung hingga bocor termal di suhu seperti itu. Karena itu, ORION v2.0 <strong>tidak memakai baterai isi ulang LiPo/Li-Ion sama sekali</strong>. Di dalam boks hanya ada satu baterai koin <code>CR2032</code> di modul RTC (itu pun jalur charger-nya sudah dimatikan secara fisik di Step modifikasi). Daya utama cukup meminjam aki mobil yang memang dirancang tahan hidup di kompartemen mesin/kabin.
    </p>

    <h2>1.4 Alur Lengkap 1 Siklus Kerja ORION v2.0 (Firmware v1.6.0)</h2>
    ${renderAsciiBox("Diagram Alur Teks: 1 Siklus Bangun -> Ukur -> Kirim -> Tidur", asciiSiklusKerja)}

    <h2>1.5 Peta Ringkas: Sudah Terverifikasi vs Masih Target Uji</h2>
    <table>
      <thead>
        <tr>
          <th style="width: 34%;">Item / Sub-Sistem</th>
          <th style="width: 22%;">Status Saat Ini</th>
          <th style="width: 44%;">Catatan Faktual Proyek ORION v2.0</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>Output Buck MP1584 @ input 11,91 V</td>
          <td>${badgeVerified("TERVERIFIKASI MEJA")}</td>
          <td>Terukur <code>3,33 V</code> tanpa beban (aman di toleransi 3,2-3,4 V).</td>
        </tr>
        <tr>
          <td>Sakelar CAN Q1 (GPIO26 aktif-LOW)</td>
          <td>${badgeVerified("TERVERIFIKASI MEJA")}</td>
          <td>Terukur <code>OFF = 0,00 V</code> dan <code>ON = 3,33 V</code>.</td>
        </tr>
        <tr>
          <td>Komponen D1 1N5819 &amp; AO3401A (Q1, Q2)</td>
          <td>${badgeVerified("TERVERIFIKASI KOMPONEN")}</td>
          <td>Drop D1 <code>0,15-0,35 V</code>; uji body diode D-S Q1/Q2 <code>~0,5 V</code> / balik <code>OL</code>.</td>
        </tr>
        <tr>
          <td>Modifikasi Fisik RTC ZS-042</td>
          <td>${badgeVerified("TERVERIFIKASI FISIK")}</td>
          <td>LED indikator daya &amp; rangkaian charger baterai koin CR2032 sudah dilepas.</td>
        </tr>
        <tr>
          <td>Layout PCB Step 2.1 -&gt; Step 2.2</td>
          <td>${badgeTarget("TRANSISI DESAIN")}</td>
          <td>Revisi keep-out 10 x 7,5 mm di Q2/R4 + jarak 2x JST-XH J1; belum disolder.</td>
        </tr>
        <tr>
          <td>MP1584 @ 12,6 V &amp; ±14 V (limit 100 mA)</td>
          <td>${badgeTarget("TARGET UJI TAHAP A/C")}</td>
          <td>Verifikasi kestabilan tegangan saat kondisi aki penuh dan pengisian alternator.</td>
        </tr>
        <tr>
          <td>Terminasi CAN 120 Ohm WCMCU-230</td>
          <td>${badgeTarget("TARGET UJI TAHAP B/C")}</td>
          <td>Jadwal cek fisik &amp; pelepasan resistor 120 Ohm sebelum menancap ke mobil.</td>
        </tr>
        <tr>
          <td>Vgs Q2 aktual, kalibrasi ADC &amp; Arus E5</td>
          <td>${badgeTarget("TARGET UJI TAHAP C")}</td>
          <td>Ukur Vgs, kalibrasi 4-titik ADC, dan ukur arus tidur via shunt R5 10 Ohm.</td>
        </tr>
      </tbody>
    </table>

    ${renderIntiCepat([
      "<strong>5 Pin Saja:</strong> Pin 16 (+12V), Pin 4 &amp; 5 (Common GND), Pin 6 (CAN_H), Pin 14 (CAN_L); 11 pin sisa kosong.",
      "<strong>Anti-Tukar Konektor:</strong> J_PWR dan J_CAN sama-sama JST-XH 2-pin, wajib label &amp; warna kontras.",
      "<strong>Sekering &amp; Kabel:</strong> Selama pita 1 mm belum diukur jangka sorong &gt;= 0,40 mm, sekering wajib 500 mA time-lag.",
      "<strong>Aman Panas Kabin:</strong> Nol baterai LiPo/Li-Ion, hanya koin CR2032 non-charging pada RTC.",
    ])}
  </section>

  <!-- BAB 2 -->
  <section class="page-break">
    <div class="chapter-banner">
      <div class="chapter-kicker">BAB 2 · JALUR DAYA &amp; PROTEKSI OTOMOTIF</div>
      <h1>Bedah Jalur Daya &amp; Proteksi (+12V ke +3,3V)</h1>
    </div>

    <p>
      Kelistrikan mobil jauh lebih "kasar" daripada adaptor charger HP di rumah. Saat aki penuh tegangannya sekitar <code>12,6 V</code>, saat mesin hidup naik ke <code>±14,4 V</code>, dan saat dinamo starter atau kompresor AC memutus mendadak bisa muncul paku lonjakan tegangan sesaat puluhan volt. Bab ini membedah bagaimana jalur masuk ORION v2.0 menyaring tegangan liar +12V menjadi <code>3,33 V</code> yang kalem untuk ESP32.
    </p>

    ${renderAsciiBox("Diagram Alur Jalur Daya (+12V OBD-II -> +12V_D -> VIN -> 3V3_MAIN)", asciiJalurDaya)}

    <h2>2.1 Lima Konsep Proteksi &amp; Pengaturan Daya (Pola 3-Langkah)</h2>

    ${renderConceptCard({
      num: "01",
      title: "Time-Lag Fuse (F1: 500 mA Slow-Blow)",
      badge: badgeTarget("SIAP PASANG TAHAP A"),
      apa: "Sekering pelindung arus berlebih dengan jeda tahan sesaat. <em>Analogi:</em> seperti petugas keamanan yang membiarkan orang berlari lewat 1 detik untuk mengejar pintu, tetapi langsung mencegat penuh bila ada kerumunan menyerbu terus-menerus.",
      kenapa:
        "Beban nominal ORION diperkirakan <code>±0,20-0,25 A</code>, namun saat ESP32 boot atau menyalakan Wi-Fi bisa menarik lonjakan arus singkat. Time-lag menahan lonjakan singkat itu agar tidak gampang putus palsu, tetapi memutus aman sebelum arus merusak kabel pita ±1 mm saat terjadi korsleting.",
      akibat:
        "Jika tidak dipasang: bila ada solderan jatuh atau PCB short, arus puluhan ampere dari aki mobil langsung membakar kabel pita hingga berisiko melelehkan konektor mobil. Jika diganti nilai terlalu besar (misal 5 A) dengan kabel 26-28 AWG, kabel yang bertindak sebagai sekering dan terbakar duluan.",
    })}

    ${renderConceptCard({
      num: "02",
      title: "Schottky Diode (D1: 1N5819 Seri)",
      badge: badgeVerified("TERUJI KOMPONEN: 0,15-0,35 V"),
      apa: "Katup satu arah untuk arus listrik dengan rugi-rugi tegangan sangat kecil. <em>Analogi:</em> gerbang tol searah yang hanya mau terbuka dari sisi Anoda ke Katoda; kalau mobil datang dari arah berlawanan, palangnya otomatis terkunci rapat.",
      kenapa:
        "Dipasang seri di awal setelah F1 untuk proteksi polaritas terbalik (+12V dan GND ketukar saat rakit/uji PSU). Dioda biasa seperti 1N4007 memakan drop tegangan <code>0,7 V</code>, sedangkan Schottky 1N5819 pada uji komponen hanya memakan <strong>≈ 0,15-0,35 V</strong> sehingga efisiensi tetap bagus.",
      akibat:
        "Jika dipasang terbalik: rangkaian tidak akan pernah mendapat tegangan (+12V_D tetap 0 V). Jika di-bypass tanpa D1 lalu polaritas sempat terbalik sekejap saja saat uji meja, chip MP1584 dan TVS1 langsung jebol terbakar.",
    })}

    ${renderConceptCard({
      num: "03",
      title: "TVS Diode (TVS1: P6KE18A Paralel ke GND)",
      badge: badgeTarget("PASANG DI TAHAP A"),
      apa: "Pelepas tekanan kilat (<em>Transient Voltage Suppressor</em>). <em>Analogi:</em> katup pengaman pada panci presto atau tanggul banjir: saat air setinggi normal (&lt; 15 V) katup diam tertutup rapat, tapi begitu ada ombak mendadak di atas 18 V, katup langsung membuang kelebihan air ke saluran pembuangan (GND).",
      kenapa:
        "Rel <code>+12V_D</code> hanya berhadapan langsung dengan input MP1584 dan Source Q2. P6KE18A (pita Katoda ke <code>+12V_D</code>, Anoda ke <code>GND</code>) menjaga lonjakan transien otomotif (<em>load dump</em> / induktif <code>&gt; 18 V</code>) dibuang cepat ke ground sebelum merusak regulator dan MOSFET.",
      akibat:
        "Jika tidak dipasang: alat tampak normal di meja PSU yang stabil, tetapi di mobil saat starter/solenoid memutus, lonjakan tegangan sesaat dapat menembus batas input IC MP1584 atau merusak gate MOSFET.",
    })}

    ${renderConceptCard({
      num: "04",
      title: "Common Ground (OBD Pin 4/5 -> U4 MP1584 -> Semua Modul)",
      badge: badgeVerified("TERKONEKSI DI DESAIN"),
      apa: "Satu patokan titik <code>0 Volt</code> bersama untuk seluruh rangkaian. <em>Analogi:</em> mengukur tinggi dua gedung harus diukur dari ketinggian permukaan laut yang sama; kalau patokan nol-nya beda, tinggi keduanya tidak bisa dibandingkan atau dihubungkan.",
      kenapa:
        "MP1584 yang dipakai bertipe <strong>non-isolasi (common ground)</strong>, menyatukan Pin 4 (Chassis GND) dan Pin 5 (Signal GND) OBD-II langsung ke busbar GND PCB, ESP32, WCMCU-230, RTC, dan pembagi ADC. Sinyal GPIO26, GPIO27, serta pembacaan tegangan aki di GPIO34 butuh referensi 0 V yang sama persis.",
      akibat:
        "Jika jalur ground putus atau tidak menyatu antar blok: pembacaan ADC ngawur, MOSFET gagal memicu (mengambang), komunikasi I2C/CAN korup, dan arus bisa mencari jalan balik liar melalui pin GPIO yang berisiko merusak ESP32.",
    })}

    ${renderConceptCard({
      num: "05",
      title: "Decoupling Capacitor (C2 100 uF di ESP32 Base + C1/C3 100 nF)",
      badge: badgeTarget("PASANG C2 DI BASE, C1/C3 TAHAP B"),
      apa: "Tangki air kecil cadangan tepat di samping keran. <em>Analogi:</em> saat keran dibuka tiba-tiba (ESP32 menyalakan radio Wi-Fi atau transceiver CAN), tekanan pipa utama tidak sempat anjlok karena tangki kecil di dekat keran langsung memasok air instan dalam sepersekian milidetik.",
      kenapa:
        "<code>C2 (100 uF)</code> berperan menyangga lonjakan arus mendadak rel <code>3,3 V</code> ESP32 agar tidak brownout/reset, sedangkan <code>C1 &amp; C3 (100 nF)</code> menyaring derau frekuensi tinggi pada ADC dan suplai CAN. <strong>Catatan lokasi penting:</strong> <code>C2</code> <strong>TIDAK dipasang di PCB matriks v2.0</strong>, melainkan ditaruh langsung di pin <code>V/G</code> pada ESP32 Base.",
      akibat:
        "Jika C2 absen atau ditaruh terlalu jauh lewat kabel panjang: ESP32 rawan restart sendiri (<em>brownout reset</em>) saat Wi-Fi aktif. Jika C1/C3 absen, hasil pembacaan ADC meloncat-loncat karena noise switching buck MP1584.",
    })}

    <h2>2.2 Rahasia Shunt R5 (10 Ohm) &amp; Header Jumper JP</h2>
    <p>
      Di antara node <code>+12V_D</code> dan pin <code>VIN</code> milik <code>MP1584</code>, ada resistor <code>R5 (10 Ohm)</code> paralel dengan jumper 2-pin <code>JP</code>:
    </p>
    <ul>
      <li><strong>Operasi normal:</strong> Jumper <code>JP</code> menutup jalur langsung (~0 Ohm) sehingga arus lewat <code>JP</code> tanpa drop tegangan di <code>R5</code>.</li>
      <li><strong>Saat ukur arus Deep Sleep (Uji E5 Tahap C):</strong> Cabut jumper <code>JP</code> agar seluruh arus lewat <code>R5 (10 Ohm)</code>; cukup ukur mV DC di kedua ujung <code>R5</code> lalu hitung <code>I = V_shunt / 10 Ohm</code> tanpa memutus rangkaian.</li>
    </ul>

    ${renderWajibIngat(
      "JUMPER JP WAJIB TERPASANG SAAT OPERASI NORMAL!",
      "Kalau jumper <code>JP</code> lupa dipasang saat operasi aktif (ketika Wi-Fi/ESP32 menarik arus sekitar <code>200-250 mA</code>), seluruh arus itu terpaksa melewati <code>R5 (10 Ohm)</code>. Akibatnya terjadi drop tegangan besar <code>0,25 A x 10 Ohm = 2,5 V</code> yang membuat <code>MP1584</code> kekurangan tegangan atau kepanasan pada resistor R5. Lepas <code>JP</code> <strong>hanya</strong> saat pengukuran arus tidur E5!",
    )}

    <h2>2.3 Status Uji Regulator U4 (MP1584 3,3V Fix)</h2>
    <table>
      <thead>
        <tr>
          <th style="width: 28%;">Kondisi Pengujian Input</th>
          <th style="width: 24%;">Status</th>
          <th style="width: 48%;">Data &amp; Kriteria Lulus</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>Input PSU <code>11,91 V</code> (tanpa beban)</td>
          <td>${badgeVerified("TERUJI MEJA")}</td>
          <td>Output tercatat <strong>3,33 V</strong> (masuk rentang toleransi aman 3,2-3,4 V untuk logika ESP32 3,3 V).</td>
        </tr>
        <tr>
          <td>Input <code>12,6 V</code> &amp; <code>±14 V</code> (limit arus PSU awal <code>100 mA</code>)</td>
          <td>${badgeTarget("TARGET UJI TAHAP A/C")}</td>
          <td>Dijadwalkan sebelum integrasi ke kendaraan guna memastikan output tetap di rentang 3,2-3,4 V saat aki penuh dan alternator aktif mengisi.</td>
        </tr>
      </tbody>
    </table>

    ${renderIntiCepat([
      "<strong>Urutan Proteksi Kiri:</strong> <code>+12V -&gt; F1 (500 mA) -&gt; D1 (1N5819) -&gt; +12V_D -&gt; TVS1 (&gt;18V ke GND) -&gt; R5//JP -&gt; U4</code>.",
      "<strong>Node +12V_D:</strong> Tegangan setelah D1 turun sedikit (drop uji <code>0,15-0,35 V</code>), masuk ke MP1584 dan ke sensor aki Q2.",
      "<strong>Aturan JP &amp; C2:</strong> <code>JP</code> wajib terpasang saat jalan (cabut hanya untuk ukur E5); <code>C2 100 uF</code> terpasang di ESP32 Base, bukan di PCB matriks.",
    ])}
  </section>

  <!-- BAB 3 -->
  <section class="page-break">
    <div class="chapter-banner">
      <div class="chapter-kicker">BAB 3 · POWER GATING &amp; KALKULASI PRESISI</div>
      <h1>Rahasia Anti-Kuras Aki (Bedah Q1, Q2, Q3 &amp; Rumus Praktisnya)</h1>
    </div>

    <p>
      Kenapa alat logger lain yang asal colok sering membuat aki mobil tekor saat diparkir beberapa hari? Karena dua "pencuri listrik diam-diam": pertama, modul transceiver CAN yang terus menyala dan mengirim detak ke bus mobil sehingga ECU mobil ikut gagal tidur; kedua, rangkaian pembagi tegangan resistor ke aki yang terus mengalirkan arus bocor 24 jam nonstop. ORION v2.0 memotong dua pencuri itu memakai strategi <strong>High-Side Power Gating</strong>.
    </p>

    <h2>3.1 Lima Konsep Sakelar MOSFET &amp; Penggeraknya (Pola 3-Langkah)</h2>

    ${renderConceptCard({
      num: "06",
      title: "MOSFET P-Channel (Q1 & Q2: AO3401A)",
      badge: badgeVerified("TERUJI DIODA BODY: 0,5V / OL"),
      apa: "Sakelar elektronik tanpa bagian bergerak yang menyambungkan sisi positif. <em>Analogi:</em> keran air ber-pegas terbalik: saat handle ditarik turun ke tegangan jauh lebih rendah daripada tekanan masuk (<code>Vgs</code> negatif, misal <code>-3,3 V</code> atau <code>-7,6 V</code>), keran terbuka lebar; saat handle sama tinggi dengan tekanan masuk (<code>Vgs = 0 V</code>), pegas menutup keran rapat.",
      kenapa:
        "AO3401A kecil (kemasan SOT-23 di atas papan adaptor) tapi hambatan dalamnya sangat kecil saat ON (rugi tegangan minimal) dan tahan hingga <code>±12 V</code> batas <code>Vgs</code>. Pada Q1 (di rel 3,3 V) pin GPIO ESP32 bisa langsung menyentuhnya; pada Q2 (di rel +12V_D) ia dibantu Q3.",
      akibat:
        "Jika kaki S-D-G tertukar (bukan <code>2-3-1</code>): arus langsung mengalir lewat dioda internal (<em>body diode</em>) tanpa bisa dimatikan! Akibatnya rangkaian CAN atau pembagi ADC terus menyala walau ESP32 memerintahkan mati.",
    })}

    ${renderConceptCard({
      num: "07",
      title: "High-Side Switching (Memutus Jalur Positif)",
      badge: badgeTarget("VERIFIKASI FUNGSI TAHAP C"),
      apa: "Memasang sakelar di kabel positif (sisi hulu beban), bukan memutus kabel ground. <em>Analogi:</em> mematikan lampu ruangan dengan memutus kabel fasa listriknya di sakelar dinding, bukan memutus pipa pembuangan/ground.",
      kenapa:
        "Jika kita memutus ground WCMCU-230 atau ground pembagi ADC (low-side), kabel positif +3,3V/+12V masih menempel! Akibatnya tegangan +12V/+3,3V itu bisa merembes masuk ke pin data ESP32 (<code>GPIO34</code>, <code>CRX</code>, <code>CTX</code>) melalui dioda proteksi pin mikrokontroler dan merusak ESP32 maupun membocorkan arus.",
      akibat:
        "Jika salah pasang menjadi low-side: saat 'dimatikan', Node M (GPIO34) justru ikut naik ke +12V penuh karena ground R2 terputus! Pin ESP32 yang maksimal 3,3 V langsung rusak seketika.",
    })}

    ${renderConceptCard({
      num: "08",
      title: "Level Shifter NPN / Gate Driver (Q3: 2N3904)",
      badge: badgeTarget("UJI E7 & Vgs TAHAP 0/C"),
      apa: "Penerjemah sinyal tegangan rendah menjadi tarikan tegangan tinggi. <em>Analogi:</em> anak kecil (ESP32 3,3 V) menekan tombol sakelar remote untuk membuka katup bendungan raksasa (Gate Q2 di 12 V) tanpa anak itu tersentuh tekanan air 12 V sama sekali.",
      kenapa:
        "Source Q2 duduk di <code>+12V_D</code>. Jika GPIO27 (maks 3,3 V) disambung langsung ke Gate Q2: saat GPIO27 HIGH (3,3 V), selisih ke 12 V masih -8,7 V (Q2 ON terus); saat GPIO27 LOW (0 V), tetap -12 V (Q2 masih ON terus), dan pin ESP32 pun terancam 12 V dari R4! Q3 NPN memisahkan kedua domain itu.",
      akibat:
        "Jika Q3 tidak dipasang lalu GPIO27 dihubungkan langsung ke rel Gate Q2: R4 pull-up +12V_D mengalir masuk ke pin ESP32 (batas 3,3 V) dan Q2 tidak akan pernah bisa dimatikan saat tidur.",
    })}

    ${renderConceptCard({
      num: "09",
      title: "Pull-Up Resistor (R3 47 kOhm & R4 47 kOhm)",
      badge: badgeTarget("PASANG DI CABANG A & B"),
      apa: "Resistor pengikat ke atap (rel tegangan sumber) saat posisi siaga. <em>Analogi:</em> pegas penutup pintu otomatis yang menjaga pintu selalu tertutup rapat kalau tidak ada yang mendorongnya.",
      kenapa:
        "<code>R3 (47 kOhm)</code> mengikat Gate Q1 ke <code>3V3_MAIN</code>; <code>R4 (47 kOhm)</code> mengikat Gate Q2 ke <code>+12V_D</code>. Saat ESP32 dalam kondisi reset atau Deep Sleep (di mana pin bisa mengambang/High-Z), R3 dan R4 memastikan <code>Vgs = 0 V</code> sehingga kedua MOSFET mati total.",
      akibat:
        "Jika R3 atau R4 tidak dipasang: Gate MOSFET seperti antena radio yang bisa menangkap muatan listrik statis, menyebabkan WCMCU-230 atau sensor aki berkedip menyala sendiri saat parkir.",
    })}

    ${renderConceptCard({
      num: "10",
      title: "Pull-Down Resistor (R8 100 kOhm di Basis Q3)",
      badge: badgeTarget("PASANG DI BASIS Q3"),
      apa: "Resistor pengikat ke lantai (GND). <em>Analogi:</em> pegas pengembali pedal gas ke posisi nol begitu kaki pengemudi diangkat atau mobil masih dalam fase start.",
      kenapa:
        "Selama ESP32 mengalami momen sepersekian detik saat mulai boot atau saat Deep Sleep ketika status <code>GPIO27</code> mengambang, <code>R8 (100 kOhm)</code> memastikan Basis Q3 ditarik mantap ke 0 V (GND) agar Q3 tidak salah menyala oleh gangguan derau atau arus bocor kecil.",
      akibat:
        "Jika R8 dihilangkan: saat pin GPIO27 mengambang, noise atau arus bocor kecil bisa memicu Basis Q3 menyala setengah (<em>linear region</em>), membuat pembagi aki terbaca bocor saat tidur.",
    })}

    <h2>3.2 Pengenalan Fisik Adaptor SOT-23 (AO3401A) &amp; Uji Dioda Body</h2>
    <p>
      Karena bodi asli AO3401A (SOT-23) sangat kecil untuk langsung ditancap ke PCB matriks berjarak lubang 2,54 mm, komponen disolder ke papan adaptor SOT-23 berukuran <strong>10 x 7,5 mm (tebal 1 mm)</strong> dengan baris 3 lubang pin di tepi ujung bawah berurutan <strong><code>2 - 3 - 1 = S - D - G</code></strong> (Source, Drain, Gate).
    </p>
    <ul>
      <li><strong>Cara cepat mengecek sebelum disolder</strong> (multimeter mode Dioda): sentuhkan <strong>probe merah di kaki D (pin 3)</strong> dan <strong>probe hitam di kaki S (pin 2)</strong> -> harus terbaca sekitar <strong><code>≈ 0,5 V</code></strong> (ini tegangan maju <em>body diode</em> internal P-Channel dari Drain ke Source). Lalu balik posisi probe (merah di S, hitam di D) -> layar wajib terbaca <strong><code>OL</code> (Open Loop)</strong>.</li>
      <li><strong>Status verifikasi:</strong> ${badgeVerified("TERVERIFIKASI KOMPONEN")} Q1 dan Q2 sudah lolos uji dioda body D-S dan bebas hubung singkat antarkaki pada papan adaptornya.</li>
    </ul>

    <h2>3.3 Cabang A: Sakelar Transceiver CAN (Q1 / GPIO26 Aktif-LOW)</h2>
    ${renderAsciiBox("Topologi Cabang A: Pemutus Rel 3V3_CAN Menuju WCMCU-230", asciiCabangA)}
    <ul>
      <li><strong>Kenapa Aktif-LOW?</strong> Karena Q1 tipe P-Channel di rel <code>3,3 V</code>: saat <code>GPIO26</code> mengirim <code>LOW (0 V)</code>, tegangan Gate 0 V lebih rendah 3,3 V dibanding Source (<code>Vgs = -3,3 V</code>), maka Q1 menyambung sempurna dan meloloskan <code>3V3_CAN = 3,33 V</code> ${badgeVerified("TERUJI MEJA")}. Saat tidur, ESP32 set <code>HIGH</code> (atau mengambang ditarik R3), sehingga <code>Vgs = 0 V</code> dan <code>3V3_CAN = 0,00 V</code> ${badgeVerified("TERUJI MEJA")}.</li>
      <li><strong>Manfaat ganda Cabang A:</strong> Bukan hanya menghemat konsumsi arus diam transceiver, memutus total daya WCMCU-230 ke <code>0,00 V</code> memastikan chip CAN tidak mampu mengirim frame maupun gangguan ke jalur CAN mobil, sehingga <strong>ECU mobil tidak terbangun di tengah malam saat parkir</strong>.</li>
    </ul>

    <h2>3.4 Cabang B: Sakelar Pembaca Tegangan Aki (Q2 &amp; Q3 / GPIO27 Aktif-HIGH)</h2>
    ${renderAsciiBox("Topologi Cabang B: Level Shifter Q3 + High-Side MOSFET Q2 + Pembagi R1/R2", asciiCabangB)}

    <h3>Tiga Perhitungan Langkah-demi-Langkah (Jangan Dihafal, Pahami Logikanya!)</h3>

    <div class="math-box avoid-break">
      <div class="math-head">
        <span class="math-title">Hitungan (a): Pembagi Tegangan ADC (R1 = 100 kOhm, R2 = 27 kOhm 1/8 W)</span>
        <span>${badgeTarget("KALIBRASI 4-TITIK TAHAP C")}</span>
      </div>
      <p style="margin-bottom: 4px;">Pin ADC ESP32 (<code>GPIO34</code>) maksimal aman di kisaran <code>3,3 V</code>. Tugas R1 (atas) dan R2 (bawah) mengecilkan tegangan 12-14,4 V menjadi di bawah 3,3 V dengan rasio tetap:</p>
      <div class="math-step">Rasio Pembagi = R2 / (R1 + R2) = 27 / (100 + 27) = 27 / 127 = 0,2126 (sekitar 21,26%)

1) Saat aki standar 12,0 V (nilai teoritis sebelum dikurangi drop D1):
   V_ADC = 12,0 V x (27 / 127) = 324 / 127 = 2,551 V  -->  dibulatkan 2,55 V  (AMAN &lt; 3,3 V!)

2) Saat mesin menyala / alternator mengisi 14,4 V:
   V_ADC = 14,4 V x (27 / 127) = 388,8 / 127 = 3,061 V -->  dibulatkan 3,06 V  (TETAP AMAN &lt; 3,3 V!)

3) Beban daya di R2 (cek ukuran 1/8 W = 125 mW):
   Arus pembagi pada 14,4 V = 14,4 V / 127.000 Ohm = 0,113 mA
   Daya panas di R2        = I^2 x R2 = (0,000113)^2 x 27.000 = 0,00035 W = 0,35 mW (&lt;&lt; 125 mW!)</div>
      <p style="font-size: 7.9pt; color: #334155; margin-bottom: 0;">
        <strong>Catatan anti-bingung:</strong> Di rangkaian asli, Q2 mengambil tegangan dari <code>+12V_D</code> (setelah drop dioda Schottky D1 sebesar <code>0,15-0,35 V</code>). Jadi hasil <code>2,55 V</code> dan <code>3,06 V</code> adalah batas atas teraman; nilai asli di Node M akan sedikit lebih rendah dan nanti dikompensasi presisi lewat <strong>kalibrasi ADC 4-titik di Tahap C</strong>.
      </p>
    </div>

    <div class="math-box avoid-break">
      <div class="math-head">
        <span class="math-title">Hitungan (b): Pembagi Bias Gate Q2 (R4 = 47 kOhm, R6 = 27 kOhm)</span>
        <span>${badgeTarget("UKUR ULANG Vgs DI TAHAP C")}</span>
      </div>
      <p style="margin-bottom: 4px;">Batas maksimum <code>Vgs</code> datasheet AO3401A adalah <strong>±12 V</strong>. Kalau Q3 menarik Gate Q2 langsung ke GND (tanpa R6), saat mobil di-charge 14,4 V selisihnya jadi <code>-14,4 V</code> (lewat batas!). Karena itu dipasang <code>R6 (27 kOhm)</code> membagi tegangan bersama <code>R4 (47 kOhm)</code> saat Q3 menyala (saturasi, <code>V_CE(sat) ≈ 0,1 V</code>):</p>
      <div class="math-step">Total R seri (R4 + R6) = 47 + 27 = 74 kOhm

1) Tegangan Titik Gate thd GND saat input +12V_D ~ 11,9 V (cocok uji E7):
   V_Gate = 11,9 x (27 / 74) + V_CE(sat)
          = 4,34 V ideal (riil dgn V_CE ~0,1 V terbaca ~4,4 V -> cocok uji E7)

2) Tegangan Gate-to-Source (Vgs = V_Gate - V_Source) pada 11,9 V:
   Vgs = -11,9 x (47 / 74) = -7,56 V  -->  sekitar -7,6 V  (AMAN &lt; ±12 V)

3) Tegangan Vgs saat alternator mengisi 14,4 V:
   Vgs = -(14,4 - 0,1) x (47 / 74) = -9,08 V  -->  sekitar -9,1 V (AMAN &lt; ±12 V)</div>
    </div>

    <div class="math-box avoid-break">
      <div class="math-head">
        <span class="math-title">Hitungan (c): Arus Bocor Pembagi Tegangan Saat Tidur (Q2 OFF)</span>
        <span>${badgeTarget("BUKTIKAN VIA E5 TAHAP C")}</span>
      </div>
      <div class="math-step">GPIO27 = LOW (0 V) -> R8 tarik Basis Q3 ke 0 V -> Q3 OFF (kolektor putus)
                  -> R4 tarik Gate Q2 ke +12V_D -> Vgs = 0 V -> Q2 CUTOFF (sakelar terbuka)
                  -> Tidak ada arus masuk R1 &amp; R2 -> ARUS BOCOR PEMBAGI TEGANGAN = 0 mA!</div>
    </div>

    ${renderIntiCepat([
      "<strong>Adaptasi SOT-23:</strong> Pin baris bawah adaptor 10 x 7,5 mm berurutan <code>2-3-1 = S-D-G</code>; uji dioda body merah D hitam S ≈ 0,5 V, dibalik OL.",
      "<strong>Cabang A (CAN):</strong> GPIO26 aktif-LOW -> ON = 3,33 V, OFF = 0,00 V (hemat aki + ECU tidak dibangunin).",
      "<strong>Cabang B (ADC):</strong> GPIO27 aktif-HIGH -> R1/R2 jaga ADC 2,55-3,06 V (&lt; 3,3 V); R4/R6 jaga Vgs di -7,6 V s.d. -9,1 V (&lt; ±12 V); saat tidur 0 mA.",
    ])}
  </section>

  <!-- BAB 4 -->
  <section class="page-break">
    <div class="chapter-banner">
      <div class="chapter-kicker">BAB 4 · LOGIKA 3,3V, CAN BUS &amp; REAL-TIME CLOCK</div>
      <h1>Komunikasi CAN Bus, Isu Terminasi 120 Ohm &amp; Modul RTC</h1>
    </div>

    <h2>4.1 Domain Logika 3,3V: ESP32 DevKit V1 (30-Pin Base) &amp; Jumper Atas JV1</h2>
    <p>
      Otak sistem adalah modul <strong>ESP32 DevKit V1</strong> yang duduk di atas papan soket <strong>30-Pin Base</strong>. Daya <code>3V3_MAIN</code> dari <code>MP1584</code> tidak disambung dari jalur bawah secara permanen, melainkan dikirim memakai satu kabel jumper atas bernama <strong><code>JV1</code> (±40 mm)</strong>. Kenapa pakai jumper atas yang bisa dicabut? Supaya saat merakit atau mengetes blok daya kiri/kanan di Tahap A &amp; B, modul ESP32 bisa diisolasi penuh dari tegangan suplai, sekaligus memudahkan pengukuran terpisah.
    </p>

    ${renderBahayaH8(
      "ATURAN EMAS H8 (WAJIB DIINGAT SEUMUR PROYEK!)",
      "<strong>DILARANG</strong> menghubungkan suplai <strong>+12V</strong> (kendaraan maupun PSU) dan kabel <strong>USB pemrograman</strong> ke ESP32 Base secara bersamaan! Saat USB tercolok, port komputer mensuplai daya 5V -> 3,3V melalui regulator bawaan DevKit/Base; jika rel <code>3V3_MAIN</code> dari MP1584 (+12V) ikut aktif bersamaan, dua regulator saling dorong beda tegangan (plus potensi ground loop lewat laptop ke bodi mobil) yang berisiko merusak regulator papan maupun port USB komputer.",
    )}

    <h3>Peta Lengkap Pin GPIO ESP32 di ORION v2.0</h3>
    <table>
      <thead>
        <tr>
          <th style="width: 14%;">Pin ESP32</th>
          <th style="width: 22%;">Nama Sinyal</th>
          <th style="width: 24%;">Terhubung ke Modul</th>
          <th style="width: 40%;">Arah &amp; Logika Kerja</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><code>GPIO4</code></td>
          <td><code>CRX</code></td>
          <td>WCMCU-230 (<code>CANRX / CRX</code>)</td>
          <td>Input dari transceiver CAN ke ESP32 (terima frame CAN bus).</td>
        </tr>
        <tr>
          <td><code>GPIO5</code></td>
          <td><code>CTX</code></td>
          <td>WCMCU-230 (<code>CANTX / CTX</code>)</td>
          <td>Output dari ESP32 ke transceiver CAN (request baca pasif).</td>
        </tr>
        <tr>
          <td><code>GPIO21</code></td>
          <td><code>I2C SDA</code></td>
          <td>RTC ZS-042 (<code>SDA</code>)</td>
          <td>Komunikasi data dua arah I2C baca/atur jam &amp; jadwal alarm.</td>
        </tr>
        <tr>
          <td><code>GPIO22</code></td>
          <td><code>I2C SCL</code></td>
          <td>RTC ZS-042 (<code>SCL</code>)</td>
          <td>Detak sinkronisasi I2C dari ESP32 ke modul RTC DS3231.</td>
        </tr>
        <tr>
          <td><code>GPIO26</code></td>
          <td><code>CAN_EN</code></td>
          <td>Gate Q1 (AO3401A)</td>
          <td>Output <strong>Aktif-LOW</strong>: LOW = 3V3_CAN ON; HIGH/tidur = 0,00 V OFF.</td>
        </tr>
        <tr>
          <td><code>GPIO27</code></td>
          <td><code>ADC_TRIG</code></td>
          <td>R7 -&gt; Basis Q3 (2N3904)</td>
          <td>Output <strong>Aktif-HIGH</strong>: HIGH = Q2 ON baca aki; LOW = Q2 OFF (0 mA).</td>
        </tr>
        <tr>
          <td><code>GPIO32</code></td>
          <td><code>RTC_SQW</code></td>
          <td>RTC ZS-042 (<code>SQW/INT</code>)</td>
          <td>Input interupsi bangun (<em>EXT0</em>) ketika alarm jadwal DS3231 berbunyi.</td>
        </tr>
        <tr>
          <td><code>GPIO34</code></td>
          <td><code>ADC_OUT / Node M</code></td>
          <td>Pembagi R1/R2 + Filter C1</td>
          <td>Input analog murni (input-only pin) baca skala tegangan aki (2,55-3,06 V).</td>
        </tr>
      </tbody>
    </table>

    <h2>4.2 Transceiver CAN WCMCU-230 (SN65HVD230) &amp; Isu Terminasi 120 Ohm</h2>
    <p>
      ESP32 tidak bisa disambung langsung ke kabel CAN_H / CAN_L mobil (yang bekerja secara diferensial) karena chip ESP32 hanya mengeluarkan sinyal logika tunggal 3,3 V pada <code>CRX (GPIO4)</code> &amp; <code>CTX (GPIO5)</code>. Modul <strong>WCMCU-230 (SN65HVD230)</strong> bertindak sebagai penerjemah fisik di antara keduanya. Pada Firmware v1.6.0, ORION berjalan pada <strong>bitrate standar 500 kbps</strong> (bisa disesuaikan di konfigurasi bila ada unit berbeda) dengan batasan ketat: hanya memakai <strong>mode baca pasif / diagnostik baca (Mode 0x01 &amp; Mode 0x03)</strong>, <em>tanpa perintah tulis atau hapus memori ECU (Mode 0x04)</em>.
    </p>

    ${renderAsciiBox("Masalah Klasik Modul WCMCU-230: Jebakan Resistor Terminasi 120 Ohm", asciiCanBus)}

    ${renderConceptCard({
      num: "11",
      title: "Terminasi CAN 120 Ohm (Wajib Cek/Lepas di Tahap B/C)",
      badge: badgeTarget("TARGET CEK & LEPAS TAHAP B/C"),
      apa: "Resistor peredam pantulan sinyal di ujung kabel data berkecepatan tinggi. <em>Analogi:</em> seperti peredam busa di dua ujung lorong studio agar suara teriakan terdengar jelas dan tidak memantul jadi gema.",
      kenapa:
        "Standar jaringan CAN mobil memang punya 2 ujung kabel (masing-masing <code>120 Ohm</code>) yang terhubung paralel sehingga resistansi bus mobil normal terbaca <code>120 // 120 = 60 Ohm</code>. Modul WCMCU-230 rakitan pabrik umumnya sudah memasang satu resistor <code>120 Ohm</code> di PCB kecilnya. Karena ORION hanya menjadi <em>node sadap di tengah jalan</em>, kita <strong>tidak boleh menambah beban 120 Ohm ketiga</strong>.",
      akibat:
        "Jika resistor 120 Ohm bawaan WCMCU-230 dibiarkan tetap menempel saat dicolok ke mobil: resistansi paralel turun jadi <code>1 / (1/60 + 1/120) = 1 / (3/120) = 40 Ohm</code>! Driver CAN ECU mobil kewalahan mengayunkan beda tegangan CAN_H vs CAN_L, yang berisiko memicu error komunikasi CAN atau lampu peringatan ECU. Wajib dicek multimeter dan dilepas pada Tahap B/C sebelum uji kendaraan!",
    })}

    <h2>4.3 Modul RTC ZS-042 (DS3231) &amp; Modifikasi Fisik yang Sudah Dilakukan</h2>
    <p>
      Modul <strong>ZS-042 (DS3231)</strong> adalah jam digital presisi tinggi dengan baterai koin <code>CR2032</code> agar waktu log tetap akurat dan ESP32 bisa dibangunkan tepat waktu lewat sinyal <code>SQW -&gt; GPIO32</code> (SDA di <code>GPIO21</code>, SCL di <code>GPIO22</code>). Modul ZS-042 bawaan pasar punya dua penyakit bawaan yang <strong>sudah dimodifikasi fisik</strong> ${badgeVerified("TERVERIFIKASI FISIK")}:
    </p>
    <ul>
      <li><strong>Lampu LED power dilepas fisik:</strong> LED merah bawaan membuang arus beberapa miliampere terus-menerus selama modul mendapat <code>3V3_MAIN</code>; mencopot LED langsung menghemat energi statis secara permanen.</li>
      <li><strong>Rangkaian pengisi (charger) baterai koin dilepas fisik:</strong> Rangkaian kecil (dioda + resistor 200 Ohm) di modul ZS-042 awalnya didesain untuk baterai isi ulang LIR2032 3,6 V. Saat kita pasang koin standar <strong>CR2032 (non-rechargeable)</strong> lalu modul disuplai 3,3 V terus, rangkaian charger berisiko memaksa pengisian balik ke baterai koin yang bisa menyebabkan korosi/kembung di suhu panas kabin. Dengan memutus rangkaian charger tersebut, CR2032 hanya menyokong jam secara aman.</li>
    </ul>

    ${renderIntiCepat([
      "<strong>H8 Harga Mati:</strong> Jangan pernah mencolok USB pemrograman bersamaan dengan suplai +12V.",
      "<strong>CAN Aman:</strong> WCMCU-230 (GPIO4/GPIO5) berjalan pasif/baca (Mode 0x01/0x03) di 500 kbps; cek &amp; lepas 120 Ohm sebelum ke mobil.",
      "<strong>RTC Siap Tempur:</strong> ZS-042 (GPIO21/22/32) sudah bersih dari LED power dan charger koin CR2032.",
    ])}
  </section>

  <!-- BAB 5 -->
  <section class="page-break">
    <div class="chapter-banner">
      <div class="chapter-kicker">BAB 5 · PERAKITAN FISIK &amp; KONSTRUKSI MEKANIS</div>
      <h1>Panduan Perakitan PCB, Pemilihan Kawat &amp; Keputusan Mekanis</h1>
    </div>

    <h2>5.1 Membaca Koordinat PCB Matriks 70 x 50 mm (Grid 24 x 18) &amp; Aturan Balik Papan</h2>
    <p>
      PCB ORION v2.0 dibangun di atas perfboard/PCB matriks berukuran <strong>70 x 50 mm</strong> dengan area grid aktif <strong>24 kolom x 18 baris</strong> (jarak antar lubang standar <code>2,54 mm</code>):
    </p>
    <ul>
      <li><strong>Kolom (<code>c1</code> s.d. <code>c24</code>):</strong> dihitung dari <strong>kiri ke kanan</strong> ketika melihat papan dari sisi atas (sisi komponen).</li>
      <li><strong>Baris (<code>r1</code> s.d. <code>r18</code>):</strong> dihitung dari <strong>atas ke bawah</strong>.</li>
      <li><strong>Aturan Wajib Membalik Papan (Poros Vertikal):</strong> Saat membalik PCB untuk menyolder jalur di sisi bawah, bayangkan membalik <strong>halaman buku ke samping (poros vertikal)</strong>! Dengan cara ini, baris <code>r1</code> tetap berada di paling atas dan <code>r18</code> tetap di bawah, sedangkan kolom yang bertukar posisi (<code>c1</code> yang tadinya di kiri atas kini ada di kanan atas, dan <code>c24</code> kini ada di kiri atas), tepat cocok dengan gambar referensi <em>Tampak Bawah Cermin</em>.</li>
    </ul>

    ${renderAsciiBox("Ilustrasi Membalik Papan PCB Seperti Halaman Buku (Jangan Diputar Atas-Bawah!)", asciiBalikPapan)}

    <div class="fig-grid avoid-break">
      <div class="fig-card">
        ${pcbTopUri ? `<img src="${pcbTopUri}" alt="Foto PCB v2.0 Step 2.1 tampak atas" />` : `<div style="padding:20px;">[Gambar PCB Tampak Atas Step 2.1]</div>`}
        <div class="fig-cap"><strong>Referensi Visual Step 2.1 (Tampak Atas):</strong> Penempatan blok daya kiri, modul, dan header. <em>Catatan:</em> sedang transisi ke Step 2.2 (keep-out Q2/R4 &amp; jarak J1).</div>
      </div>
      <div class="fig-card">
        ${pcbBottomUri ? `<img src="${pcbBottomUri}" alt="Foto PCB v2.0 Step 2.1 tampak bawah cermin" />` : `<div style="padding:20px;">[Gambar PCB Tampak Bawah Cermin Step 2.1]</div>`}
        <div class="fig-cap"><strong>Referensi Visual Step 2.1 (Tampak Bawah Cermin):</strong> Acuan baca sisi solder setelah PCB dibalik ke samping seperti halaman buku.</div>
      </div>
    </div>

    ${renderWajibIngat(
      "STATUS LAYOUT SAAT INI: TRANSISI STEP 2.1 -> STEP 2.2",
      "Desain perakitan sedang dalam penyesuaian dari <strong>Step 2.1 ke Step 2.2</strong>: merapikan zona bebas komponen (<em>keep-out</em>) satu sisi untuk papan adaptor SOT-23 (<code>10 x 7,5 mm</code>) di area <code>Q2 / R4</code> dan jarak aman antara 2 konektor <code>JST-XH 2-pin</code> di <code>J1</code>. <strong>Jangan menyolder dulu</strong> sebelum gambar Step 2.2 final terkunci dan pesanan bahan tiba lengkap!",
    )}

    <h2>5.2 Panduan Pemilihan Ukuran Kawat &amp; Tips Solder Anti-Pad Terangkat</h2>
    <table>
      <thead>
        <tr>
          <th style="width: 24%;">Jenis Kawat</th>
          <th style="width: 34%;">Area Pakai di PCB v2.0</th>
          <th style="width: 42%;">Alasan Teknis Pemilihan</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>22 AWG Email</strong><br />(Tembaga tebal berenamel)</td>
          <td>Busbar <code>GND</code> utama (baris <code>r1</code> &amp; cincin <code>c24</code>), serta 4 pilar kaki <code>MP1584</code> (tinggi <code>3-4 mm</code>).</td>
          <td>Membawa seluruh arus balik gabungan sistem dengan jatuh tegangan minimal, sekaligus cukup kaku secara mekanis menopang papan MP1584 setinggi 3-4 mm.</td>
        </tr>
        <tr>
          <td><strong>24 AWG Email</strong><br />(Tembaga sedang berenamel)</td>
          <td>Busbar baris <code>r18</code>, riser kolom <code>c2</code>, seluruh jalur rel daya, dan jumper atas <code>JV1 (±40 mm)</code>.</td>
          <td>Kuat menghantarkan arus daya cabang (hingga ±0,25 A dengan margin lega) namun masih cukup lentur ditekuk rapi menyusuri grid 2,54 mm.</td>
        </tr>
        <tr>
          <td><strong>30 AWG Wire-Wrap</strong><br />(Tunggal berisolasi Kynar/PVC)</td>
          <td>Seluruh jalur sinyal bawah (I2C, CAN RX/TX, kontrol gate, ADC).</td>
          <td>Super tipis sehingga susunan kabel di sisi bawah tetap rata (menjaga ruang kolong <strong>≤ 2,5 mm</strong> agar PCB duduk rata di dalam kotak), dan isolasinya tahan panas solder.</td>
        </tr>
      </tbody>
    </table>

    <div class="callout callout-fast avoid-break">
      <div class="callout-title">Teknik Praktis Solder Kawat Email &amp; Perfboard Murah</div>
      <ul>
        <li><strong>Kerik secukupnya saja:</strong> Kupas lapisan enamel kawat email hanya <strong>1,5-2 mm</strong> tepat di titik yang mau disolder memakai cutter/amplas halus. Sisa badan kawat biarkan terbungkus email agar tidak korsleting bila menyentuh jalur sebelahnya.</li>
        <li><strong>Flux &amp; Tinning dulu:</strong> Oleskan sedikit flux pada ujung kawat yang sudah dikerik, lalu lapis tipis timah (<em>tinning</em>) sebelum menempelkannya ke lubang PCB agar sambungan langsung matang seketika.</li>
        <li><strong>Sayangi pad perfboard:</strong> Perfboard kertas/fenolik standar mudah mengelupas jika dipanasi terlalu lama! Tempel ujung solder maksimal 2-3 detik cukup sampai timah mengalir mengkilap.</li>
      </ul>
    </div>

    <h2>5.3 Empat Keputusan Mekanis Penting (Biar Tidak Bingung Mengapa Dibuat Begitu)</h2>
    <table>
      <thead>
        <tr>
          <th style="width: 28%;">Keputusan Mekanis</th>
          <th style="width: 72%;">Alasan Desain &amp; Dampak di Meja Rakit</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>1. R2 (27 kOhm) wajib ukuran 1/8 W</strong></td>
          <td>Letaknya tepat menjembatani kolom <code>c22</code> ke header kolom <code>c23</code> yang jaraknya hanya <strong>1 pitch (2,54 mm)</strong>! Resistor 1/4 W badannya kegemukan untuk berdiri/rebah rapi di jarak 2,54 mm, sedangkan disipasi daya R2 cuma 0,35 mW (jauh di bawah batas 125 mW milik 1/8 W).</td>
        </tr>
        <tr>
          <td><strong>2. Cabut 2 pin header c23 (r7 &amp; r9) + housing rata / heat-shrink 2 mm</strong></td>
          <td>Strip header <code>1x14</code> di kolom <code>c23</code> sengaja dicabut 2 pinnya pada posisi baris <code>r7</code> dan <code>r9</code> untuk menciptakan jarak aman isolasi/ruang kabel, dipadukan housing konektor multi-way yang rata atau dibungkus selongsong susut panas (<em>heat-shrink</em>) 2 mm agar rapi anti-senggol.</td>
        </tr>
        <tr>
          <td><strong>3. Opsi C3 (100 nF) disolder rebah di bawah WCMCU-230</strong></td>
          <td>Tersedia opsi menyolder kapasitor keramik <code>C3 (100 nF)</code> rebah di sisi bawah langsung menjembatani pad <code>GND</code> dan <code>3V3_CAN</code> milik WCMCU-230. Makin pendek jarak kapasitor ke pin IC transceiver, makin optimal kemampuannya meredam derau switching frekuensi tinggi.</td>
        </tr>
        <tr>
          <td><strong>4. Isolasi Kapton &amp; 2 pilar penyangga ±8,5 mm</strong></td>
          <td>Pita <strong>Kapton</strong> tahan panas dipasang di dua tempat rawan: di bawah perut modul <code>MP1584</code> dan di atas permukaan chip <code>Q1</code> yang sebagian badannya masuk ke kolong modul <code>WCMCU-230</code>. Di atasnya, WCMCU-230 ditopang <strong>2 pilar non-konduktif ±8,5 mm</strong> agar tetap kokoh melawan getaran kabin tanpa menimpa Q1.</td>
        </tr>
      </tbody>
    </table>

    ${renderIntiCepat([
      "<strong>Balik Papan:</strong> Balik samping kanan-kiri seperti halaman buku (baris r tetap, kolom c bertukar kiri-kanan).",
      "<strong>Tiga Kawat:</strong> 22 AWG (GND/pilar), 24 AWG (daya &amp; JV1 ±40 mm), 30 AWG wire-wrap (sinyal bawah kolong &le; 2,5 mm).",
      "<strong>Presisi Mekanis:</strong> R2 1/8 W untuk pitch 2,54 mm, cabut pin r7 &amp; r9 di c23, Kapton bawah MP1584 &amp; atas Q1, tunggu Step 2.2 final.",
    ])}
  </section>

  <!-- BAB 6 -->
  <section class="page-break">
    <div class="chapter-banner">
      <div class="chapter-kicker">BAB 6 · PROSEDUR PENGUJIAN, TROUBLESHOOTING &amp; KESELAMATAN</div>
      <h1>Pengujian Bertahap (Tahap 0-C), Troubleshooting &amp; Aturan H8</h1>
    </div>

    <p>
      Jangan pernah menyolder semua modul sekaligus lalu langsung colok +12V! Kerusakan komponen paling sering terjadi karena satu titik korsleting kecil menghancurkan ESP32 yang sudah terpasang. Ikuti gerbang bertahap dari <strong>Tahap 0 sampai Tahap C</strong> secara berurutan.
    </p>

    ${renderAsciiBox("Peta Jalan Gerbang Uji: Jangan Lompat Tahap Sebelum Gerbang Sebelumnya Lolos", asciiTahapUji)}

    <h2>6.1 Ringkasan Gerbang Tahap 0 sampai Tahap C</h2>
    <table>
      <thead>
        <tr>
          <th style="width: 14%;">Tahap</th>
          <th style="width: 28%;">Pekerjaan Rakit</th>
          <th style="width: 34%;">Uji Wajib di Gerbang Ini</th>
          <th style="width: 24%;">Status</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>Tahap 0</strong><br />(Pra-Rakit)</td>
          <td>Inspeksi komponen lepas di meja (belum sentuh PCB matriks).</td>
          <td>Cek nilai semua resistor, uji D1 1N5819 (<code>0,15-0,35 V</code>), uji diode body AO3401A (<code>~0,5 V / OL</code>), dan uji E7 level shifter Q3 2N3904 di breadboard.</td>
          <td>${badgeVerified("D1, Q1/Q2 & Q3 OK")}<br />${badgeTarget("CEK R & BAHAN BARU")}</td>
        </tr>
        <tr>
          <td><strong>Tahap A</strong><br />(Blok Daya Kiri)</td>
          <td>Rakit <code>J_PWR</code>, <code>F1</code>, <code>D1</code>, <code>TVS1</code>, <code>R5</code>, <code>JP</code>, dan <code>U4 (MP1584)</code> di 4 pilar 3-4 mm (tanpa ESP32/CAN/RTC).</td>
          <td><strong>Uji A:</strong> Cek tidak ada short +12V ke GND sebelum dialiri listrik; aliri PSU batas arus awal <strong>100 mA</strong>, uji di 12,6 V &amp; ±14 V, pastikan <code>3V3_MAIN</code> di rentang 3,2-3,4 V.</td>
          <td>${badgeVerified("3,33V @ 11,91V")}<br />${badgeTarget("UJI 12,6V & ±14V")}</td>
        </tr>
        <tr>
          <td><strong>Tahap B</strong><br />(Blok Kanan)</td>
          <td><strong>Pasang jumper JV1 dulu</strong>, lalu rakit blok kanan (<code>Q1</code>, <code>Q2</code>, <code>Q3</code>, <code>R1-R8</code>, <code>C1/C3</code>, header modul, soket <code>J_CAN</code>).</td>
          <td><strong>Uji B (TANPA DAYA &amp; TANPA MODUL):</strong> Cek penuh kontinuitas &amp; isolasi (beep tester multimeter) pada seluruh net sisi bawah dan atas.</td>
          <td>${badgeTarget("TARGET UJI TAHAP B")}</td>
        </tr>
        <tr>
          <td><strong>Tahap C</strong><br />(Integrasi)</td>
          <td>Cek/lepas terminasi <code>120 Ohm</code> di WCMCU-230, pasang modul ke header (ingat Kapton &amp; C2 di Base), uji berurutan.</td>
          <td>Ukur ulang <code>Vgs Q2</code> (harus aman di rentang <code>-7,6 V</code> s.d. <code>-9,1 V</code>), kalibrasi ADC 4-titik, ukur arus tidur <strong>E5</strong> melintasi shunt <code>R5</code> (jumper JP dilepas sementara).</td>
          <td>${badgeTarget("TARGET UJI TAHAP C")}</td>
        </tr>
      </tbody>
    </table>

    <h2>6.2 Daftar Cek Uji B (Kontinuitas &amp; Isolasi Tanpa Daya/Modul)</h2>
    <table>
      <thead>
        <tr>
          <th style="width: 50%;">WAJIB BUNYI (Kontinuitas ~0 Ohm)</th>
          <th style="width: 50%;">HARAM BUNYI (Harus Terisolasi / MOhm)</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>Pin GND <code>J_PWR</code> &lt;-&gt; Busbar <code>r1</code> &amp; cincin <code>c24</code> &lt;-&gt; GND U4, Base ESP32, RTC, WCMCU-230, Emitor Q3, R2, C1, C3.</td>
          <td><code>+12V</code> / <code>+12V_D</code> &lt;-&gt; <code>GND</code> (termasuk antar dua pin di dalam soket J_PWR maupun TVS1).</td>
        </tr>
        <tr>
          <td>Pin +12V <code>J_PWR</code> &lt;-&gt; <code>F1</code> &lt;-&gt; Anoda <code>D1</code>; Katoda <code>D1 (+12V_D)</code> &lt;-&gt; Katoda <code>TVS1</code> &lt;-&gt; <code>R5//JP</code> &lt;-&gt; <code>VIN MP1584</code> &lt;-&gt; Source <code>Q2</code> &lt;-&gt; <code>R4</code>.</td>
          <td><code>3V3_MAIN</code> / <code>3V3_CAN</code> &lt;-&gt; <code>GND</code> (baik sebelum maupun sesudah jumper JV1 terpasang).</td>
        </tr>
        <tr>
          <td>Output <code>U4</code> &lt;-&gt; Source <code>Q1</code> &lt;-&gt; <code>R3</code> &lt;-&gt; VCC RTC ZS-042 &lt;-&gt; <code>JV1</code> &lt;-&gt; pin 3V3 ESP32 Base.</td>
          <td><code>+12V / +12V_D</code> &lt;-&gt; <code>3V3_MAIN / 3V3_CAN</code> (jika bunyi, fatal untuk ESP32!).</td>
        </tr>
        <tr>
          <td>Drain <code>Q1</code> &lt;-&gt; <code>3V3_CAN</code> WCMCU-230 (dengan <code>C3</code> &amp; <code>GND</code> tidak short).</td>
          <td><code>CAN_H</code> &lt;-&gt; <code>CAN_L</code>, serta semua pin <code>J_CAN</code> tidak boleh bunyi ke <code>+12V</code>, <code>3,3V</code>, maupun <code>GND</code> (saat modul lepas).</td>
        </tr>
        <tr>
          <td>Drain <code>Q2</code> &lt;-&gt; <code>R1 (100k)</code> -&gt; <code>Node M (R1/R2/C1)</code> &lt;-&gt; pin header <code>GPIO34</code>.</td>
          <td>Antarkaki adaptor SOT-23 <code>S-D-G (2-3-1)</code> pada Q1 &amp; Q2 (kecuali lewat jalur R3/R4 saat ohmmeter, cek bebas bridge timah).</td>
        </tr>
        <tr>
          <td>Jalur logika per pin tanpa saling menempel: <code>GPIO26-&gt;Gate Q1</code>, <code>GPIO27-&gt;R7-&gt;Basis Q3</code>, <code>GPIO4/5-&gt;CRX/CTX</code>, <code>GPIO21/22/32-&gt;SDA/SCL/SQW</code>.</td>
          <td>Pin GPIO bertetangga pada header c23 &amp; ESP32 Base saling berbunyi/short satu sama lain.</td>
        </tr>
      </tbody>
    </table>

    <h2>6.3 Tabel Troubleshooting Cepat &amp; Tindakan Darurat Lapangan</h2>
    <table>
      <thead>
        <tr>
          <th style="width: 24%;">Gejala Saat Pengujian</th>
          <th style="width: 34%;">Kemungkinan Penyebab Terbesar</th>
          <th style="width: 42%;">Langkah Cek Paling Cepat</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>MP1584 tidak keluar 3,3 V</strong> (0 V di 3V3_MAIN)</td>
          <td>Jumper <code>JP</code> belum dipasang, dioda <code>D1</code> terpasang terbalik, sekering <code>F1</code> putus, atau polaritas kabel input +12V/GND tertukar.</td>
          <td>Cabut kabel daya! Cek D1 dengan mode dioda, cek F1 bunyi atau putus, pastikan jumper <code>JP</code> duduk rapat di pin shunt R5, ukur ulang tegangan di +12V_D dan VIN.</td>
        </tr>
        <tr>
          <td><strong>ADC selalu terbaca ~0 V</strong> padahal aki 12 V terpasang</td>
          <td><code>GPIO27</code> belum diset HIGH, transistor <code>Q3</code> tidak aktif (R7/R8 salah nilai atau pin E-B-C tertukar), <code>R4/R6</code> belum menyambung ke Gate Q2, atau pin Q2 (<code>2-3-1 = S-D-G</code>) terbalik/belum nyambung ke Node M.</td>
          <td>Saat GPIO27 HIGH, ukur tegangan Basis Q3 (~0,6-0,7 V), Kolektor Q3 / Gate Q2 (~4,4 V di uji E7), Drain Q2 (~11,7 V), lalu Node M (~2,55 V @ 12 V) terhadap GND.</td>
        </tr>
        <tr>
          <td><strong>Data CAN tidak terbaca</strong> (kosong / timeout)</td>
          <td><code>GPIO26</code> lupa diset LOW (3V3_CAN masih 0,00 V!), kabel <code>CAN_H / CAN_L</code> terbalik antara Pin 6 &amp; 14, jalur <code>CRX/CTX (GPIO4/5)</code> tertukar, bitrate unit bukan 500 kbps, atau <strong>resistor 120 Ohm</strong> belum dilepas.</td>
          <td>Ukur tegangan pin VCC WCMCU-230 harus ~3,33 V saat baca CAN. Cek kabel CAN_H (Pin 6) &amp; CAN_L (Pin 14). Pastikan resistor 120 Ohm bawaan modul sudah dicek/dilepas.</td>
        </tr>
        <tr>
          <td><strong>DARURAT DI KENDARAAN:</strong> Lampu MIL menyala tak wajar, boks panas, atau bau hangus</td>
          <td>Anomali bus CAN (terminasi/koneksi), beban berlebih, atau gangguan koneksi harness di kabin.</td>
          <td><strong>HENTIKAN UJI SEKETIKA!</strong> Putar kunci kontak ke <strong>OFF</strong> dan <strong>langsung cabut soket OBD-II</strong> dari port kendaraan. Jangan dicolok lagi sebelum diaudit ulang di meja.</td>
        </tr>
      </tbody>
    </table>

    <h2>6.4 Skenario Uji Gudang Aman &amp; Ingatan H8</h2>
    <ul>
      <li><strong>Tahap 1 di Gudang (Uji Terpantau):</strong> Mulai dari <strong>1 unit kendaraan</strong> saja dalam kondisi <strong>kontak ON atau mesin idle di tempat</strong>, didampingi langsung oleh pengembang/penguji. Pastikan kabel tidak menghalangi pedal gas/rem atau gerak kemudi.</li>
      <li><strong>Syarat Mutlak Parkir Lama (Overnight/Multi-Hari):</strong> Uji tinggal tanpa pengawasan hanya boleh dilakukan <strong>sesudah nilai arus tidur aktual (uji E5 melintasi shunt R5) pada prototipe v2.0 terbukti aman dan dievaluasi</strong>.</li>
      <li><strong>Aturan Emas H8:</strong> Bila perlu memprogram ulang atau buka serial monitor lewat laptop, <strong>cabut konektor OBD-II / +12V lebih dulu</strong> sebelum mencolok kabel USB ke ESP32!</li>
    </ul>

    ${renderIntiCepat([
      "<strong>Urutan Kaku:</strong> Tahap 0 (komponen) -&gt; Tahap A (daya kiri + limit 100 mA) -&gt; Tahap B (pasang JV1, blok kanan, Uji B bebas daya) -&gt; Tahap C (E5, Vgs, ADC 4-titik).",
      "<strong>Uji B Haram Bunyi:</strong> <code>+12V</code>, <code>3V3</code>, <code>GND</code>, serta <code>CAN_H/CAN_L</code> wajib saling terisolasi mutlak sebelum modul dipasang.",
      "<strong>Refleks Darurat:</strong> Ada MIL aneh atau bau/panas di mobil -> <strong>Kontak OFF + langsung cabut OBD-II</strong>.",
    ])}
  </section>

  <!-- BAB 7 -->
  <section class="page-break">
    <div class="chapter-banner">
      <div class="chapter-kicker">BAB 7 · KOMUNIKASI LAPANGAN &amp; KAMUS SAKU</div>
      <h1>Contekan Q&amp;A Menghadapi Teknisi Gudang &amp; Glosarium Mini</h1>
    </div>

    <p>
      Di gudang, teknisi atau kepala operasional sering bertanya dengan nada waswas bukan karena anti-teknologi, melainkan karena merekalah yang bertanggung jawab kalau mobil operasional bermasalah atau garansi hangus. Jawablah dengan tenang, singkat, jujur soal mana yang sudah diuji dan mana yang masih Tahap C, tanpa melebih-lebihkan.
    </p>

    <h2>7.1 Sepuluh Pertanyaan Paling Kritis &amp; Jawaban Siap Ucap</h2>
    <div>
      ${qaList
        .map(
          (item, i) => `
          <div class="qa-item avoid-break">
            <div class="qa-q"><span class="qa-num">Q${i + 1}.</span> ${item.q}</div>
            <div class="qa-a"><strong>Jawab:</strong> ${item.a}</div>
          </div>
        `,
        )
        .join("\n")}
    </div>

    <h2>7.2 Glosarium Mini (14 Istilah Penting ORION v2.0)</h2>
    <table>
      <thead>
        <tr>
          <th style="width: 30%;">Istilah</th>
          <th style="width: 70%;">Penjelasan Ringkas dalam Bahasa Sehari-Hari</th>
        </tr>
      </thead>
      <tbody>
        ${glossaryTerms
          .map(
            (g) => `
            <tr>
              <td><strong>${g.term}</strong></td>
              <td>${g.def}</td>
            </tr>
          `,
          )
          .join("\n")}
      </tbody>
    </table>

    ${renderIntiCepat([
      "<strong>Kunci Komunikasi Gudang:</strong> Selalu tekankan 3 jaminan fisik utama: <em>plug-and-play tanpa potong kabel</em>, <em>sekering 500 mA + baca pasif (tanpa Mode 0x04)</em>, dan <em>nol baterai LiPo/Li-Ion di kabin</em>.",
      "<strong>Jujur pada Data:</strong> Bedakan dengan jelas prestasi uji meja saat ini vs jadwal verifikasi akhir (E5, Vgs Q2, 120 Ohm CAN) sebelum uji parkir lama dimulai.",
    ])}
  </section>

</body>
</html>`;
}

function main() {
  mkdirSync(path.dirname(OUTPUT_PDF_PATH), { recursive: true });
  const browserPath = findHeadlessBrowser();
  const tempHtml = path.join(os.tmpdir(), `orion-handbook-${Date.now()}.html`);

  const html = buildHtmlDocument();
  writeFileSync(tempHtml, html, "utf8");

  try {
    execFileSync(
      browserPath,
      [
        "--headless",
        "--disable-gpu",
        "--no-sandbox",
        "--no-pdf-header-footer",
        `--print-to-pdf=${OUTPUT_PDF_PATH}`,
        tempHtml,
      ],
      { stdio: "inherit" },
    );
  } finally {
    if (existsSync(tempHtml)) {
      rmSync(tempHtml, { force: true });
    }
  }

  const sizeKb = (statSync(OUTPUT_PDF_PATH).size / 1024).toFixed(1);
  console.log(`[pdf:handbook] Generated ${OUTPUT_PDF_PATH} (${sizeKb} KB)`);
}

main();
