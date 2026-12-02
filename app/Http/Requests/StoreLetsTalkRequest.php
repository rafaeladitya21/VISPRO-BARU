<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Validasi form "Let's talk" sebelum dikirim ke Supabase.
 */
class StoreLetsTalkRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /**
     * @return array<string, array<int, string>>
     */
    public function rules(): array
    {
        return [
            'full_name' => ['required', 'string', 'max:120'],
            'whatsapp' => ['required', 'string', 'regex:/^[0-9+\s\-]{8,20}$/'],
            'vendor' => ['required', 'string', 'max:160'],
            'message' => ['required', 'string', 'max:3000'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'required' => 'Mohon lengkapi semua kolom.',
            'whatsapp.regex' => 'Nomor WhatsApp tidak valid.',
            'max' => 'Isian terlalu panjang.',
        ];
    }
}
