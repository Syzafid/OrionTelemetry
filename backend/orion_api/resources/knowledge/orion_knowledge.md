# Basis Pengetahuan Resmi Sistem ORION

ORION (Onboard Reporting for Inventory & Operational Notifications) adalah sistem pemantauan kesehatan aki 12V, diagnostik OBD-II read-only, deteksi keluar-masuk stok kendaraan, serta notifikasi operasional untuk stock yard dealer Mitsubishi DIPO.

## 1. Tujuan dan Empat Lapis Keamanan Kendaraan Baru

ORION dirancang agar aman dipasang pada kendaraan baru sebelum serah terima (PDI) tanpa merusak garansi atau mengganggu jaringan elektronik mobil:

1. **Koneksi non-invasif SAE J1962:** Perangkat dipasang melalui soket OBD-II standar tanpa memotong, mengupas, atau menyolder kabel bawaan kendaraan.
2. **Proteksi arus dan tegangan:** Sekring `500 mA time-lag` pada jalur daya, dioda pengaman polaritas terbalik `1N5819`, dan dioda TVS `P6KE18A` untuk meredam lonjakan tegangan dari sistem kelistrikan mobil.
3. **Pemutus beban MOSFET untuk arus tidur rendah:** Pasangan MOSFET `Q1`/`Q2 AO3401A` dengan pengendali `Q3 2N3904` memutus jalur pembagi tegangan ADC dan transceiver CAN ketika ESP32 masuk mode deep sleep.
4. **Resistor terminasi 120 Ohm dilepas:** Pada modul transceiver CAN `WCMCU-230` (SN65HVD230), resistor terminasi `120 Ohm` dilepas sehingga tidak menambah beban impedansi paralel pada bus CAN kendaraan.

## 2. Spesifikasi Hardware PCB ORION v2.0 Step 2.2-AG

- **Dimensi PCB:** `70 x 50 mm` (prototipe `Step 2.2-AG`).
- **Pemisahan konektor daya dan CAN:** Konektor `J1_CAN` (posisi `c2r2-r3`) dan `J1_PWR` (posisi `c2r7-r8`) dipisahkan dengan jarak 3 lubang (`5,30 mm`) untuk mencegah hubungan singkat antar jalur sinyal CAN dan suplai `+12V`.
- **Regulasi daya:** Modul buck converter `MP1584 3,3 V Fix` menurunkan tegangan aki 12V menjadi `3,3 V` stabil untuk sistem logika.
- **Kapasitor peredam:** Kapasitor elektrolit `C2 100 uF` dipasang pada ESP32 Base untuk menjaga kestabilan suplai saat puncak arus pancar Wi-Fi.
- **Modifikasi RTC DS3231 (`ZS-042`):** LED indikator daya dan rangkaian pengisi baterai (charger) dilepas agar aman menggunakan baterai koin non-rechargeable dan menghemat arus siaga.
- **Enclosure:** Casing Box X5 berukuran `145 x 95 x 50 mm`.
- **Aturan Keselamatan Keras H8:** Dilarang keras menghubungkan kabel USB ke ESP32 dan suplai `+12V` OBD-II/aki secara bersamaan saat pengujian atau servis. Lepaskan salah satu sumber daya terlebih dahulu untuk mencegah arus balik yang dapat merusak ESP32 atau port laptop.
- **Prosedur lepas darurat (< 10 detik):** Matikan kontak kendaraan jika sedang menyala, cabut konektor OBD-II SAE J1962 dari soket di bawah dasbor, lalu pastikan tidak ada kabel menggantung di area pedal.

## 3. Firmware ESP32 v1.6.4 (berbasis commit `ce8871c` + hardening token)

