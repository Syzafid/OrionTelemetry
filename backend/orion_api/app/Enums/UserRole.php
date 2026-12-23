<?php

namespace App\Enums;

enum UserRole: string
{
    case SUPER_ADMIN = 'SUPER_ADMIN';
    case BRANCH_ADMIN = 'BRANCH_ADMIN';
    case SERVICE_TECH = 'SERVICE_TECH';
    case YARD_STAFF = 'YARD_STAFF';

    /**
     * @return array<string, bool>
     */
    public function permissions(): array
    {
        $isSuper = $this === self::SUPER_ADMIN;
        $isAdmin = $isSuper || $this === self::BRANCH_ADMIN;
        $isOps = $isAdmin || $this === self::SERVICE_TECH;

        return [
            'fleet.view' => true,
            'diagnostics.view' => true,
            'ops.ticket.manage' => $isOps,
            'ops.movement.tag' => $isOps,
            'ops.warmup.manage' => $isOps,
            'node.config.manage' => $isAdmin,
            'branch.manage' => $isSuper,
            'ui.global.manage' => $isSuper,
        ];
    }

    public function can(string $permission): bool
    {
        return $this->permissions()[$permission] ?? false;
    }
}
