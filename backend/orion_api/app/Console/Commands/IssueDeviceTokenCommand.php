<?php

namespace App\Console\Commands;

use App\Models\DeviceCredential;
use App\Models\SystemEvent;
use App\Models\Vehicle;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

class IssueDeviceTokenCommand extends Command
{
    protected $signature = 'orion:issue-device-token
        {unit_id : ID unit kendaraan, mis. MITSUBISHI-STOCK-01}
        {--label= : Label perangkat opsional}';

    protected $description = 'Terbitkan atau rotasi token autentikasi unik perangkat ESP32 (hanya SHA-256 hash yang disimpan)';

    public function handle(): int
    {
        $unitId = strtoupper(trim((string) $this->argument('unit_id')));
        $label = trim((string) ($this->option('label') ?? ''));

        if ($unitId === '') {
            $this->error('Parameter unit_id wajib diisi.');

            return self::FAILURE;
        }

        $vehicle = Vehicle::withoutGlobalScopes()->where('unit_id', $unitId)->first();
        if (! $vehicle) {
            $this->error("Unit {$unitId} tidak ditemukan di database.");

            return self::FAILURE;
        }

        $branchId = (int) $vehicle->branch_id;
        $plainToken = 'orion_dev_'.bin2hex(random_bytes(24));
        $tokenHash = hash('sha256', $plainToken);
        $fingerprint = substr($tokenHash, 0, 8);

        $isRotation = DB::transaction(function () use ($unitId, $branchId, $label, $tokenHash, $fingerprint): bool {
            $existing = DeviceCredential::withoutGlobalScopes()->where('unit_id', $unitId)->first();
            $rotated = $existing !== null;

            if ($existing) {
                $existing->branch_id = $branchId;
                $existing->token_hash = $tokenHash;
                $existing->label = $label !== '' ? $label : $existing->label;
                $existing->last_used_at = null;
                $existing->revoked_at = null;
                $existing->save();
            } else {
                DeviceCredential::withoutGlobalScopes()->create([
                    'unit_id' => $unitId,
                    'branch_id' => $branchId,
                    'token_hash' => $tokenHash,
                    'label' => $label !== '' ? $label : "Node {$unitId}",
                    'last_used_at' => null,
                    'revoked_at' => null,
                ]);
            }

            SystemEvent::withoutGlobalScopes()->create([
                'branch_id' => $branchId,
                'unit_id' => $unitId,
                'event_type' => 'DEVICE_TOKEN_ISSUED',
                'severity' => 'INFO',
                'message' => $rotated
                    ? "Token perangkat {$unitId} dirotasi via CLI (fingerprint {$fingerprint})"
                    : "Token perangkat {$unitId} diterbitkan via CLI (fingerprint {$fingerprint})",
                'created_at' => now(),
            ]);

            return $rotated;
        });

        $actionLabel = $isRotation ? 'dirotasi' : 'diterbitkan';
        $this->info("Token perangkat {$unitId} berhasil {$actionLabel} (fingerprint: {$fingerprint}).");
        $this->line('Token plaintext (ditampilkan SATU KALI, jangan simpan di log publik atau git):');
        $this->line($plainToken);
        $this->line("Perintah provisioning Serial USB ESP32: SET_TOKEN:{$plainToken}");

        return self::SUCCESS;
    }
}
