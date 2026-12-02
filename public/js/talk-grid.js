/**
 * Latar grid isometrik di seluruh section Let's talk (kiri hitam, kanan putih).
 * Sekelompok kotak naik menjadi balok 3D (membentuk "gunung") yang bergerak sendiri pelan secara serong
 * (kiri atas ke kanan bawah), lalu mengulang dari kiri atas. Tidak mengikuti kursor.
 * Di area panel kiri warnanya terang di atas hitam; di area lain gelap di atas putih.
 * Dengan prefers-reduced-motion: grid tetap tampil, tanpa gunung yang bergerak.
 *
 * Markup: resources/views/partials/lets-talk.blade.php (canvas.vp-talk-grid-canvas di dalam .vp-talk-grid).
 */
(function () {
    const canvas = document.querySelector('.vp-talk-grid-canvas');
    const panel = canvas ? canvas.closest('.vp-talk-grid') : null;
    const darkPanel = panel ? panel.querySelector('.vp-talk-left') : null;
    if (!canvas || !panel || !darkPanel) return;

    let context = canvas.getContext('2d');
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const CELL_SIZE = 46;
    const MAX_HEIGHT = 70;
    const MOUNTAIN_RADIUS_CELLS = 2.4;
    const EASING = 0.12;
    const IDLE_SPEED_PX_PER_SECOND = 70;
    const IDLE_HEIGHT_SCALE = 0.8;
    const DARK_BACKGROUND = '#0a0a0a';
    const LIGHT_BACKGROUND = '#ffffff';

    // Sumbu grid di layar: u turun landai ke kanan, v turun curam ke kiri (seperti referensi)
    const axisU = { x: CELL_SIZE * 0.9, y: CELL_SIZE * 0.36 };
    const axisV = { x: -CELL_SIZE * 0.46, y: CELL_SIZE * 0.62 };
    const determinant = axisU.x * axisV.y - axisV.x * axisU.y;

    let width = 0;
    let height = 0;
    let origin = { x: 0, y: 0 };
    let darkRect = { x: 0, y: 0, width: 0, height: 0 };
    let range = { minU: 0, maxU: 0, minV: 0, maxV: 0 };
    let heights = new Map();
    let idlePoint = null;
    let lastStepTime = null;
    let animationFrame = null;

    function toScreen(u, v, lift) {
        return {
            x: origin.x + u * axisU.x + v * axisV.x,
            y: origin.y + u * axisU.y + v * axisV.y - (lift || 0),
        };
    }

    function toGrid(x, y) {
        const dx = x - origin.x;
        const dy = y - origin.y;
        return {
            u: (dx * axisV.y - dy * axisV.x) / determinant,
            v: (axisU.x * dy - axisU.y * dx) / determinant,
        };
    }

    // Latar (warna + garis grid datar) tidak berubah tiap frame: digambar sekali ke kanvas offscreen
    let backgroundCache = null;
    let pixelRatio = 1;

    function resize() {
        const rect = panel.getBoundingClientRect();
        pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
        width = rect.width;
        height = rect.height;
        canvas.width = Math.round(width * pixelRatio);
        canvas.height = Math.round(height * pixelRatio);
        canvas.style.width = width + 'px';
        canvas.style.height = height + 'px';
        context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

        const darkBounds = darkPanel.getBoundingClientRect();
        darkRect = {
            x: darkBounds.left - rect.left,
            y: darkBounds.top - rect.top,
            width: darkBounds.width,
            height: darkBounds.height,
        };

        origin = { x: width / 2, y: height / 2 };
        const corners = [
            toGrid(0, 0), toGrid(width, 0), toGrid(0, height + MAX_HEIGHT), toGrid(width, height + MAX_HEIGHT),
        ];
        range = {
            minU: Math.floor(Math.min.apply(null, corners.map(function (c) { return c.u; }))) - 1,
            maxU: Math.ceil(Math.max.apply(null, corners.map(function (c) { return c.u; }))) + 1,
            minV: Math.floor(Math.min.apply(null, corners.map(function (c) { return c.v; }))) - 1,
            maxV: Math.ceil(Math.max.apply(null, corners.map(function (c) { return c.v; }))) + 1,
        };
        renderBackgroundCache();
        draw();
    }

    function shade(lightness) {
        const value = Math.round(lightness);
        return 'rgb(' + value + ',' + value + ',' + value + ')';
    }

    function isInDarkArea(x, y) {
        // Balok di tepi bisa bertitik tengah di luar canvas: jepit dulu ke dalam batas canvas
        x = Math.min(width - 1, Math.max(0, x));
        y = Math.min(height - 1, Math.max(0, y));
        return x >= darkRect.x && x < darkRect.x + darkRect.width && y >= darkRect.y && y < darkRect.y + darkRect.height;
    }

    function drawFlatGrid(strokeStyle) {
        context.strokeStyle = strokeStyle;
        context.lineWidth = 1;
        context.beginPath();
        for (let u = range.minU; u <= range.maxU; u += 1) {
            const start = toScreen(u, range.minV);
            const end = toScreen(u, range.maxV);
            context.moveTo(start.x, start.y);
            context.lineTo(end.x, end.y);
        }
        for (let v = range.minV; v <= range.maxV; v += 1) {
            const start = toScreen(range.minU, v);
            const end = toScreen(range.maxU, v);
            context.moveTo(start.x, start.y);
            context.lineTo(end.x, end.y);
        }
        context.stroke();
    }

    function polygon(points, fill, stroke) {
        context.beginPath();
        context.moveTo(points[0].x, points[0].y);
        for (let index = 1; index < points.length; index += 1) {
            context.lineTo(points[index].x, points[index].y);
        }
        context.closePath();
        context.fillStyle = fill;
        context.fill();
        context.strokeStyle = stroke;
        context.stroke();
    }

    function drawBlock(u, v, lift) {
        const t = Math.min(1, lift / MAX_HEIGHT);
        const center = toScreen(u + 0.5, v + 0.5);
        const isDark = isInDarkArea(center.x, center.y);
        // Area hitam: balok makin terang saat naik. Area putih: balok makin gelap saat naik.
        const top = isDark ? 24 + 170 * t : 245 - 150 * t;
        const leftSide = isDark ? top * 0.62 : top * 0.82;
        const rightSide = isDark ? top * 0.4 : top * 0.66;
        const edge = isDark
            ? 'rgba(255, 255, 255, ' + (0.12 + 0.45 * t).toFixed(3) + ')'
            : 'rgba(0, 0, 0, ' + (0.1 + 0.35 * t).toFixed(3) + ')';

        const ground10 = toScreen(u + 1, v);
        const ground11 = toScreen(u + 1, v + 1);
        const ground01 = toScreen(u, v + 1);
        const top00 = toScreen(u, v, lift);
        const top10 = toScreen(u + 1, v, lift);
        const top11 = toScreen(u + 1, v + 1, lift);
        const top01 = toScreen(u, v + 1, lift);

        // Hanya dua sisi yang menghadap penonton (u+1 dan v+1), lalu atap
        polygon([top10, top11, ground11, ground10], shade(leftSide), edge);
        polygon([top01, top11, ground11, ground01], shade(rightSide), edge);
        polygon([top00, top10, top11, top01], shade(top), edge);
    }

    function renderBackgroundCache() {
        backgroundCache = document.createElement('canvas');
        backgroundCache.width = canvas.width;
        backgroundCache.height = canvas.height;
        const mainContext = context;
        context = backgroundCache.getContext('2d');
        context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

        context.fillStyle = LIGHT_BACKGROUND;
        context.fillRect(0, 0, width, height);
        drawFlatGrid('rgba(0, 0, 0, 0.07)');

        context.save();
        context.beginPath();
        context.rect(darkRect.x, darkRect.y, darkRect.width, darkRect.height);
        context.clip();
        context.fillStyle = DARK_BACKGROUND;
        context.fillRect(darkRect.x, darkRect.y, darkRect.width, darkRect.height);
        drawFlatGrid('rgba(255, 255, 255, 0.09)');
        context.restore();

        context = mainContext;
    }

    function draw() {
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.drawImage(backgroundCache, 0, 0);
        context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

        const raised = [];
        heights.forEach(function (lift, key) {
            if (lift < 0.5) return;
            const parts = key.split(',');
            raised.push({ u: Number(parts[0]), v: Number(parts[1]), lift: lift });
        });

        // Urutan pelukis: yang lebih "belakang" (y layar lebih kecil) digambar dulu
        raised.sort(function (a, b) {
            return (a.u * axisU.y + a.v * axisV.y) - (b.u * axisU.y + b.v * axisV.y);
        });
        raised.forEach(function (block) {
            drawBlock(block.u, block.v, block.lift);
        });
    }

    // Titik bayangan yang berjalan serong; berulang dari kiri atas
    function advanceIdlePoint(deltaSeconds) {
        const length = Math.hypot(width, height) || 1;
        const directionX = width / length;
        const directionY = height / length;
        if (!idlePoint) {
            idlePoint = { x: width * 0.15, y: height * 0.15 };
        }
        idlePoint.x += directionX * IDLE_SPEED_PX_PER_SECOND * deltaSeconds;
        idlePoint.y += directionY * IDLE_SPEED_PX_PER_SECOND * deltaSeconds;
        const margin = CELL_SIZE * 4;
        if (idlePoint.x > width + margin || idlePoint.y > height + margin) {
            const offset = (Math.random() - 0.5) * width * 0.6;
            idlePoint = { x: -margin + Math.max(0, offset), y: -margin + Math.max(0, -offset) };
        }
        return idlePoint;
    }

    function step(now) {
        animationFrame = null;
        const deltaSeconds = lastStepTime === null ? 0 : Math.min(0.1, Math.max(0, (now - lastStepTime) / 1000));
        lastStepTime = now;
        const targets = new Map();

        const idle = !prefersReducedMotion;
        const focus = idle ? advanceIdlePoint(deltaSeconds) : null;
        const heightScale = IDLE_HEIGHT_SCALE;

        if (focus) {
            const center = toGrid(focus.x, focus.y);
            const reach = Math.ceil(MOUNTAIN_RADIUS_CELLS * 3);
            const centerU = Math.floor(center.u);
            const centerV = Math.floor(center.v);
            for (let u = centerU - reach; u <= centerU + reach; u += 1) {
                for (let v = centerV - reach; v <= centerV + reach; v += 1) {
                    const distanceSquared = Math.pow(u + 0.5 - center.u, 2) + Math.pow(v + 0.5 - center.v, 2);
                    const lift = heightScale * MAX_HEIGHT * Math.exp(-distanceSquared / (2 * MOUNTAIN_RADIUS_CELLS * MOUNTAIN_RADIUS_CELLS));
                    if (lift >= 0.5) targets.set(u + ',' + v, lift);
                }
            }
        }

        let isMoving = false;
        const keys = new Set(Array.from(heights.keys()).concat(Array.from(targets.keys())));
        keys.forEach(function (key) {
            const current = heights.get(key) || 0;
            const target = targets.get(key) || 0;
            const next = current + (target - current) * EASING;
            if (Math.abs(target - next) > 0.3) isMoving = true;
            if (next < 0.3 && target === 0) {
                heights.delete(key);
            } else {
                heights.set(key, next);
            }
        });

        draw();
        if (isMoving || idle) {
            requestStep();
        } else {
            lastStepTime = null;
        }
    }

    function requestStep() {
        if (animationFrame === null) animationFrame = requestAnimationFrame(step);
    }


    if ('ResizeObserver' in window) {
        new ResizeObserver(resize).observe(panel);
    } else {
        window.addEventListener('resize', resize);
    }
    resize();
    requestStep();
})();
