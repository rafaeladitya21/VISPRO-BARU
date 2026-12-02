/**
 * Efek "Hover Border Gradient" (port vanilla JS dari komponen HoverBorderGradient Aceternity UI).
 * Cahaya putih berputar di tepi tombol (pindah sisi tiap `duration` detik, searah jarum jam);
 * saat di-hover, cahaya melebar menjadi sorotan biru di seluruh tepi.
 *
 * Markup: elemen [data-hover-border-gradient] berisi .vp-hbg-glow (lihat resources/views/partials/header.blade.php).
 * Opsi: data-duration (detik, bawaan 1), data-clockwise="false" untuk arah sebaliknya.
 */
(function () {
    // Nilai gradien sumber, dipecah jadi angka supaya bisa diinterpolasi seperti Motion
    const MOVING_MAP = {
        TOP: { rx: 20.7, ry: 50, px: 50, py: 0, color: [255, 255, 255, 1] },
        LEFT: { rx: 16.6, ry: 43.1, px: 0, py: 50, color: [255, 255, 255, 1] },
        BOTTOM: { rx: 20.7, ry: 50, px: 50, py: 100, color: [255, 255, 255, 1] },
        RIGHT: { rx: 16.2, ry: 41.199999999999996, px: 100, py: 50, color: [255, 255, 255, 1] },
    };
    const HIGHLIGHT = { rx: 75, ry: 181.15942028985506, px: 50, py: 50, color: [50, 117, 248, 1] }; // #3275F8
    const DIRECTIONS = ['TOP', 'LEFT', 'BOTTOM', 'RIGHT'];

    function toCss(gradient) {
        const color = gradient.color;
        return 'radial-gradient(' + gradient.rx + '% ' + gradient.ry + '% at ' + gradient.px + '% ' + gradient.py + '%, '
            + 'rgba(' + Math.round(color[0]) + ', ' + Math.round(color[1]) + ', ' + Math.round(color[2]) + ', ' + color[3] + ') 0%, '
            + 'rgba(255, 255, 255, 0) 100%)';
    }

    function mix(from, to, progress) {
        const lerp = function (a, b) { return a + (b - a) * progress; };
        return {
            rx: lerp(from.rx, to.rx),
            ry: lerp(from.ry, to.ry),
            px: lerp(from.px, to.px),
            py: lerp(from.py, to.py),
            color: from.color.map(function (value, index) { return lerp(value, to.color[index]); }),
        };
    }

    function initHoverBorderGradient(container) {
        const glow = container.querySelector('.vp-hbg-glow');
        if (!glow) return;

        const durationMs = Number(container.dataset.duration || 1) * 1000;
        const clockwise = container.dataset.clockwise !== 'false';

        let hovered = false;
        let direction = 'TOP';
        let current = MOVING_MAP[direction];
        let frame = null;
        let interval = null;

        function render() {
            // Lewat variabel CSS: aturan global tema monokrom menimpa background inline dengan !important
            glow.style.setProperty('--vp-hbg-background', toCss(current));
        }

        // Setara animate={{ background: from -> to }} dengan transition { ease: "linear", duration }
        function animate(from, to) {
            if (frame !== null) cancelAnimationFrame(frame);
            const start = performance.now();
            function tick(now) {
                const progress = Math.min(1, (now - start) / durationMs);
                current = mix(from, to, progress);
                render();
                frame = progress < 1 ? requestAnimationFrame(tick) : null;
            }
            frame = requestAnimationFrame(tick);
        }

        function rotateDirection(currentDirection) {
            const currentIndex = DIRECTIONS.indexOf(currentDirection);
            const nextIndex = clockwise
                ? (currentIndex - 1 + DIRECTIONS.length) % DIRECTIONS.length
                : (currentIndex + 1) % DIRECTIONS.length;
            return DIRECTIONS[nextIndex];
        }

        function startRotation() {
            interval = setInterval(function () {
                direction = rotateDirection(direction);
                animate(current, MOVING_MAP[direction]);
            }, durationMs);
        }

        container.addEventListener('mouseenter', function () {
            hovered = true;
            clearInterval(interval);
            animate(MOVING_MAP[direction], HIGHLIGHT);
        });

        container.addEventListener('mouseleave', function () {
            hovered = false;
            animate(current, MOVING_MAP[direction]);
            startRotation();
        });

        render();
        if (!hovered) startRotation();
    }

    function initAll() {
        document.querySelectorAll('[data-hover-border-gradient]').forEach(initHoverBorderGradient);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initAll);
    } else {
        initAll();
    }
})();
