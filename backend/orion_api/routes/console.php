<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

// Pemangkasan otomatis harian agar kuota JawsDB MySQL (5 MB Kitefin) tetap aman.
// Pada Heroku, jadwalkan `php artisan orion:prune` melalui Heroku Scheduler.
Schedule::command('orion:prune')->dailyAt('02:15');
