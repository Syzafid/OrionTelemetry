<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('node_configs') && ! Schema::hasColumn('node_configs', 'deep_sleep_enabled')) {
            Schema::table('node_configs', function (Blueprint $table) {
                $table->boolean('deep_sleep_enabled')->default(false)->after('sleep_cfg');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('node_configs') && Schema::hasColumn('node_configs', 'deep_sleep_enabled')) {
            Schema::table('node_configs', function (Blueprint $table) {
                $table->dropColumn('deep_sleep_enabled');
            });
        }
    }
};
