<?php

namespace App\Models;

use App\Models\Concerns\BelongsToBranch;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

class Vehicle extends Model
{
    use BelongsToBranch;

    protected $table = 'vehicles';

    protected $primaryKey = 'unit_id';

    public $incrementing = false;

    protected $keyType = 'string';

    public $timestamps = false;

    protected $guarded = [];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'in_yard' => 'boolean',
            'can_ok' => 'boolean',
            'mil_on' => 'boolean',
            'v_bat' => 'float',
            'rtc_temp_c' => 'float',
            'load_pct' => 'float',
            'tps_pct' => 'float',
            'ign_deg' => 'float',
            'maf_gs' => 'float',
            'fuel_pct' => 'float',
            'fuel_rate_lh' => 'float',
            'o2_v' => 'float',
            'stft_pct' => 'float',
            'ecu_v' => 'float',
            'last_seen' => 'datetime',
            'updated_at' => 'datetime',
        ];
    }

    /**
     * @return BelongsTo<Branch, $this>
     */
    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class);
    }

    /**
     * @return HasOne<NodeConfig, $this>
     */
    public function nodeConfig(): HasOne
    {
        return $this->hasOne(NodeConfig::class, 'unit_id', 'unit_id');
    }

    /**
     * @return HasOne<DeviceCredential, $this>
     */
    public function deviceCredential(): HasOne
    {
        return $this->hasOne(DeviceCredential::class, 'unit_id', 'unit_id');
    }

    /**
     * @return HasMany<TelemetryLog, $this>
     */
    public function telemetryLogs(): HasMany
    {
        return $this->hasMany(TelemetryLog::class, 'unit_id', 'unit_id');
    }

    /**
     * @return HasMany<MovementEvent, $this>
     */
    public function movementEvents(): HasMany
    {
        return $this->hasMany(MovementEvent::class, 'unit_id', 'unit_id');
    }

    /**
     * @return HasOne<MaintenanceTicket, $this>
     */
    public function ticket(): HasOne
    {
        return $this->hasOne(MaintenanceTicket::class, 'unit_id', 'unit_id');
    }
}
