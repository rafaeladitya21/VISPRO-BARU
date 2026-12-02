<?php

namespace App\Http\Controllers;

use App\Http\Requests\StoreLetsTalkRequest;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * Menyimpan kiriman form "Let's talk" ke tabel Supabase (lewat REST API Supabase),
 * yang kemudian dibaca oleh aplikasi internal di Vercel.
 */
class LetsTalkController extends Controller
{
    public function __invoke(StoreLetsTalkRequest $request): JsonResponse
    {
        $supabaseUrl = config('services.supabase.url');
        $serviceRoleKey = config('services.supabase.service_role_key');

        if (blank($supabaseUrl) || blank($serviceRoleKey)) {
            Log::error('Supabase belum dikonfigurasi: isi SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY di .env');

            return response()->json(['message' => 'Layanan sedang tidak tersedia. Silakan hubungi kami lewat WhatsApp.'], 503);
        }

        // Dipetakan ke kolom tabel CRM `leads` yang sudah ada; stage memakai default tabel (HOLD).
        // source dibatasi leads_source_check (Relasi/Instagram/Omvis/Lainnya), jadi asal website ditandai di notes.
        $lead = [
            'client_name' => $request->validated('full_name'),
            'company' => $request->validated('vendor'),
            'whatsapp' => $request->validated('whatsapp'),
            'notes' => '[Website] '.$request->validated('message'),
            'lead_date' => now('Asia/Jakarta')->toDateString(),
            'source' => 'Lainnya',
        ];

        try {
            $supabaseRequest = Http::withHeaders([
                'apikey' => $serviceRoleKey,
                'Prefer' => 'return=minimal',
            ]);

            // Kunci baru (sb_secret_...) cukup lewat header apikey; kunci lama (JWT service_role) juga sebagai Bearer
            if (! str_starts_with($serviceRoleKey, 'sb_')) {
                $supabaseRequest = $supabaseRequest->withToken($serviceRoleKey);
            }

            $response = $supabaseRequest
                ->timeout(10)
                ->post(rtrim($supabaseUrl, '/').'/rest/v1/'.config('services.supabase.leads_table'), $lead);
        } catch (ConnectionException $exception) {
            Log::error('Gagal terhubung ke Supabase', ['error' => $exception->getMessage()]);

            return response()->json(['message' => 'Gagal mengirim. Silakan coba lagi.'], 502);
        }

        if ($response->failed()) {
            Log::error('Supabase menolak data form Let\'s talk', ['status' => $response->status(), 'body' => $response->body()]);

            return response()->json(['message' => 'Gagal mengirim. Silakan coba lagi.'], 502);
        }

        return response()->json(['message' => 'Terima kasih! Pesan Anda sudah kami terima.'], 201);
    }
}
