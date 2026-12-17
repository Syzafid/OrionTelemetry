---
id: module-02-fleet-pdi
title: "Modul 02: Armada, Sertifikat PDI & Ekspor"
---

# Modul 02: Manajemen Armada, Sertifikat PDI & Ekspor Laporan

Modul 02 ([FleetModule.tsx](file:///d:/magang/v1/pixel-twin-workbench/src/components/hmi/FleetModule.tsx) di Classic HMI dan [GcuiFleetTablePage.tsx](file:///d:/magang/v1/pixel-twin-workbench/src/components/gcui/GcuiFleetTablePage.tsx) berbasis TanStack Table pada Google Cloud Console UI) merangkum kondisi baterai seluruh mobil di stok gudang dalam satu halaman kerja. Halaman ini membantu kepala bengkel memutuskan mobil mana yang harus segera dicharge atau dipanaskan sebelum pengiriman unit ke konsumen (_Pre-Delivery Inspection_).

## 1. Fungsi & Kapan Modul Ini Dipakai

Operator memakai Modul 02 di awal shift pagi atau sebelum jadwal serah-terima mobil untuk menyortir unit berstatus kritis, memeriksa detail unit lewat slide-over Drawer (`GcuiUnitDrawer.tsx`), mencetak lembar sertifikat kesiapan baterai (`GcuiPdiCertificateDialog.tsx` / QR PDI), memproses tiket perawatan, dan mengunduh laporan audit ke Excel atau CSV.

## 2. Bagian Layar & Arti Indikator

Setiap kartu atau baris armada memperlihatkan grafik tren tegangan Recharts dengan pilihan rentang waktu (`15m`, `1j`, `6j`, `24j`, `Semua`) melalui agregasi `buildChartSeries`, nilai tegangan terkompensasi suhu $V_{25}$, persentase muatan (`SOC%`), faktor panas Arrhenius $AF$, laju penurunan (`mV/jam`), estimasi waktu menuju batas kritis (`TTC`), serta identitas model hasil dekode VIN ISO 3779 (`decodeVinClient`). Panel aksi menyediakan tombol cepat menuju modal Sertifikat PDI ([UnitQrCode.tsx](file:///d:/magang/v1/pixel-twin-workbench/src/components/hmi/UnitQrCode.tsx)) serta tombol tindak lanjut tiket kerusakan (`OPEN`, `IN_PROGRESS`, `RESOLVED`).

## 3. Langkah Kerja Operator

1. Gunakan **Saved Views** (`Semua Unit`, `Kritis <= 11.8V`, `Butuh Pemanasan`, `Performa Bagus`), chip filter cepat, serta kolom urutkan untuk mengangkat unit dengan `TTC` paling pendek ke posisi paling atas.
2. Untuk unit yang memerlukan perbaikan, klik tombol tiket pada kartu atau drawer kendaraan, ubah status menjadi `IN_PROGRESS` atau `RESOLVED`, isi nama teknisi pelaksana dan catatan kerja, lalu simpan agar mutasi `UPDATE_TICKET` tercatat ke database MySQL.
3. Untuk mobil siap kirim, klik **Sertifikat PDI** guna menampilkan 6 baris ringkasan verifikasi standar beserta QR Code `?unit=<UNIT_ID>&module=fleet` dan tombol cetak browser yang bisa langsung dipindai teknisi di lapangan.
4. Untuk membuat laporan rapat mingguan atau bulanan, klik **Ekspor Laporan**, pilih cakupan unit (`ALL` atau beberapa unit tertentu), pilih rentang waktu (`DAILY`, `7_DAYS`, `MONTHLY`, `YEARLY`, `CUSTOM`, atau `ALL_TIME`), tentukan resolusi agregasi (`RAW`, `HOURLY`, atau `DAILY_SUMMARY`), lalu unduh berkas CSV (39 kolom) atau Excel `.xls` (3 worksheet).

## 4. Mode Simulator vs Mode Live MySQL

Pada mode `SIMULATOR`, operator dapat mengganti tampilan antara **3 Unit Inti** dan **12 Unit Stock Yard** guna menguji kepadatan layar. Pada mode **`LIVE_API`**, daftar armada hanya menampilkan kendaraan yang benar-benar terdaftar di tabel `vehicles` MySQL lengkap dengan riwayat titik nyata masing-masing unit.
