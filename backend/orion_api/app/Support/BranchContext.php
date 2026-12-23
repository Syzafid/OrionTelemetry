<?php

namespace App\Support;

class BranchContext
{
    private ?int $branchId = null;

    private bool $bypass = false;

    public function setBranchId(?int $id): void
    {
        $this->branchId = $id;
    }

    public function branchId(): ?int
    {
        return $this->branchId;
    }

    public function setBypass(bool $bypass): void
    {
        $this->bypass = $bypass;
    }

    public function isBypassed(): bool
    {
        return $this->bypass;
    }

    public function reset(): void
    {
        $this->branchId = null;
        $this->bypass = false;
    }
}
