# Runbook Deployment Produksi ORION Laravel API (DIPO)

Panduan ringkas untuk menjalankan `backend/orion_api/` pada VPS atau server LAN dealer Mitsubishi DIPO dengan Docker Compose.

## 1. Persiapan `.env` Produksi

Salin template lalu isi seluruh nilai rahasia di server (jangan pernah commit `.env` ke Git):

```bash
cp .env.example .env
php -r "echo 'APP_KEY=base64:'.base64_encode(random_bytes(32)).PHP_EOL;"
```

Variabel wajib untuk produksi:
- `APP_ENV=production`, `APP_DEBUG=false`, `APP_TIMEZONE=Asia/Jakarta`
- `APP_URL=https://api.oriontelemetry.tech` (sesuaikan domain VPS/LAN)
- `CORS_ALLOWED_ORIGINS=https://www.oriontelemetry.tech`
- `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD`, `DB_ROOT_PASSWORD` (gunakan password kuat acak)
- `NODE_REQUIRE_DEVICE_TOKEN=true` (wajibkan `X-Device-Token` unik per unit ESP32)
- `ORION_ALERTS_ENABLED=true`, `ORION_ALERT_MAX_AGE_MIN=30`, `ORION_FRONTEND_URL=https://www.oriontelemetry.tech`
- `TELEGRAM_ENABLED=true`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET` (acak 32+ karakter)
- `WEB_PUSH_ENABLED=true`, `WEB_PUSH_SUBJECT`, `WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY`
- WhatsApp modular (opsional, pilih satu driver via `WHATSAPP_DRIVER`):
  - `WHATSAPP_ENABLED=true`, `WHATSAPP_DRIVER=fonnte` (`FONNTE_API_URL`, `FONNTE_TOKEN`),
  - atau `WHATSAPP_DRIVER=waha` (`WAHA_BASE_URL`, `WAHA_API_KEY`, `WAHA_SESSION`; aktifkan sidecar dengan `docker compose --profile waha up -d`),
  - atau `WHATSAPP_DRIVER=meta_cloud` (`META_WA_API_VERSION`, `META_WA_PHONE_NUMBER_ID`, `META_WA_ACCESS_TOKEN`, `META_WA_TEMPLATE_NAME`, `META_WA_TEMPLATE_LANG`; hanya mendukung nomor individu, bukan grup `@g.us`).
- `ORION_AI_ENABLED=true` (opsional), `GEMINI_API_KEY`, `GROQ_API_KEY` (fallback)
- Ganti password akun awal seeder (`ORION_SEED_SUPER_ADMIN_PASSWORD`, `ORION_SEED_BRANCH_ADMIN_PASSWORD`) sebelum seeding, lalu hapus/rotasi segera setelah login pertama.

## 2. Build, Migrasi & Kunci VAPID

```bash
docker compose up -d --build
docker compose exec app php artisan migrate --force
docker compose exec app php artisan db:seed --class=OrionInitialSeeder --force
docker compose exec app php artisan orion:vapid-keys
```

Salin output `WEB_PUSH_PUBLIC_KEY` dan `WEB_PUSH_PRIVATE_KEY` ke `.env`, lalu jalankan:

```bash
docker compose exec app php artisan config:cache
docker compose restart app queue scheduler
```

Bila perlu mengimpor histori uji lapangan lama (`car_test_20261219_raw.csv`):

```bash
docker compose exec app php artisan orion:import-legacy-csv /path/to/car_test_20261219_raw.csv --branch=DIPO-MDN
```

Verifikasi kesehatan container:

```bash
curl -fsS http://127.0.0.1:8080/api/v1/health
docker compose ps
```

## 3. Registrasi Webhook Telegram & Verifikasi Queue Worker

Daftarkan webhook dengan header secret yang identik dengan `TELEGRAM_WEBHOOK_SECRET`:

```bash
curl -X POST "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://api.oriontelemetry.tech/api/v1/webhooks/telegram",
    "secret_token": "<TELEGRAM_WEBHOOK_SECRET>"
  }'
```

Pastikan worker berjalan dan tidak ada job gagal:

```bash
docker compose logs --tail=30 queue
docker compose exec app php artisan queue:failed
```

## 4. Provisioning ESP32 Firmware v1.6.4 (Aturan Keselamatan H8)

1. Pastikan `#define ORION_WIFI_DEBUG_CONSOLE 0` sebelum kompilasi produksi (menutup port TCP `2323` dan UDP `4210`).
2. **Aturan H8:** Lepaskan suplai `+12V` OBD-II/aki terlebih dahulu sebelum menghubungkan kabel USB ke laptop.
3. Terbitkan token unik untuk unit di HMI Modul 06 (`Token Perangkat`), salin `orion_dev_...` yang hanya tampil sekali.
4. Kirim perintah konfigurasi melalui USB Serial Monitor (115200 baud, newline `\n`):
   ```text
   SET_API:https://api.oriontelemetry.tech/api/v1/ingest
   SET_TOKEN:orion_dev_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
   j
   ```
5. Pastikan respons `ORION_STATUS_JSON` menampilkan `"device_token_set":true` tanpa mencetak nilai token.
6. Cabut kabel USB sebelum memasang kembali unit ke soket OBD-II kendaraan.

## 5. Backup Harian MySQL & Pemeliharaan

Backup otomatis via cron (mis. `02:30 WIB`):

```bash
docker compose exec -T mysql mysqldump -u root -p"$DB_ROOT_PASSWORD" "$DB_DATABASE" \
  | gzip > /var/backups/orion/orion_$(date +%Y%m%d).sql.gz
```

Cek job gagal & bersihkan token lama bila diperlukan:

```bash
docker compose exec app php artisan queue:failed
docker compose exec app php artisan queue:retry all
```