- **Auto-CAN 4 protokol ISO 15765-4:** Deteksi otomatis protokol CAN bus kendaraan dalam mode awal `Listen-Only`.
- **100% Read-Only:** Firmware hanya mengirim permintaan baca standar SAE J1979 Mode `0x01` (data live), `0x03` (kode DTC tersimpan), `0x07` (kode DTC pending), dan `0x09` (informasi kendaraan/VIN). Perintah hapus kode gangguan (Mode `0x04`) dilarang dan tidak diimplementasikan.
- **Anti-ETACS Bus Silence:** Menghindari broadcast ke alamat kontrol bodi (seperti ETACS Mitsubishi) dan menerapkan penguncian alamat fisik ECU mesin `0x7E0 -> 0x7E8` (*Engine ECU Lock*).
- **Dukungan mesin Speed-Density non-MAF:** Untuk mesin tanpa sensor MAF (seperti Mitsubishi Xpander atau Mirage tertentu), aliran udara dan konsumsi BBM dihitung dengan pendekatan Speed-Density menggunakan sensor `MAP` dan `IAT`, sehingga nilai `MAF = 0,00 g/s` adalah normal.
- **Auto-VIN ISO 3779:** Membaca VIN 17 karakter melalui Mode `0x09` bila ECU mendukung dan mendekode model/tahun/pabrik secara otomatis (contoh: `MK2NCWTARHJ000206` menjadi `MITSUBISHI XPANDER (2017, Indonesia)`).
- **Struktur data & buffer offline 2 tingkat:**
  - Ukuran `struct TelemetryItem` tetap `88 byte`.
  - Tier-1: `20` rekaman pada RTC SRAM (tahan deep sleep).
  - Tier-2: hingga `2.000` rekaman pada memori flash LittleFS.
  - Pengiriman Burst Sync dilakukan dalam batch hingga `5` rekaman per request (API ingest menerima hingga `50` rekaman per request) dengan header `X-Burst-Sync: true`.
- **4-zona Wi-Fi & anti-flapping:** Mendukung zona `YARD`, `TECH_HOTSPOT`, `OFFLINE`, dan status `UNKNOWN` dengan hysteresis/debounce untuk mencegah pencatatan keluar-masuk palsu saat sinyal Wi-Fi melemah sesaat.
- **Konfigurasi OTA via Piggyback ACK:** Server mengembalikan HTTP 200 JSON rapat dari endpoint ingest. Saat `pending_ack = 1`, server menyisipkan parameter baru (`crit_v`, `slope_m`, `offset_c`, `sleep_cfg`, `deep_sleep`, `fast_poll_s`, `debounce_cnt`) lalu langsung mereset `pending_ack = 0`. Sakelar **Mode Deep Sleep (ON / OFF)** di Modul 06 mengatur `deep_sleep_enabled` (`cfg_dsleep` di NVS ESP32): saat `OFF`, perangkat bangun kontinu sesuai `fast_poll_s` untuk uji meja/bengkel tanpa memutus Wi-Fi; saat `ON`, perangkat mengaktifkan jadwal tidur hemat daya `sleep_cfg` (`5 Menit` sampai `6 Jam`).
- **Pemisahan `CRITICAL_BATTERY` dan `DTC_ALERT`:** Commit `ce8871c` memastikan kondisi `dtc_cnt > 0` dengan tegangan aki sehat (mis. `14,60 V`) tidak memicu alert `CRITICAL_BATTERY` palsu; kondisi DTC tanpa string Mode `0x03` memakai fallback Mode `0x07` dan dicatat sebagai `DTC Check Pending`.
- **Autentikasi `X-Device-Token` & Provisioning NVS (`v1.6.4`):** Setiap node dapat membawa token unik (`dev_token` di NVS `orion_nvm`, dikirim melalui header `X-Device-Token`, disimpan sebagai hash `SHA-256` di tabel `device_credentials`) serta URL endpoint fleksibel (`api_url`). Pengisian dilakukan lewat USB Serial saat bench setup (patuh aturan H8) dengan perintah `SET_TOKEN:<token>`, `CLEAR_TOKEN`, `SET_API:<url>`, dan `RESET_API`, sedangkan rotasi dan pencabutan dikelola dari Modul 06 Web HMI (`node.config.manage`). Nilai token maupun password Wi-Fi tidak pernah dicetak ke log (`device_token_set: true/false`).
- **Wireless Serial Console (uji meja):** Sakelar kompilasi `ORION_WIFI_DEBUG_CONSOLE` default bernilai **`0`** pada firmware produksi `v1.6.4` agar tidak ada port TCP `2323` maupun UDP `4210` terbuka di jaringan DIPO. Ubah sementara ke `1` hanya saat audit meja lokal (`h`, `j`, `s`) untuk mematuhi aturan H8.

## 4. Kontrak Data & Kalibrasi Aki

