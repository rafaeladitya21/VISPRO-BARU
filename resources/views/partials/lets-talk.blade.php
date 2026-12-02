{{--
    Section Let's talk: split 2 kolom full-width. Latar grid 3D bergerak (public/js/talk-grid.js); kiri hitam berisi galeri foto portofolio berjalan (public/js/talk-gallery.js), kanan putih berisi form.
    Form dikirim ke LetsTalkController (POST /lets-talk) yang menyimpannya ke tabel Supabase.
    Gaya: public/css/monochrome.css (bagian "Let's talk").
--}}
@php
    $letsTalkWhatsappNumber = '6285746642358';

    /* Foto konser acak untuk galeri panel kiri (seri event musik), mis. SUNSET3.webp, FISTERIA12.webp */
    $letsTalkGalleryImages = collect(glob(public_path('images/*.webp')) ?: [])
        ->map(fn (string $path): string => basename($path))
        ->filter(fn (string $fileName): bool => (bool) preg_match('/^(FISTERIA|SUNSET|WEHEARUUU|PARTILIBUR)\d+\.webp$/', $fileName))
        ->shuffle()
        ->take(16)
        ->map(fn (string $fileName): string => asset('images/'.$fileName))
        ->values();
@endphp

<section id="lets-talk" class="vp-talk" aria-labelledby="vp-talk-heading">
    <div class="vp-talk-grid">
        <canvas class="vp-talk-grid-canvas" aria-hidden="true"></canvas>

        <div class="vp-talk-left" aria-hidden="true">
            <canvas class="vp-talk-gallery" data-images="{{ $letsTalkGalleryImages->toJson() }}"></canvas>
        </div>

        <div class="vp-talk-right">
            <div class="vp-talk-panel">
                <img src="{{ asset('apple-touch-icon.png') }}" alt="Visual Production" class="vp-talk-logo">
                <h2 id="vp-talk-heading" class="vp-talk-heading">Let's talk</h2>
                <p class="vp-talk-lead">Ceritakan kebutuhan Anda, tim kami akan segera menghubungi lewat WhatsApp di <a href="https://wa.me/{{ $letsTalkWhatsappNumber }}" target="_blank" rel="noopener">+62 857-4664-2358</a>.</p>

                <form class="vp-talk-form" id="vpTalkForm" action="{{ route('lets-talk.store') }}" method="POST" novalidate>
                    @csrf
                    <label class="vp-talk-field">
                        <span class="vp-talk-label">Nama lengkap</span>
                        <input type="text" name="full_name" autocomplete="name" placeholder="Nama lengkap Anda" required>
                    </label>

                    <label class="vp-talk-field">
                        <span class="vp-talk-label">No. WhatsApp</span>
                        <input type="tel" name="whatsapp" autocomplete="tel" inputmode="tel" placeholder="08xx xxxx xxxx" pattern="[0-9+\s\-]{8,20}" required>
                    </label>

                    <label class="vp-talk-field">
                        <span class="vp-talk-label">Nama vendor</span>
                        <input type="text" name="vendor" autocomplete="organization" placeholder="Nama vendor / perusahaan" required>
                    </label>

                    <label class="vp-talk-field">
                        <span class="vp-talk-label">Pesan</span>
                        <textarea name="message" rows="4" placeholder="Apa yang Anda butuhkan?" required></textarea>
                    </label>

                    <p class="vp-talk-error" id="vpTalkError" role="alert" hidden>Mohon lengkapi semua kolom dengan benar.</p>
                    <p class="vp-talk-success" id="vpTalkSuccess" role="status" hidden></p>

                    <button type="submit" class="vp-talk-submit">Kirim</button>
                </form>
            </div>
        </div>
    </div>
</section>

<script src="{{ asset('js/talk-grid.js') }}?v={{ @filemtime(public_path('js/talk-grid.js')) }}" defer></script>
<script src="{{ asset('js/talk-gallery.js') }}?v={{ @filemtime(public_path('js/talk-gallery.js')) }}" defer></script>

<script>
    (function () {
        const form = document.getElementById('vpTalkForm');
        if (!form) return;
        const errorBox = document.getElementById('vpTalkError');

        const successBox = document.getElementById('vpTalkSuccess');
        const submitButton = form.querySelector('.vp-talk-submit');

        function showError(message) {
            successBox.hidden = true;
            errorBox.textContent = message;
            errorBox.hidden = false;
        }

        form.addEventListener('submit', async (event) => {
            event.preventDefault();

            if (!form.checkValidity()) {
                showError('Mohon lengkapi semua kolom dengan benar.');
                form.querySelector(':invalid')?.focus();
                return;
            }
            errorBox.hidden = true;
            successBox.hidden = true;
            submitButton.disabled = true;
            submitButton.textContent = 'Mengirim...';

            try {
                const response = await fetch(form.action, {
                    method: 'POST',
                    headers: { 'Accept': 'application/json' },
                    body: new FormData(form),
                });
                const result = await response.json().catch(() => ({}));

                if (!response.ok) {
                    const firstError = result.errors ? Object.values(result.errors)[0][0] : null;
                    showError(firstError || result.message || 'Gagal mengirim. Silakan coba lagi.');
                    return;
                }

                form.reset();
                successBox.textContent = result.message || 'Terima kasih! Pesan Anda sudah kami terima.';
                successBox.hidden = false;
            } catch (error) {
                showError('Koneksi bermasalah. Silakan coba lagi.');
            } finally {
                submitButton.disabled = false;
                submitButton.textContent = 'Kirim';
            }
        });
    })();
</script>
