<?php

namespace App\Models;

use App\Models\Concerns\BelongsToBranch;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class TelemetryLog extends Model
{
    use BelongsToBranch;

    protected $table = 'telemetry_logs';

    public $timestamps = false;

    protected $guarded = [];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'can_ok' => 'boolean',
            'engine_on' => 'boolean',
            'crit_alert' => 'boolean',
            'mil_on' => 'boolean',
            'v_bat' => 'float',
            'rtc_temp_c' => 'float',
            'daily_mah' => 'float',
            'load_pct' => 'float',
            'tps_pct' => 'float',
            'ign_deg' => 'float',
            'maf_gs' => 'float',
            'fuel_pct' => 'float',
            'fuel_rate_lh' => 'float',
            'o2_v' => 'float',
            'stft_pct' => 'float',
            'ecu_v' => 'float',
            'created_at' => 'datetime',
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
     * @return BelongsTo<Vehicle, $this>
     */
    public function vehicle(): BelongsTo
    {
        return $this->belongsTo(Vehicle::class, 'unit_id', 'unit_id');
    }
}
