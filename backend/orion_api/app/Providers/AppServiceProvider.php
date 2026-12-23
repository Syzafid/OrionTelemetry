<?php

namespace App\Providers;

use App\Contracts\OrionAssistantInterface;
use App\Contracts\TelegramTransportInterface;
use App\Contracts\WebPushTransportInterface;
use App\Contracts\WhatsAppTransportInterface;
use App\Events\OrionTelemetryAlertRaised;
use App\Listeners\QueueOrionTelemetryAlert;
use App\Models\User;
use App\Services\Assistant\OrionAiAssistantService;
use App\Services\Notifications\TelegramBotClient;
use App\Services\Notifications\WebPushClient;
use App\Services\Notifications\WhatsAppClient;
use App\Support\BranchContext;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    private const RBAC_PERMISSIONS = [
        'fleet.view',
        'diagnostics.view',
        'ops.ticket.manage',
        'ops.movement.tag',
        'ops.warmup.manage',
        'node.config.manage',
        'branch.manage',
        'ui.global.manage',
    ];

    /**
     * Register any application services.
     */
    public function register(): void
    {
        $this->app->scoped(BranchContext::class, fn () => new BranchContext);
        $this->app->bind(TelegramTransportInterface::class, TelegramBotClient::class);
        $this->app->bind(WebPushTransportInterface::class, WebPushClient::class);
        $this->app->bind(WhatsAppTransportInterface::class, WhatsAppClient::class);
        $this->app->bind(OrionAssistantInterface::class, OrionAiAssistantService::class);
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        // Anti brute-force login limiter: max 5 req/min per IP + email
        RateLimiter::for('auth-login', function (Request $request) {
            $email = strtolower(trim((string) $request->input('email', '')));
            $key = $request->ip().'|'.$email;

            return Limit::perMinute(5)->by($key);
        });

        // Authenticated HMI operator API limiter: max 120 req/min per user (fallback IP)
        RateLimiter::for('hmi-api', function (Request $request) {
            $key = $request->user()?->id ? 'user:'.$request->user()->id : 'ip:'.$request->ip();

            return Limit::perMinute(120)->by($key);
        });

        // ESP32 telemetry ingest limiter: max 120 req/min per X-Orion-Node header (fallback IP)
        RateLimiter::for('esp32-ingest', function (Request $request) {
            $node = strtoupper(trim((string) $request->header('X-Orion-Node', '')));
            $key = $node !== '' ? 'node:'.$node : 'ip:'.$request->ip();

            return Limit::perMinute(120)->by($key);
        });

        // Telegram webhook limiter: max 120 req/min per IP
        RateLimiter::for('telegram-webhook', function (Request $request) {
            return Limit::perMinute(120)->by('tg:'.$request->ip());
        });

        // Notification test button limiter: max 6 req/min per user
        RateLimiter::for('notif-test', function (Request $request) {
            $key = $request->user()?->id ? 'nt:'.$request->user()->id : 'nt:'.$request->ip();

            return Limit::perMinute(6)->by($key);
        });

        // AI Assistant limiter: max 20 req/min per user
        RateLimiter::for('ai-assistant', function (Request $request) {
            $key = $request->user()?->id ? 'ai:'.$request->user()->id : 'ai:'.$request->ip();

            return Limit::perMinute(20)->by($key);
        });

        Event::listen(OrionTelemetryAlertRaised::class, QueueOrionTelemetryAlert::class);

        foreach (self::RBAC_PERMISSIONS as $permission) {
            Gate::define($permission, fn (User $user): bool => $user->hasPermission($permission));
        }
    }
}
