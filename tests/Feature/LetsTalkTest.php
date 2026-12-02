<?php

namespace Tests\Feature;

use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class LetsTalkTest extends TestCase
{
    /**
     * @var array<string, string>
     */
    private array $validLead = [
        'full_name' => 'Budi Santoso',
        'whatsapp' => '0812 3456 7890',
        'vendor' => 'PT Contoh',
        'message' => 'Butuh dokumentasi konser bulan depan.',
    ];

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'services.supabase.url' => 'https://example-project.supabase.co',
            'services.supabase.service_role_key' => 'test-service-role-key',
            'services.supabase.leads_table' => 'leads',
        ]);
    }

    public function test_lead_is_sent_to_supabase(): void
    {
        Http::fake(['example-project.supabase.co/*' => Http::response(null, 201)]);

        $this->postJson(route('lets-talk.store'), $this->validLead)
            ->assertCreated()
            ->assertJson(['message' => 'Terima kasih! Pesan Anda sudah kami terima.']);

        Http::assertSent(function (Request $request): bool {
            return $request->url() === 'https://example-project.supabase.co/rest/v1/leads'
                && $request->method() === 'POST'
                && $request->hasHeader('apikey', 'test-service-role-key')
                && $request->hasHeader('Authorization', 'Bearer test-service-role-key')
                && $request['client_name'] === 'Budi Santoso'
                && $request['whatsapp'] === '0812 3456 7890'
                && $request['company'] === 'PT Contoh'
                && $request['notes'] === '[Website] Butuh dokumentasi konser bulan depan.'
                && $request['lead_date'] === now('Asia/Jakarta')->toDateString()
                && $request['source'] === 'Lainnya';
        });
    }

    public function test_new_secret_key_is_sent_only_as_apikey_header(): void
    {
        config(['services.supabase.service_role_key' => 'sb_secret_test']);
        Http::fake(['example-project.supabase.co/*' => Http::response(null, 201)]);

        $this->postJson(route('lets-talk.store'), $this->validLead)->assertCreated();

        Http::assertSent(fn (Request $request): bool => $request->hasHeader('apikey', 'sb_secret_test')
            && ! $request->hasHeader('Authorization'));
    }

    public function test_missing_fields_are_rejected_without_calling_supabase(): void
    {
        Http::fake();

        $this->postJson(route('lets-talk.store'), ['full_name' => 'Budi'])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['whatsapp', 'vendor', 'message']);

        Http::assertNothingSent();
    }

    public function test_invalid_whatsapp_number_is_rejected(): void
    {
        Http::fake();

        $this->postJson(route('lets-talk.store'), [...$this->validLead, 'whatsapp' => 'bukan-nomor'])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['whatsapp']);

        Http::assertNothingSent();
    }

    public function test_supabase_failure_returns_error(): void
    {
        Http::fake(['example-project.supabase.co/*' => Http::response(['message' => 'relation does not exist'], 404)]);

        $this->postJson(route('lets-talk.store'), $this->validLead)
            ->assertStatus(502);
    }

    public function test_missing_configuration_returns_service_unavailable(): void
    {
        config(['services.supabase.service_role_key' => null]);
        Http::fake();

        $this->postJson(route('lets-talk.store'), $this->validLead)
            ->assertStatus(503);

        Http::assertNothingSent();
    }

    public function test_submissions_are_rate_limited(): void
    {
        Http::fake(['example-project.supabase.co/*' => Http::response(null, 201)]);

        for ($attempt = 0; $attempt < 5; $attempt++) {
            $this->postJson(route('lets-talk.store'), $this->validLead)->assertCreated();
        }

        $this->postJson(route('lets-talk.store'), $this->validLead)->assertTooManyRequests();
    }
}
