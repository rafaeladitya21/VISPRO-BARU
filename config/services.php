<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Mailgun, Postmark, AWS and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'postmark' => [
        'key' => env('POSTMARK_API_KEY'),
    ],

    'resend' => [
        'key' => env('RESEND_API_KEY'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    'slack' => [
        'notifications' => [
            'bot_user_oauth_token' => env('SLACK_BOT_USER_OAUTH_TOKEN'),
            'channel' => env('SLACK_BOT_USER_DEFAULT_CHANNEL'),
        ],
    ],

    'joinbareng' => [
        'url' => env('JOINBARENG_API_URL', 'https://joinbareng.com/api/ai-proxy-v2'),
        'key' => env('JOINBARENG_API_KEY'),
        'model' => env('JOINBARENG_MODEL', 'claude-opus-4-7'),
    ],

    /*
     * Supabase: tujuan data form "Let's talk" (dibaca aplikasi internal di Vercel).
     * Kunci service role hanya dipakai di server, jangan pernah dikirim ke browser.
     */
    'supabase' => [
        'url' => env('SUPABASE_URL'),
        'service_role_key' => env('SUPABASE_SERVICE_ROLE_KEY'),
        'leads_table' => env('SUPABASE_LEADS_TABLE', 'leads_web'),
    ],

];