- **20 field telemetri inti:** `unit_id`, `seq`, `boot`, `ts_epoch`, `v_bat`, `adc_raw_mv`, `rtc_temp_c`, `shunt_sleep_ua`, `engine_on`, `crit_alert`, `rpm`, `temp_c`, `dtc_cnt`, `dtc`, `rssi`, `sleep_cfg`, `buffer_used`, `can_ok`, `active_ms`, `daily_mah`, ditambah parameter PID OBD-II (`speed_kmh`, `iat_c`, `map_kpa`, `load_pct`, `tps_pct`, `ign_deg`, `maf_gs`, `run_time_s`, `fuel_pct`, `fuel_rate_lh`, `o2_v`, `stft_pct`, `mil_on`, `ecu_v`, `dist_clr_km`).
- **Kalibrasi OLS (SOP C.1):** Menghitung kemiringan (`cal_slope`) dan offset (`cal_offset`) dari perbandingan pembacaan multimeter pada terminal aki dengan nilai `adc_raw_mv` GPIO34. Batas aman server: `0.001 < cal_slope < 0.02`, `-2.0 < cal_offset < 2.0`, dan `r_squared >= 0.9900`.
- **Kompensasi termal 25 C & Arrhenius:** Prediksi waktu menuju batas kritis (`TTC`) dan estimasi `SOC%` memperhitungkan suhu RTC DS3231 agar laju pengosongan aki di area panas lebih akurat.

## 5. Bukti Pengujian Meja & Uji Lapangan Nyata

- **Uji integrasi meja (`2026-12-18`):** Verifikasi papan PCB v2.0 Step 2.2-AG, pembacaan RTC DS3231, transceiver CAN loopback, dan pengiriman HTTP POST melalui hotspot teknisi serta Wireless Serial Console.
- **Uji lapangan kendaraan practice (`2026-12-19`):** Mitsubishi Xpander 2017 (`MK2NCWTARHJ000206`, Indonesia), unit ID `MITSUBISHI-STOCK-01`:
  - Total `98` paket RAW terekam (`79` mesin hidup, `19` standby) dalam rentang `10:20:32` hingga `10:32:28 WIB`.
  - Tingkat keberhasilan komunikasi CAN: `100% can_ok`.
  - Jumlah PID aktif non-nol: `12` PID aktif dari pembacaan ECU.
  - Rentang RPM: `730` sampai `1.140 RPM` (puncak di sesi `S-87-1`).
  - Suhu coolant: naik mulus dari `61 C` menuju `84 C`.
  - Estimasi laju BBM Speed-Density: `0,64` sampai `1,12 L/h`.
  - Pengiriman offline Burst Sync terverifikasi dalam batch `5` paket.
  - Terdeteksi `1` kode DTC/MIL pending bawaan unit practice (tidak memicu `CRITICAL_BATTERY` palsu setelah perbaikan `ce8871c`).
  - Terdeteksi restart mesin pada `10:30:28-10:30:43 WIB` (`S-87-1` berakhir, `S-87-2` dimulai dengan `run_time_s` kembali dari `3` detik).
  - **Catatan kalibrasi jujur:** Terdapat selisih rata-rata `v_bat` PCB terhadap `ecu_v` sebesar `+0,82 V` saat mesin hidup (di atas ambang `0,35 V`), sehingga dijadwalkan verifikasi ulang kalibrasi SOP C.1 langsung di terminal aki serta pengukuran lanjutan arus tidur (`E5`) saat perangkat terpasang permanen.
  - PID yang bernilai `0` pada uji stasioner Xpander: `speed_kmh` (kendaraan diam), `maf_gs` (mesin Speed-Density non-MAF), `fuel_pct`, dan `dist_clr_km`.

## 6. Arsitektur Backend Laravel Multi-Cabang & Operasional

- **Isolasi Multi-Cabang:** Setiap entitas operasional (`vehicles`, `telemetry_logs`, `node_configs`, `movement_events`, `system_events`, `maintenance_tickets`, `device_credentials`, `notification_subscriptions`, `notification_logs`) memiliki `branch_id` dan dilindungi Global Scope `BelongsToBranch`. Dua cabang resmi bawaan seeder adalah cabang utama **Mitsubishi DIPO SM Raja (`DIPO-SMR`)** (memuat unit awal `MITSUBISHI-STOCK-01` dan fallback auto-discover unit baru) serta cabang kedua **Mitsubishi DIPO Medan (`DIPO-MDN`)**.
- **Deployment Produksi On-Premise / VPS:** Tersedia konfigurasi Docker Compose lengkap (`nginx`, `app` PHP-FPM, `mysql` 8, `redis`, `queue`, `scheduler`) dengan header keamanan HTTP, healthcheck otomatis, dan panduan operasional di `backend/orion_api/DEPLOYMENT_DIPO.md` (`0` advisory Composer).
- **RBAC 4 Role:**
  - `SUPER_ADMIN`: akses semua cabang, dapat memfilter per cabang (`X-Branch-Id`), mengelola cabang, dan mengubah pengaturan UI utama global (`gcui` / `classic`).
  - `BRANCH_ADMIN`: akses penuh dalam cabangnya sendiri termasuk konfigurasi node, kalibrasi OLS, penerima Telegram cabang, dan log notifikasi.
  - `SERVICE_TECH`: dapat melihat armada/diagnostik, mengelola tiket pemeliharaan, menandai pergerakan (`TAG_MOVEMENT`), dan mendaftarkan Web Push miliknya sendiri.
  - `YARD_STAFF`: hanya melihat armada/diagnostik dan mendaftarkan Web Push miliknya sendiri.
