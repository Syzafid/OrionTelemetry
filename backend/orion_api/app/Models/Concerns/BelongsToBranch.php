<?php

namespace App\Models\Concerns;

use App\Support\BranchContext;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

trait BelongsToBranch
{
    public static function bootBelongsToBranch(): void
    {
        static::addGlobalScope('branch', function (Builder $builder) {
            if (! app()->bound(BranchContext::class)) {
                return;
            }

            /** @var BranchContext $context */
            $context = app(BranchContext::class);
            if ($context->isBypassed()) {
                return;
            }

            $branchId = $context->branchId();
            if ($branchId === null) {
                return;
            }

            $builder->where($builder->getModel()->getTable().'.branch_id', $branchId);
        });

        static::creating(function (Model $model) {
            if ($model->getAttribute('branch_id') !== null) {
                return;
            }

            if (! app()->bound(BranchContext::class)) {
                return;
            }

            $branchId = app(BranchContext::class)->branchId();
            if ($branchId !== null) {
                $model->setAttribute('branch_id', $branchId);
            }
        });
    }
}
