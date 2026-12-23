<?php

namespace App\Models;

use App\Models\Concerns\BelongsToBranch;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class NodeConfig extends Model
{
    use BelongsToBranch;

    protected $table = 'node_configs';

    protected $primaryKey = 'unit_id';

    public $incrementing = false;

    protected $keyType = 'string';

    public $timestamps = false;

    protected $fillable = [
        'unit_id',
        'branch_id',
        'sleep_cfg',
        'deep_sleep_enabled',
        'fast_poll_s',
        'crit_v',
        'debounce_cnt',
        'cal_slope',
        'cal_offset',
        'pending_ack',
        'updated_at',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'deep_sleep_enabled' => 'boolean',
            'crit_v' => 'float',
            'cal_slope' => 'float',
            'cal_offset' => 'float',
            'pending_ack' => 'boolean',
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
     * @return BelongsTo<Vehicle, $this>
     */
    public function vehicle(): BelongsTo
    {
        return $this->belongsTo(Vehicle::class, 'unit_id', 'unit_id');
    }
}
