<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

class PruneOrionDataCommand extends Command
{
    protected $signature = 'orion:prune
        {--telemetry-days=7 : Hapus telemetry_logs lebih tua dari N hari}
        {--max-telemetry-rows=4000 : Batas keras jumlah baris terbaru telemetry_logs (0 = nonaktif)}
        {--notif-days=14 : Hapus notification_logs lebih tua dari N hari}
        {--event-days=30 : Hapus system_events lebih tua dari N hari}
        {--failed-hours=168 : Hapus failed_jobs lebih tua dari N jam}
        {--dry-run : Hitung baris yang akan dihapus tanpa menghapus data}';

    protected $description = 'Pangkas data historis agar database JawsDB MySQL (5 MB Kitefin) tetap berada di bawah batas kuota.';

    public function handle(): int
    {
        $telemetryDays = max(1, (int) $this->option('telemetry-days'));
        $maxTelemetryRows = max(0, (int) $this->option('max-telemetry-rows'));
        $notifDays = max(1, (int) $this->option('notif-days'));
        $eventDays = max(1, (int) $this->option('event-days'));
        $failedHours = max(1, (int) $this->option('failed-hours'));
        $dryRun = (bool) $this->option('dry-run');

        $modeLabel = $dryRun ? '[DRY-RUN]' : '[PRUNE]';
        $this->info("{$modeLabel} Menjalankan pemangkasan data ORION...");

        $telemetryCutoff = now()->subDays($telemetryDays);
        $notifCutoff = now()->subDays($notifDays);
        $eventCutoff = now()->subDays($eventDays);
        $failedCutoff = now()->subHours($failedHours);
        $now = now();
        $nowTs = $now->getTimestamp();

        $summary = [
            'telemetry_by_age' => 0,
            'telemetry_by_cap' => 0,
            'notification_logs' => 0,
            'system_events' => 0,
            'failed_jobs' => 0,
            'expired_tokens' => 0,
            'expired_cache' => 0,
        ];

        // 1. telemetry_logs berdasarkan umur hari
        if (Schema::hasTable('telemetry_logs')) {
            $ageQuery = DB::table('telemetry_logs')->where('created_at', '<', $telemetryCutoff);
            $summary['telemetry_by_age'] = $ageQuery->count();
            if (! $dryRun && $summary['telemetry_by_age'] > 0) {
                $this->deleteInChunks('telemetry_logs', 'id', fn ($q) => $q->where('created_at', '<', $telemetryCutoff));
            }

            // 2. Rem darurat batas keras total baris telemetry_logs
            if ($maxTelemetryRows > 0) {
                $remaining = $dryRun
                    ? max(0, DB::table('telemetry_logs')->count() - $summary['telemetry_by_age'])
                    : DB::table('telemetry_logs')->count();

                if ($remaining > $maxTelemetryRows) {
                    $excess = $remaining - $maxTelemetryRows;
                    $summary['telemetry_by_cap'] = $excess;

                    if (! $dryRun) {
                        $deleted = 0;
                        while ($deleted < $excess) {
                            $take = min(500, $excess - $deleted);
                            $ids = DB::table('telemetry_logs')
                                ->orderBy('id')
                                ->limit($take)
                                ->pluck('id')
                                ->all();

                            if ($ids === []) {
                                break;
                            }

                            $affected = DB::table('telemetry_logs')->whereIn('id', $ids)->delete();
                            $deleted += $affected;
                            if ($affected === 0) {
                                break;
                            }
                        }
                    }
                }
            }
        }

        // 3. notification_logs
        if (Schema::hasTable('notification_logs')) {
            $summary['notification_logs'] = DB::table('notification_logs')
                ->where('created_at', '<', $notifCutoff)
                ->count();
            if (! $dryRun && $summary['notification_logs'] > 0) {
                $this->deleteInChunks('notification_logs', 'id', fn ($q) => $q->where('created_at', '<', $notifCutoff));
            }
        }

        // 4. system_events
        if (Schema::hasTable('system_events')) {
            $summary['system_events'] = DB::table('system_events')
                ->where('created_at', '<', $eventCutoff)
                ->count();
            if (! $dryRun && $summary['system_events'] > 0) {
                $this->deleteInChunks('system_events', 'id', fn ($q) => $q->where('created_at', '<', $eventCutoff));
            }
        }

        // 5. failed_jobs
        if (Schema::hasTable('failed_jobs')) {
            $summary['failed_jobs'] = DB::table('failed_jobs')
                ->where('failed_at', '<', $failedCutoff)
                ->count();
            if (! $dryRun && $summary['failed_jobs'] > 0) {
                DB::table('failed_jobs')->where('failed_at', '<', $failedCutoff)->delete();
            }
        }

        // 6. Token Sanctum kedaluwarsa
        if (Schema::hasTable('personal_access_tokens')) {
            $summary['expired_tokens'] = DB::table('personal_access_tokens')
                ->whereNotNull('expires_at')
                ->where('expires_at', '<', $now)
                ->count();
            if (! $dryRun && $summary['expired_tokens'] > 0) {
                DB::table('personal_access_tokens')
                    ->whereNotNull('expires_at')
                    ->where('expires_at', '<', $now)
                    ->delete();
            }
        }

        // 7. Cache kedaluwarsa saat CACHE_STORE=database
        if (strtolower((string) config('cache.default', 'database')) === 'database' && Schema::hasTable('cache')) {
            $summary['expired_cache'] = DB::table('cache')
                ->where('expiration', '<', $nowTs)
                ->count();
            if (! $dryRun && $summary['expired_cache'] > 0) {
                DB::table('cache')->where('expiration', '<', $nowTs)->delete();
            }
            if (! $dryRun && Schema::hasTable('cache_locks')) {
                DB::table('cache_locks')->where('expiration', '<', $nowTs)->delete();
            }
        }

        $actionWord = $dryRun ? 'akan dihapus' : 'dihapus';
        $this->line("- telemetry_logs (umur > {$telemetryDays} hari): {$summary['telemetry_by_age']} {$actionWord}");
        $this->line("- telemetry_logs (rem batas {$maxTelemetryRows} baris): {$summary['telemetry_by_cap']} {$actionWord}");
        $this->line("- notification_logs (umur > {$notifDays} hari): {$summary['notification_logs']} {$actionWord}");
        $this->line("- system_events (umur > {$eventDays} hari): {$summary['system_events']} {$actionWord}");
        $this->line("- failed_jobs (umur > {$failedHours} jam): {$summary['failed_jobs']} {$actionWord}");
        $this->line("- personal_access_tokens kedaluwarsa: {$summary['expired_tokens']} {$actionWord}");
        $this->line("- cache kedaluwarsa (database): {$summary['expired_cache']} {$actionWord}");

        return self::SUCCESS;
    }

    /**
     * Hapus per batch 500 ID agar kompatibel di MySQL 8 dan SQLite tanpa lock panjang.
     *
     * @param  callable(\Illuminate\Database\Query\Builder): \Illuminate\Database\Query\Builder  $constraint
     */
    private function deleteInChunks(string $table, string $pk, callable $constraint): void
    {
        while (true) {
            $ids = $constraint(DB::table($table))
                ->orderBy($pk)
                ->limit(500)
                ->pluck($pk)
                ->all();

            if ($ids === []) {
                break;
            }

            $deleted = DB::table($table)->whereIn($pk, $ids)->delete();
            if ($deleted === 0) {
                break;
            }
        }
    }
}
