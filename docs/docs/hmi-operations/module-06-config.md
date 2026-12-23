---
id: module-06-config
title: "Modul 06: Konfigurasi Node & Kalibrasi ADC"
---

# Modul 06: Onboarding Node IoT, Staging NVS & Kalibrasi Multimeter

Modul 06 ([ConfigModule.tsx](file:///d:/magang/v1/pixel-twin-workbench/src/components/hmi/ConfigModule.tsx) pada Classic HMI dan [GcuiConfigPage.tsx](file:///d:/magang/v1/pixel-twin-workbench/src/components/gcui/GcuiConfigPage.tsx) pada Google Cloud Console UI) menjadi pusat pengaturan perangkat keras jarak jauh dan preferensi konsol global. Dari sini, administrator mendaftarkan modul ESP32 baru ke mobil, melepas tautan node saat mobil terjual, menyetel batas voltase kritis ke NVS flash lewat Piggyback ACK, mengkalibrasi pembacaan multimeter (SOP C.1), serta memilih UI Utama global (`gcui` atau `classic`).

## 1. Sub-Tab Pengaturan Node, Kalibrasi & Antarmuka Utama

### Sub-Tab 01: Parameter NVS, Kalibrasi 4-Titik DMM & Pratinjau ACK

Saat menerima perangkat ORION baru dari perakitan, isi `Unit Node ID` (contoh `MITSUBISHI-STOCK-02`), pilih versi papan (`PCB v1.0` atau `PCB v2.0`), masukkan nomor rangka (`VIN`), model/trim (otomatis terdekode via ISO 3779), lokasi bay parkir, ambang voltase kritis, serta interval tidur awal. Setelah disimpan lewat `REGISTER_UNIT`, backend menulis baris baru di `vehicles` dan `node_configs` (`pending_ack = 1`), dan unit tampil berstatus `OFFLINE / Terdaftar (Menunggu Paket Pertama)` sampai paket telemetri fisik pertama tiba.

Operator juga dapat menyetel empat parameter NVS (`orion_nvm`) di ESP32: `crit_v` (`5.1V - 15.9V`), `sleep_cfg` (`300s` hingga `21600s / 6 Hours`), `fast_poll_s` (`5 - 300s`), dan `debounce_cnt` (`1 - 10x`). Untuk kalibrasi **SOP C.1**, masukkan empat angka multimeter dan bacaan mentah `adc_raw_mv`, lalu biarkan `olsCalibration()` menghitung `cal_slope` dan `cal_offset`. Tombol kirim aktif bila memenuhi batas aman ($R^2 \ge 0.9900$, `0.001 < slope < 0.02`, dan `-2.0 < offset < +2.0`), dan panel terminal JSON menampilkan paket kawat `buildWirePiggybackAck()` beserta status **`ACK Tertunda`**.

### Sub-Tab 02: Siklus Unit, Pairing & Token Perangkat (`device_credentials`)

Ketika sebuah mobil terjual dan perangkat ORION dicabut untuk dipindah ke unit stok lain, buka tab **Siklus Unit & Pairing** (`lifecycle` di GCUI atau tab Onboarding di Classic HMI), klik **Lepas (Unpair)** dengan konfirmasi 2 tahap untuk menjalankan mutasi `UNPAIR_UNIT`, lalu tautkan kembali perangkat ke VIN 17-digit baru (dengan dekoder merek/model ISO 3779 otomatis) dan lokasi bay parkir lewat **Pasang Ulang Node (`PAIR_UNIT`)**.

Khusus pengguna dengan izin `node.config.manage` (`SUPER_ADMIN` dan `BRANCH_ADMIN`), bagian bawah tab ini menampilkan panel **Token Perangkat (`device_credentials`)** ([DeviceCredentialsPanel.tsx](file:///d:/magang/v1/pixel-twin-workbench/src/components/shared/DeviceCredentialsPanel.tsx)) untuk:

- Melihat status token unik `X-Device-Token` tiap unit (`Aktif`, `Dicabut`, `Belum Terbit`) beserta waktu `Terakhir Dipakai`.
- Menjalankan **Terbitkan / Rotasi Token** yang menampilkan `plain_token` **hanya satu kali** dalam banner solid lengkap tombol salin (server hanya menyimpan hash `SHA-256`).
- Menjalankan **Cabut (Revoke)** dengan konfirmasi 2 langkah agar node yang hilang atau dipindah langsung ditolak `HTTP 401`.

### Sub-Tab 03: Sumber Data, UI Utama Global & Log Audit

Berisi pengaturan **UI Utama Default (`/dashboard`)** yang disinkronkan secara global via `ui_settings.php` (`gcui` vs `classic`), switcher sumber data `SIMULATOR` vs `LIVE_API`, serta seluruh catatan `system_events` yang dapat disaring menurut tingkat keparahan (`INFO`, `PERINGATAN`, `KRITIS`), unit kendaraan, atau kata kunci teks (misalnya `BURST_SYNC` atau `ADC_CALIBRATION`), sekaligus tempat memperbarui status tiket kerja bengkel.

### Sub-Tab 04: Notifikasi & Penerima (`Web Push` & `Telegram`)

Panel [NotificationSettingsPanel.tsx](file:///d:/magang/v1/pixel-twin-workbench/src/components/shared/NotificationSettingsPanel.tsx) mengelola penerima alert asinkron `EXIT_YARD`, `ENTER_YARD`, `CRITICAL_BATTERY`, dan `DTC_ALERT` per cabang:

- **Web Push PWA (VAPID):** Mengaktifkan atau menonaktifkan notifikasi browser lewat Service Worker `/sw.js` (tersedia untuk seluruh 4 role sesuai cabangnya).
- **Telegram Bot Grup Cabang:** Mendaftarkan `chat_id` grup cabang (diambil dari perintah `/id` di Telegram), mengatur preferensi kategori alert, serta melihat riwayat status pengiriman (`SENT`, `SKIPPED`, `FAILED`) dari tabel `notification_logs` khusus `node.config.manage`.

## 2. Asisten AI Knowledge Base (Bilah Atas)

Kedua konsol (`GcuiTopBar.tsx` dan `TopNav.tsx`) menyediakan tombol **Asisten AI** yang membuka laci samping [OrionAssistantDrawer.tsx](file:///d:/magang/v1/pixel-twin-workbench/src/components/shared/OrionAssistantDrawer.tsx). Asisten menjawab pertanyaan teknis perangkat maupun data armada cabang aktif melalui *tool calling* terisolasi (`BranchContext`), sehingga tidak dapat mengakses data cabang lain.

## 3. Pintasan Keyboard Global HMI & Console

| Pintasan / Kontrol                                                 | Fungsi Cepat                                                                                                                                                          |
| :----------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Ctrl + K` / `Cmd + K` (atau `/` di GCUI)                          | Membuka atau menutup Palet Perintah Global (`CommandPaletteModal` / Command Palette GCUI)                                                                             |
| `Alt + 1` s/d `Alt + 6` (Classic) / `Alt + 1` s/d `Alt + 7` (GCUI) | Berpindah langsung antar modul (`1` Beranda/Ringkasan, `2` Armada, `3` Pemanasan, `4` Keluar/Masuk, `5` Diagnostik, `6` Kalibrasi/Konfigurasi, `7` Log Event di GCUI) |
| `?` (pada GCUI Console)                                            | Membuka dialog **Pintasan Keyboard ORION Console**                                                                                                                    |
| Indikator `LIVE_API` (bilah atas)                                  | Membuka popover pengubah URL server API dan tombol pemicu polling manual                                                                                              |
