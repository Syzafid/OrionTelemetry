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
        'sync_timeout_sec' => (int) env('ORION_NOTIF_SYNC_TIMEOUT_SEC', 3),
        'frontend_url' => rtrim((string) env('ORION_FRONTEND_URL', 'https://www.oriontelemetry.tech'), '/'),

        'telegram' => [
            'enabled' => (bool) env('TELEGRAM_ENABLED', false),
            'bot_token' => trim((string) env('TELEGRAM_BOT_TOKEN', ''), " \t\n\r\0\x0B\"'"),
            'bot_username' => ltrim((string) env('TELEGRAM_BOT_USERNAME', ''), '@'),
            'webhook_secret' => trim((string) env('TELEGRAM_WEBHOOK_SECRET', ''), " \t\n\r\0\x0B\"'"),
            'timeout_sec' => 5,
        ],

        'web_push' => [
            'enabled' => (bool) env('WEB_PUSH_ENABLED', false),
            'subject' => trim((string) env('WEB_PUSH_SUBJECT', 'mailto:admin@oriontelemetry.tech')),
            'public_key' => trim((string) env('WEB_PUSH_PUBLIC_KEY', ''), " \t\n\r\0\x0B\"'"),
            'private_key' => trim((string) env('WEB_PUSH_PRIVATE_KEY', ''), " \t\n\r\0\x0B\"'"),
            'ttl_sec' => (int) env('WEB_PUSH_TTL_SEC', 86400),
            'timeout_sec' => 5,
        ],

        'whatsapp' => [
            'enabled' => (bool) env('WHATSAPP_ENABLED', false),
            'driver' => strtolower(trim((string) env('WHATSAPP_DRIVER', 'fonnte'))),
            'timeout_sec' => (int) env('WHATSAPP_TIMEOUT_SEC', 10),
            'fonnte' => [
                'api_url' => (string) env('FONNTE_API_URL', 'https://api.fonnte.com/send'),
                'token' => (string) env('FONNTE_TOKEN', ''),
            ],
            'waha' => [
                'base_url' => rtrim((string) env('WAHA_BASE_URL', 'http://waha:3000'), '/'),
                'api_key' => (string) env('WAHA_API_KEY', ''),
                'session' => (string) env('WAHA_SESSION', 'default'),
            ],
            'meta_cloud' => [
                'api_version' => (string) env('META_WA_API_VERSION', 'v21.0'),
                'phone_number_id' => (string) env('META_WA_PHONE_NUMBER_ID', ''),
                'access_token' => (string) env('META_WA_ACCESS_TOKEN', ''),
                'template_name' => (string) env('META_WA_TEMPLATE_NAME', 'orion_telemetry_alert'),
                'template_lang' => (string) env('META_WA_TEMPLATE_LANG', 'id'),
            ],
        ],
    ],

    'assistant' => [
        'enabled' => (bool) env('ORION_AI_ENABLED', false),
        'max_question_chars' => (int) env('ORION_AI_MAX_QUESTION_CHARS', 600),
        'max_tool_rounds' => (int) env('ORION_AI_MAX_TOOL_ROUNDS', 2),
        'knowledge_path' => resource_path('knowledge/orion_knowledge.md'),

        'gemini' => [
            'api_key' => trim((string) env('GEMINI_API_KEY', ''), " \t\n\r\0\x0B\"'"),
            'model' => trim((string) env('GEMINI_MODEL', 'gemini-3.5-flash-lite'), " \t\n\r\0\x0B\"'"),
            'timeout_sec' => (int) env('GEMINI_TIMEOUT_SEC', 10),
            'connect_timeout_sec' => (int) env('GEMINI_CONNECT_TIMEOUT_SEC', 5),
        ],

        'groq' => [
            'api_key' => trim((string) env('GROQ_API_KEY', ''), " \t\n\r\0\x0B\"'"),
            'model' => trim((string) env('GROQ_MODEL', 'openai/gpt-oss-120b'), " \t\n\r\0\x0B\"'"),
            'timeout_sec' => (int) env('GROQ_TIMEOUT_SEC', 10),
            'connect_timeout_sec' => (int) env('GROQ_CONNECT_TIMEOUT_SEC', 5),
        ],
    ],
];
