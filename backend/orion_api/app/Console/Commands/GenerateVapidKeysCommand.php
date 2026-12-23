<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Minishlink\WebPush\VAPID;

class GenerateVapidKeysCommand extends Command
{
    protected $signature = 'orion:vapid-keys';

    protected $description = 'Buat pasangan kunci VAPID baru untuk notifikasi Web Push PWA ORION';

    public function handle(): int
    {
        if (! class_exists(VAPID::class)) {
            $this->error('Paket minishlink/web-push belum terpasang.');

            return self::FAILURE;
        }

        $keys = VAPID::createVapidKeys();

        $this->line('Salin baris berikut ke file .env server Anda:');
        $this->newLine();
        $this->line('WEB_PUSH_PUBLIC_KEY='.$keys['publicKey']);
        $this->line('WEB_PUSH_PRIVATE_KEY='.$keys['privateKey']);
        $this->newLine();
        $this->warn('Jaga kerahasiaan WEB_PUSH_PRIVATE_KEY dan jangan pernah commit ke Git.');

        return self::SUCCESS;
    }
}
