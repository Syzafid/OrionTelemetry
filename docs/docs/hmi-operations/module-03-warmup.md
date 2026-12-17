---
id: module-03-warmup
title: "Modul 03: Antrean Pemanasan Mesin"
---

# Modul 03: Antrean Pemanasan Mesin (SOP 10 Menit)

Modul 03 ([WarmupQueueModule.tsx](file:///d:/magang/v1/pixel-twin-workbench/src/components/hmi/WarmupQueueModule.tsx) di Classic HMI dan [GcuiWarmupPage.tsx](file:///d:/magang/v1/pixel-twin-workbench/src/components/gcui/GcuiWarmupPage.tsx) pada Google Cloud Console UI) menyusun antrean prioritas mobil stok yang harus dipanaskan secara berkala agar pengisian alternator tetap terjaga dan oli mesin bersirkulasi normal sesuai SOP pemanasan `10 menit` (`WARMUP_TARGET_SEC = 600` detik).

## 1. Fungsi & Kapan Modul Ini Dipakai

Gunakan Modul 03 untuk memantau unit yang voltasenya mulai turun (`v_bat < 12.30 V`) serta mengawasi langsung berjalannya stopwatch pemanasan dan tegangan pengisian alternator **100% secara otomatis** dari telemetri ECU/aki tanpa tombol dispatch manual.

## 2. Bagian Layar & Arti Indikator

Panel atas menampilkan indikator ambang pengisian sehat **`ALT_VERIFY_V = 13.50 V`** beserta baris antrean unit yang otomatis diurutkan dari voltase terendah terlebih dahulu. Ketika mesin salah satu mobil dinyalakan di lapangan (`engine_on = true` atau lonjakan tegangan pengisian alternator `>= 13.50 V`), HMI otomatis mendeteksi sesi pemanasan, menyinkronkan stopwatch dengan parameter ECU `run_time_s` (PID `0x1F`), dan menghitung mundur sisa waktu menuju `10:00`. Modul juga dilengkapi grafik tegangan aki dan suhu ruang RTC (`rtc_temp_c`) dengan filter rentang waktu (`15m`, `1j`, `6j`, `24j`, `Semua`) serta filter log riwayat sesi pemanasan per unit, tanggal, hari, dan status (`PASS` / `INCOMPLETE`).

## 3. Langkah Kerja Operator

1. Pantau kendaraan teratas di antrean prioritas (`v_bat < 12.30 V`) yang membutuhkan pemanasan paling mendesak.
2. Teknisi cukup langsung menyalakan mesin di area parkir; sistem mendeteksi sesi pemanasan secara otomatis (`engine_on = true` / `>= 13.50 V`) dan memicu alarm pengisian alternator bilamana pengisian gagal menanjak di atas ambang.
3. Pantau grafik tegangan dan stopwatch aktif hingga menembus `13.50 V` dan biarkan mesin menyala minimal `600 detik`.
4. Setelah teknisi mematikan mesin (`durasi sesi >= 5 detik`), riwayat sesi otomatis tercatat sebagai **`PASS`** (bila durasi `>= 600 detik` dan puncak pengisian `>= 13.50 V`) atau **`INCOMPLETE`** jika dimatikan terlalu cepat, lengkap dengan penyaring unit, rentang tanggal, dan hari operasional.

## 4. Mode Simulator vs Mode Live MySQL

Di mode Simulator, tombol uji mesin tersedia untuk mensimulasikan naiknya tegangan pengisian alternator dan stopwatch 10 menit. Di mode **`LIVE_API`**, deteksi pemanasan dan riwayat sesi dibaca otomatis dari perubahan status `engine_on`, tegangan pengisian `v_bat >= 13.50 V`, serta pembacaan PID `0x1F` nyata dari ECU mobil di tabel `telemetry`.
