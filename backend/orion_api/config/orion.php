<?php

return [
    'require_device_token' => (bool) env('NODE_REQUIRE_DEVICE_TOKEN', false),
    'node_auth_token' => (string) env('NODE_AUTH_TOKEN', ''),
    'online_threshold_sec' => 10,
    'snapshot_cache_ttl_sec' => 2,
    'min_valid_trip_sec' => 60,
    'max_valid_trip_gap_sec' => 30 * 86400,
    'mass_disconnect_ratio' => 0.66,
    'mass_disconnect_min_units' => 2,

    'notifications' => [
        'enabled' => (bool) env('ORION_ALERTS_ENABLED', false),
        'max_age_min' => (int) env('ORION_ALERT_MAX_AGE_MIN', 30),
        'frontend_url' => rtrim((string) env('ORION_FRONTEND_URL', 'https://www.oriontelemetry.tech'), '/'),

        'telegram' => [
            'enabled' => (bool) env('TELEGRAM_ENABLED', false),
            'bot_token' => (string) env('TELEGRAM_BOT_TOKEN', ''),
            'bot_username' => ltrim((string) env('TELEGRAM_BOT_USERNAME', ''), '@'),
            'webhook_secret' => (string) env('TELEGRAM_WEBHOOK_SECRET', ''),
            'timeout_sec' => 5,
        ],

        'web_push' => [
            'enabled' => (bool) env('WEB_PUSH_ENABLED', false),
            'subject' => (string) env('WEB_PUSH_SUBJECT', 'mailto:admin@oriontelemetry.tech'),
            'public_key' => (string) env('WEB_PUSH_PUBLIC_KEY', ''),
            'private_key' => (string) env('WEB_PUSH_PRIVATE_KEY', ''),
            'timeout_sec' => 5,
        ],
    ],

    'assistant' => [
        'enabled' => (bool) env('ORION_AI_ENABLED', false),
        'max_question_chars' => (int) env('ORION_AI_MAX_QUESTION_CHARS', 600),
        'max_tool_rounds' => (int) env('ORION_AI_MAX_TOOL_ROUNDS', 2),
        'knowledge_path' => resource_path('knowledge/orion_knowledge.md'),

        'gemini' => [
            'api_key' => (string) env('GEMINI_API_KEY', ''),
            'model' => (string) env('GEMINI_MODEL', 'gemini-2.5-flash-lite'),
            'timeout_sec' => (int) env('GEMINI_TIMEOUT_SEC', 10),
        ],

        'groq' => [
            'api_key' => (string) env('GROQ_API_KEY', ''),
            'model' => (string) env('GROQ_MODEL', 'llama-3.3-70b-versatile'),
            'timeout_sec' => (int) env('GROQ_TIMEOUT_SEC', 10),
        ],
    ],
];