- **Mass Disconnect Guard per cabang:** Bila `>= 66%` (minimal `2` unit aktif dengan `last_seq >= 500`) pada satu cabang timeout serentak, server menahan status `in_yard = true` dan menunda pengiriman alert `EXIT_YARD` agar padamnya Wi-Fi AP tidak memicu banjir alarm palsu.
- **Detail & Log Per Parameter OBD-II (Tab 04 Modul 04):** Endpoint `/api/v1/units/{unit_id}/diagnostics/overview` dan `/api/v1/units/{unit_id}/diagnostics/metrics/{metric}` menyajikan alur *drill-down* mulai dari **Grid 22 Kartu Parameter OBD-II** (4 kategori: Powertrain, Termal & Udara, Pembakaran & BBM, Kelistrikan & Sistem) menuju halaman detail fokus berisi 5 kartu statistik, 1 grafik besar dengan **1 pembanding opsional** (sumbu Y kanan), filter rentang waktu/fase/sesi/nilai min-maks/hanya anomali, tabel log mentah ber-paginasi penuh (terpisah dari downsampling grafik), serta ekspor CSV khusus parameter. Nilai `speed_kmh = 0` wajar saat pengujian stasioner di posisi Netral/Park (`ZERO_STATIONARY`), dan `maf_gs = 0` wajar pada ECU non-MAF seperti Mitsubishi Xpander yang memakai sensor `MAP` / *Speed-Density* (`ZERO_OR_UNSUPPORTED`). Endpoint kompatibilitas `/telemetry/timelapse` tetap dipertahankan di backend.
- **Notifikasi Multi-Channel:** Antrean asinkron Laravel Queue mengirim alert `EXIT_YARD`, `ENTER_YARD`, `CRITICAL_BATTERY`, dan `DTC_ALERT` ke Telegram Bot (dengan tombol inline tag pergerakan `TD`/`PW`/`DT`/`CD` serta perintah `/id`, `/keluar`, `/aki`, `/status`, `TAG`), WhatsApp (`WHATSAPP` modular dengan driver `fonnte`, `waha`, atau `meta_cloud` yang dapat dipilih via `.env`), dan Web Push PWA (VAPID). Guard anti-spam mencakup Stale Event Guard (`> 30` menit dari Burst Sync tidak dikirim) dan deduplikasi `dedup_key`.
- **Tampilan HMI:** Dua antarmuka tetap aktif berdampingan yaitu Cloud Console (`/gcui/dashboard`) dan HMI Klasik (`/classic`), keduanya mendukung dark/light theme dan modul 01 sampai 06.

## 7. Panduan Cepat Troubleshooting

- **`V_bat` berbeda jauh dari `ECU_v`:** Lakukan kalibrasi OLS SOP C.1 dengan multimeter di terminal aki (4 titik atau lebih) dan pastikan `R^2 >= 0,9900`.
- **Alert `EXIT_YARD` muncul massal bersamaan:** Periksa status router/AP Wi-Fi stock yard dan pastikan Mass Disconnect Guard per cabang aktif.
- **Telegram tidak mengirim pesan:** Pastikan `ORION_ALERTS_ENABLED=true`, `TELEGRAM_ENABLED=true`, queue worker aktif (`php artisan queue:work`), Chat ID sudah terdaftar melalui `/id`, dan bot belum dikeluarkan dari grup (HTTP `403` menonaktifkan langganan otomatis).
- **Web Push tidak muncul di browser:** Pastikan situs diakses lewat `HTTPS` (atau `localhost`), izin notifikasi browser berstatus `Diizinkan`, Service Worker `/sw.js` terdaftar, dan pasangan kunci VAPID valid.
- **Nilai RPM atau Coolant tidak muncul saat kunci kontak OFF:** Perilaku normal; saat `engine_on = 0`, parameter OBD-II Mode `0x01` tidak aktif dan HMI menampilkan data terakhir beserta catatan waktu atau tanda `-`, sementara sensor PCB 24/7 (`v_bat`, `adc_raw_mv`, `rtc_temp_c`, `rssi`) tetap diperbarui.
