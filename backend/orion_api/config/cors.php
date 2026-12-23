<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Cross-Origin Resource Sharing (CORS) Configuration
    |--------------------------------------------------------------------------
    |
    | Strict allowlist configured via CORS_ALLOWED_ORIGINS environment variable.
    | API uses stateless Sanctum Bearer tokens without cross-origin cookies.
    |
    */

    'paths' => ['api/*', 'sanctum/csrf-cookie'],

    'allowed_methods' => ['*'],

    'allowed_origins' => array_values(array_filter(array_map(
        'trim',
        explode(',', (string) env(
            'CORS_ALLOWED_ORIGINS',
            'https://www.oriontelemetry.tech,http://localhost:3000,http://localhost:5173,http://localhost:8080,http://127.0.0.1:8080'
        ))
    ))),

    'allowed_origins_patterns' => [],

    'allowed_headers' => ['*'],

    'exposed_headers' => ['X-Orion-Cache'],

    'max_age' => 3600,

    'supports_credentials' => false,

];
