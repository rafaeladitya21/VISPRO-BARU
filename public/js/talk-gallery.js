/**
 * Galeri foto konser 3D di panel kiri halaman Let's talk.
 * Tiap kartu bergaya plakat pemutar musik: foto persegi, judul event + "Visual Production",
 * progress bar, dan tombol kontrol (digambar sekali ke tekstur per foto), plus gelombang suara
 * bergaris tipis yang bergerak seperti equalizer (digambar ulang tiap frame).
 * Foto (urutan acak dari server) tersusun di permukaan silinder dan berjalan pelan ke kanan:
 * foto di tengah menghadap lurus, foto di samping berputar menjauh dengan perspektif.
 * Di dekat tepi panel, foto pecah menjadi kotak-kotak piksel yang tersebar keluar
 * (masuk: menyusun diri; keluar: buyar).
 * Bisa digeser ke samping: drag (mouse/jari) atau scroll/trackpad, dengan luncuran setelah dilepas.
 * Tiap foto berupa lempengan tebal (sisi samping/atas terlihat, warnanya dari rata-rata foto),
 * bersudut membulat, dan diberi bayangan lembut. Kamera sedikit menunduk agar ketebalan atas terlihat. Dengan prefers-reduced-motion: foto tidak berjalan sendiri.
 *
 * Markup: resources/views/partials/lets-talk.blade.php (canvas.vp-talk-gallery[data-images]).
 */
(function () {
    const canvas = document.querySelector('.vp-talk-gallery');
    const panel = canvas ? canvas.parentElement : null;
    if (!canvas || !panel) return;

    let sources = [];
    try {
        sources = JSON.parse(canvas.dataset.images || '[]');
    } catch (error) {
        sources = [];
    }
    if (!sources.length) return;

    const context = canvas.getContext('2d');
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const SPEED_PX_PER_SECOND = 38;
    const CARD_GAP = 28;
    const CARD_ASPECT = 0.63; // lebar / tinggi (plakat pemutar musik)
    const TEXTURE_SCALE = 1.5; // resolusi tekstur kartu relatif terhadap ukuran tampil
    const CARD_RADIUS = 18;
    const VISIBLE_CARDS = 3;
    const TILE_SIZE = 6;
    const STRIP_WIDTH = 12; // lebar irisan vertikal saat menggambar foto utuh dengan perspektif (lebih lebar = sambungan tidak berkedip)
    const DISSOLVE_ZONE = 150; // jarak dari tepi panel tempat foto mulai pecah
    const SCATTER = 140;
    const FOCAL_LENGTH = 900;
    const CYLINDER_RADIUS_RATIO = 0.7; // jari-jari silinder relatif terhadap lebar panel
    const ANGLE_DISSOLVE_START = 0.85; // radian: mulai pecah karena sudut putar
    const ANGLE_DISSOLVE_END = 1.2; // radian: sudah buyar seluruhnya
    const ANGLE_WRAP = 1.3; // radian: kartu dipindah ke sisi lain di luar sudut ini
    const CARD_THICKNESS = 20;
    const CAMERA_TILT = 0.14; // radian: kamera sedikit dari atas

    const images = sources.map(function (src) {
        const image = new Image();
        image.decoding = 'async';
        image.src = src;
        return image;
    });

    let width = 0;
    let height = 0;
    let cardWidth = 0;
    let cardHeight = 0;
    let radius = 1;
    let cards = [];
    let nextImageIndex = 0;
    let lastTime = null;
    let velocity = 0; // px/detik dari geseran pengguna, meluruh perlahan
    let dragState = null;
    let idleFrame = null;
    let localOutline = [];
    const averageColors = new Map();
    const cardTextures = new Map();
    const CORNER_STEPS = 18; // titik per lengkungan pojok (lebih banyak = pojok lebih halus)
    const WAVE_BARS = 34;
    let waveLayout = null; // posisi area gelombang suara dalam koordinat lokal kartu

    function takeNextImage() {
        const image = images[nextImageIndex % images.length];
        nextImageIndex += 1;
        return image;
    }

    // Angka acak stabil per kotak (supaya pola pecahan tidak berkedip tiap frame)
    function hash(a, b, c) {
        const value = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
        return value - Math.floor(value);
    }

    function clamp(value, min, max) {
        return Math.min(max, Math.max(min, value));
    }

    /* ---------- Geometri 3D ---------- */

    // Sudut kartu di silinder, dari posisinya di "pita" datar (card.x)
    function cardAngle(card) {
        return (card.x + cardWidth / 2 - width / 2) / radius;
    }

    // Titik lokal kartu (localX: -w/2..w/2, localY: -h/2..h/2, depth: 0 = muka depan, + = ke belakang)
    // -> titik layar + skala perspektif. Kamera sedikit menunduk (CAMERA_TILT).
    function project(angle, localX, localY, depth) {
        const backward = depth || 0;
        const x = radius * Math.sin(angle) + localX * Math.cos(angle) - backward * Math.sin(angle);
        const z = radius * (1 - Math.cos(angle)) + localX * Math.sin(angle) + backward * Math.cos(angle);
        const tiltedY = localY * Math.cos(CAMERA_TILT) - z * Math.sin(CAMERA_TILT);
        const tiltedZ = localY * Math.sin(CAMERA_TILT) + z * Math.cos(CAMERA_TILT);
        const scale = FOCAL_LENGTH / (FOCAL_LENGTH + tiltedZ);
        return { x: width / 2 + x * scale, y: height / 2 + tiltedY * scale, scale: scale };
    }

    // Garis tepi persegi bersudut membulat (koordinat lokal + arah normal), dihitung sekali per ukuran
    function buildLocalOutline() {
        const halfWidth = cardWidth / 2;
        const halfHeight = cardHeight / 2;
        const cornerRadius = Math.min(CARD_RADIUS, halfWidth, halfHeight);
        const corners = [
            { cx: halfWidth - cornerRadius, cy: -halfHeight + cornerRadius, start: -Math.PI / 2 },
            { cx: halfWidth - cornerRadius, cy: halfHeight - cornerRadius, start: 0 },
            { cx: -halfWidth + cornerRadius, cy: halfHeight - cornerRadius, start: Math.PI / 2 },
            { cx: -halfWidth + cornerRadius, cy: -halfHeight + cornerRadius, start: Math.PI },
        ];
        localOutline = [];
        corners.forEach(function (corner) {
            for (let stepIndex = 0; stepIndex <= CORNER_STEPS; stepIndex += 1) {
                const theta = corner.start + (stepIndex / CORNER_STEPS) * (Math.PI / 2);
                localOutline.push({
                    x: corner.cx + Math.cos(theta) * cornerRadius,
                    y: corner.cy + Math.sin(theta) * cornerRadius,
                    normalY: Math.sin(theta),
                });
            }
        });
    }

    function roundedOutline(angle, offsetX) {
        context.beginPath();
        localOutline.forEach(function (local, index) {
            const point = project(angle, local.x, local.y, 0);
            if (index === 0) {
                context.moveTo(point.x + offsetX, point.y);
            } else {
                context.lineTo(point.x + offsetX, point.y);
            }
        });
        context.closePath();
    }

    // Warna rata-rata foto (untuk sisi tebal kartu)
    function averageColor(image) {
        if (averageColors.has(image)) return averageColors.get(image);
        let color = [60, 60, 60];
        try {
            const sampler = document.createElement('canvas');
            sampler.width = 1;
            sampler.height = 1;
            const samplerContext = sampler.getContext('2d');
            samplerContext.drawImage(image, 0, 0, 1, 1);
            const data = samplerContext.getImageData(0, 0, 1, 1).data;
            color = [data[0], data[1], data[2]];
        } catch (error) {
            // Gambar lintas domain: pakai abu-abu
        }
        averageColors.set(image, color);
        return color;
    }

    // Sisi tebal: dinding antara garis tepi muka depan dan belakang; hanya yang menghadap kamera
    function drawThickness(angle, image, strength) {
        if (strength <= 0.02) return;
        const base = averageColor(image);
        const front = localOutline.map(function (local) { return project(angle, local.x, local.y, 0); });
        const back = localOutline.map(function (local) { return project(angle, local.x, local.y, CARD_THICKNESS); });

        context.save();
        context.globalAlpha = strength;
        context.lineWidth = 1;
        context.lineJoin = 'round';

        // Dasar: gabungan muka belakang + muka depan dalam satu warna, agar sambungan dinding tidak bercelah
        const baseFill = 'rgb(' + base.map(function (channel) { return Math.round(clamp(channel * 0.4 + 18, 0, 255)); }).join(',') + ')';
        context.fillStyle = baseFill;
        context.beginPath();
        back.forEach(function (point, index) { if (index === 0) context.moveTo(point.x, point.y); else context.lineTo(point.x, point.y); });
        context.closePath();
        context.fill();
        for (let index = 0; index < localOutline.length; index += 1) {
            const next = (index + 1) % localOutline.length;
            const quad = [front[index], front[next], back[next], back[index]];
            let area = 0;
            for (let corner = 0; corner < 4; corner += 1) {
                const a = quad[corner];
                const b = quad[(corner + 1) % 4];
                area += a.x * b.y - b.x * a.y;
            }
            if (area >= 0) continue; // menghadap ke belakang: tertutup muka depan

            // Cahaya dari atas: sisi atas lebih terang, sisi samping sedang
            const normalY = (localOutline[index].normalY + localOutline[next].normalY) / 2;
            const light = 0.55 - normalY * 0.35;
            const fill = 'rgb(' + base.map(function (channel) { return Math.round(clamp(channel * light + 18, 0, 255)); }).join(',') + ')';
            context.fillStyle = fill;
            context.strokeStyle = fill;
            context.beginPath();
            context.moveTo(quad[0].x, quad[0].y);
            context.lineTo(quad[1].x, quad[1].y);
            context.lineTo(quad[2].x, quad[2].y);
            context.lineTo(quad[3].x, quad[3].y);
            context.closePath();
            context.fill();
            context.stroke();
        }
        context.restore();
    }

    /* ---------- Ukuran ---------- */

    function minimumX() {
        return width / 2 - ANGLE_WRAP * radius - cardWidth / 2;
    }

    function layout() {
        const rect = panel.getBoundingClientRect();
        const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
        width = rect.width;
        height = rect.height;
        canvas.width = Math.round(width * pixelRatio);
        canvas.height = Math.round(height * pixelRatio);
        canvas.style.width = width + 'px';
        canvas.style.height = height + 'px';
        context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = 'high';

        // 3 foto (plus jarak) mengisi lebar panel; dibatasi agar tidak lebih dari 70% tinggi panel
        cardWidth = Math.round((width - CARD_GAP * (VISIBLE_CARDS + 1)) / VISIBLE_CARDS);
        cardHeight = Math.round(cardWidth / CARD_ASPECT);
        if (cardHeight > height * 0.7) {
            cardHeight = Math.round(height * 0.7);
            cardWidth = Math.round(cardHeight * CARD_ASPECT);
        }
        radius = Math.max(200, width * CYLINDER_RADIUS_RATIO);
        buildLocalOutline();
        buildShadowSprite();
        cardTextures.clear();
        averageColors.clear();
        tileColorCache.clear();

        // Cukup kartu untuk menutup seluruh busur silinder yang terlihat
        const neededCards = Math.ceil((2 * ANGLE_WRAP * radius + cardWidth) / (cardWidth + CARD_GAP)) + 1;
        let x = cards.length ? cards[0].x : minimumX();
        while (cards.length < neededCards) {
            cards.push({ x: 0, image: takeNextImage(), seed: Math.random() * 1000 });
        }
        cards.length = neededCards;
        cards.forEach(function (card) {
            card.x = x;
            x += cardWidth + CARD_GAP;
        });
        moveCards(0);
    }

    /* ---------- Gambar ---------- */

    // Seberapa dekat titik layar x ke tepi panel: 0 = jauh, 1 = tepat di tepi/di luar
    function edgeAmount(screenX) {
        const distance = Math.min(screenX, width - screenX);
        return clamp(1 - distance / DISSOLVE_ZONE, 0, 1);
    }

    function angleAmount(angle) {
        return clamp((Math.abs(angle) - ANGLE_DISSOLVE_START) / (ANGLE_DISSOLVE_END - ANGLE_DISSOLVE_START), 0, 1);
    }

    /* ---------- Tekstur kartu: layout plakat pemutar musik ---------- */

    // Judul dari nama file seri, mis. ".../WEHEARUUU4.webp" -> "We Hear Uuu"
    function eventTitle(image) {
        const match = /\/([A-Z]+)\d+\.webp/.exec(decodeURIComponent(image.src));
        if (!match) return 'Visual Production';
        if (match[1] === 'WEHEARUUU') return 'We Hear Uuu';
        return match[1].charAt(0) + match[1].slice(1).toLowerCase();
    }

    function roundedRectPath(target, x, y, w, h, r) {
        target.beginPath();
        target.moveTo(x + r, y);
        target.arcTo(x + w, y, x + w, y + h, r);
        target.arcTo(x + w, y + h, x, y + h, r);
        target.arcTo(x, y + h, x, y, r);
        target.arcTo(x, y, x + w, y, r);
        target.closePath();
    }

    function formatTime(seconds) {
        const whole = Math.floor(seconds);
        return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0');
    }

    function drawControlIcons(target, w, centerY, unit) {
        target.save();
        target.fillStyle = '#ffffff';
        target.strokeStyle = '#ffffff';
        target.lineWidth = unit * 0.09;
        target.lineCap = 'round';
        target.lineJoin = 'round';
        const icon = unit * 0.5; // setengah ukuran ikon kecil
        const positions = [0.13, 0.32, 0.5, 0.68, 0.87].map(function (ratio) { return w * ratio; });

        // Shuffle: dua panah menyilang
        let x = positions[0];
        target.beginPath();
        target.moveTo(x - icon, centerY - icon * 0.6);
        target.bezierCurveTo(x, centerY - icon * 0.6, x, centerY + icon * 0.6, x + icon, centerY + icon * 0.6);
        target.moveTo(x - icon, centerY + icon * 0.6);
        target.bezierCurveTo(x, centerY + icon * 0.6, x, centerY - icon * 0.6, x + icon, centerY - icon * 0.6);
        target.moveTo(x + icon * 0.6, centerY - icon);
        target.lineTo(x + icon, centerY - icon * 0.6);
        target.lineTo(x + icon * 0.6, centerY - icon * 0.2);
        target.moveTo(x + icon * 0.6, centerY + icon * 0.2);
        target.lineTo(x + icon, centerY + icon * 0.6);
        target.lineTo(x + icon * 0.6, centerY + icon);
        target.stroke();

        // Previous & next: segitiga + garis
        [[positions[1], -1], [positions[3], 1]].forEach(function (entry) {
            const cx = entry[0];
            const direction = entry[1];
            target.beginPath();
            target.moveTo(cx - direction * icon * 0.7, centerY - icon * 0.8);
            target.lineTo(cx + direction * icon * 0.5, centerY);
            target.lineTo(cx - direction * icon * 0.7, centerY + icon * 0.8);
            target.closePath();
            target.fill();
            target.fillRect(cx + direction * icon * 0.5 - (direction > 0 ? 0 : unit * 0.12), centerY - icon * 0.8, unit * 0.12, icon * 1.6);
        });

        // Play: lingkaran putih, segitiga gelap
        x = positions[2];
        target.beginPath();
        target.arc(x, centerY, unit * 1.15, 0, Math.PI * 2);
        target.fill();
        target.fillStyle = '#0f0f0f';
        target.beginPath();
        target.moveTo(x - unit * 0.35, centerY - unit * 0.5);
        target.lineTo(x + unit * 0.55, centerY);
        target.lineTo(x - unit * 0.35, centerY + unit * 0.5);
        target.closePath();
        target.fill();

        // Repeat: persegi membulat terbuka dengan panah
        x = positions[4];
        target.beginPath();
        target.moveTo(x + icon * 0.2, centerY - icon * 0.55);
        target.lineTo(x - icon * 0.6, centerY - icon * 0.55);
        target.arcTo(x - icon, centerY - icon * 0.55, x - icon, centerY, icon * 0.4);
        target.lineTo(x - icon, centerY + icon * 0.15);
        target.moveTo(x - icon * 0.2, centerY + icon * 0.55);
        target.lineTo(x + icon * 0.6, centerY + icon * 0.55);
        target.arcTo(x + icon, centerY + icon * 0.55, x + icon, centerY, icon * 0.4);
        target.lineTo(x + icon, centerY - icon * 0.15);
        target.moveTo(x - icon * 0.05, centerY - icon * 0.9);
        target.lineTo(x + icon * 0.25, centerY - icon * 0.55);
        target.lineTo(x - icon * 0.05, centerY - icon * 0.2);
        target.moveTo(x + icon * 0.05, centerY + icon * 0.2);
        target.lineTo(x - icon * 0.25, centerY + icon * 0.55);
        target.lineTo(x + icon * 0.05, centerY + icon * 0.9);
        target.stroke();
        target.restore();
    }

    function drawHeart(target, x, y, size) {
        target.save();
        target.strokeStyle = '#ffffff';
        target.lineWidth = size * 0.12;
        target.beginPath();
        target.moveTo(x, y + size * 0.35);
        target.bezierCurveTo(x - size * 0.9, y - size * 0.25, x - size * 0.35, y - size * 0.8, x, y - size * 0.3);
        target.bezierCurveTo(x + size * 0.35, y - size * 0.8, x + size * 0.9, y - size * 0.25, x, y + size * 0.35);
        target.stroke();
        target.restore();
    }

    // Gambar muka kartu (sekali per foto per ukuran) ke kanvas offscreen
    function cardTexture(image) {
        if (!image.complete || !image.naturalWidth) return null;
        if (cardTextures.has(image)) return cardTextures.get(image);

        const texture = document.createElement('canvas');
        texture.width = Math.round(cardWidth * TEXTURE_SCALE);
        texture.height = Math.round(cardHeight * TEXTURE_SCALE);
        const target = texture.getContext('2d');
        target.scale(TEXTURE_SCALE, TEXTURE_SCALE);

        const w = cardWidth;
        const h = cardHeight;
        const unit = w * 0.05;
        const padding = w * 0.065;
        const seed = hash(image.src.length, nextImageIndex, w);
        const font = "'Plus Jakarta Sans', system-ui, sans-serif";

        // Latar plakat
        target.fillStyle = '#0f0f0f';
        target.fillRect(0, 0, w, h);

        // Foto persegi (object-fit: cover)
        const photoSize = w - padding * 2;
        const sourceSize = Math.min(image.naturalWidth, image.naturalHeight);
        target.save();
        roundedRectPath(target, padding, padding, photoSize, photoSize, w * 0.02);
        target.clip();
        target.drawImage(
            image,
            (image.naturalWidth - sourceSize) / 2, (image.naturalHeight - sourceSize) / 2, sourceSize, sourceSize,
            padding, padding, photoSize, photoSize,
        );
        target.restore();

        // Judul, subjudul, hati
        let y = padding + photoSize + unit * 1.9;
        target.textBaseline = 'alphabetic';
        target.fillStyle = '#ffffff';
        target.font = '700 ' + (unit * 1.45) + 'px ' + font;
        target.fillText(eventTitle(image), padding, y, w - padding * 2 - unit * 2);
        target.fillStyle = '#a7a7a7';
        target.font = '400 ' + (unit * 1.05) + 'px ' + font;
        target.fillText('Visual Production', padding, y + unit * 1.45);
        drawHeart(target, w - padding - unit * 0.7, y - unit * 0.45, unit * 1.3);

        // Progress bar + waktu
        y += unit * 3.1;
        const progress = 0.2 + seed * 0.6;
        const totalSeconds = 170 + Math.round(seed * 110);
        const barWidth = w - padding * 2;
        target.fillStyle = '#4d4d4d';
        roundedRectPath(target, padding, y, barWidth, unit * 0.22, unit * 0.11);
        target.fill();
        target.fillStyle = '#ffffff';
        roundedRectPath(target, padding, y, barWidth * progress, unit * 0.22, unit * 0.11);
        target.fill();
        target.beginPath();
        target.arc(padding + barWidth * progress, y + unit * 0.11, unit * 0.38, 0, Math.PI * 2);
        target.fill();
        target.fillStyle = '#a7a7a7';
        target.font = '400 ' + (unit * 0.8) + 'px ' + font;
        target.fillText(formatTime(totalSeconds * progress), padding, y + unit * 1.3);
        target.textAlign = 'right';
        target.fillText(formatTime(totalSeconds), w - padding, y + unit * 1.3);
        target.textAlign = 'left';

        // Tombol kontrol
        y += unit * 3.2;
        drawControlIcons(target, w, y, unit);

        // Area gelombang suara di bawah: diisi animasi per frame (drawWaveform), bukan di tekstur
        const waveTop = y + unit * 2.1;
        const waveBottom = h - padding;
        waveLayout = {
            left: padding - w / 2,
            width: barWidth,
            centerY: (waveTop + waveBottom) / 2 - h / 2,
            height: Math.max(unit, waveBottom - waveTop),
        };

        cardTextures.set(image, texture);
        return texture;
    }

    // Bayangan di-blur sekali ke sprite (blur tiap frame sangat berat), lalu cukup ditempel & diskalakan
    const SHADOW_PADDING = 70;
    let shadowSprite = null;

    function buildShadowSprite() {
        shadowSprite = document.createElement('canvas');
        shadowSprite.width = Math.round(cardWidth + SHADOW_PADDING * 2);
        shadowSprite.height = Math.round(cardHeight + SHADOW_PADDING * 2);
        const target = shadowSprite.getContext('2d');
        const shapeOffset = 10000;
        target.fillStyle = '#000';

        target.shadowColor = 'rgba(255, 255, 255, 0.05)';
        target.shadowBlur = 30;
        target.shadowOffsetX = shapeOffset;
        roundedRectPath(target, SHADOW_PADDING - shapeOffset, SHADOW_PADDING - 26, cardWidth, cardHeight, CARD_RADIUS);
        target.fill();

        target.shadowColor = 'rgba(0, 0, 0, 0.85)';
        target.shadowBlur = 48;
        roundedRectPath(target, SHADOW_PADDING - shapeOffset, SHADOW_PADDING, cardWidth, cardHeight, CARD_RADIUS);
        target.fill();
    }

    function drawShadow(angle, strength) {
        if (strength <= 0.02 || !shadowSprite) return;
        const topLeft = project(angle, -cardWidth / 2, -cardHeight / 2, 0);
        const topRight = project(angle, cardWidth / 2, -cardHeight / 2, 0);
        const bottomLeft = project(angle, -cardWidth / 2, cardHeight / 2, 0);
        const bottomRight = project(angle, cardWidth / 2, cardHeight / 2, 0);
        const left = Math.min(topLeft.x, bottomLeft.x);
        const right = Math.max(topRight.x, bottomRight.x);
        const top = Math.min(topLeft.y, topRight.y);
        const bottom = Math.max(bottomLeft.y, bottomRight.y);
        const scaleX = (right - left) / cardWidth;
        const scaleY = (bottom - top) / cardHeight;
        context.globalAlpha = strength;
        context.drawImage(
            shadowSprite,
            left - SHADOW_PADDING * scaleX,
            top + 26 * scaleY - SHADOW_PADDING * scaleY,
            shadowSprite.width * scaleX,
            shadowSprite.height * scaleY,
        );
        context.globalAlpha = 1;
    }

    // Foto utuh: digambar per irisan vertikal tipis, masing-masing diskalakan sesuai kedalamannya
    function drawStrips(angle, image, crop) {
        const strips = Math.ceil(cardWidth / STRIP_WIDTH);
        for (let index = 0; index < strips; index += 1) {
            const localLeft = -cardWidth / 2 + index * STRIP_WIDTH;
            const stripWidth = Math.min(STRIP_WIDTH, cardWidth / 2 - localLeft);
            const left = project(angle, localLeft, 0, 0);
            const right = project(angle, localLeft + stripWidth, 0, 0);
            const top = project(angle, localLeft + stripWidth / 2, -cardHeight / 2, 0);
            const bottom = project(angle, localLeft + stripWidth / 2, cardHeight / 2, 0);
            context.drawImage(
                image,
                crop.x + (index * STRIP_WIDTH) * crop.scale, crop.y, stripWidth * crop.scale, cardHeight * crop.scale,
                left.x, top.y, right.x - left.x + 0.5, bottom.y - top.y,
            );
        }
    }

    // Warna rata-rata tiap kotak (dihitung sekali per tekstur): kotak yang terlepas cukup digambar
    // sebagai persegi warna solid, jauh lebih ringan daripada memotong gambar per kotak
    const tileColorCache = new Map();

    function tileColors(texture) {
        if (tileColorCache.has(texture)) return tileColorCache.get(texture);
        const columns = Math.ceil(cardWidth / TILE_SIZE);
        const rows = Math.ceil(cardHeight / TILE_SIZE);
        const sampler = document.createElement('canvas');
        sampler.width = columns;
        sampler.height = rows;
        const samplerContext = sampler.getContext('2d');
        samplerContext.imageSmoothingQuality = 'medium';
        samplerContext.drawImage(texture, 0, 0, columns * TILE_SIZE * TEXTURE_SCALE, rows * TILE_SIZE * TEXTURE_SCALE, 0, 0, columns, rows);
        let colors = null;
        try {
            const data = samplerContext.getImageData(0, 0, columns, rows).data;
            colors = new Array(columns * rows);
            for (let index = 0; index < columns * rows; index += 1) {
                colors[index] = 'rgb(' + data[index * 4] + ',' + data[index * 4 + 1] + ',' + data[index * 4 + 2] + ')';
            }
        } catch (error) {
            colors = null;
        }
        tileColorCache.set(texture, colors);
        return colors;
    }

    // Angka acak per kotak tetap untuk satu kartu: dihitung sekali (bukan Math.sin tiap kotak tiap frame)
    function tileRandoms(card, columns, rows) {
        if (card.randoms && card.randoms.seed === card.seed && card.randoms.count === columns * rows) {
            return card.randoms;
        }
        const count = columns * rows;
        const threshold = new Float32Array(count);
        const spreadX = new Float32Array(count);
        const spreadY = new Float32Array(count);
        for (let column = 0; column < columns; column += 1) {
            for (let row = 0; row < rows; row += 1) {
                const index = row * columns + column;
                threshold[index] = hash(column, row, card.seed);
                spreadX[index] = 0.4 + hash(row, column, card.seed + 1);
                spreadY[index] = hash(column + 7, row + 3, card.seed) - 0.5;
            }
        }
        card.randoms = { seed: card.seed, count: count, threshold: threshold, spreadX: spreadX, spreadY: spreadY };
        return card.randoms;
    }

    // Foto yang sedang pecah. Satu putaran saja: kotak utuh yang berurutan dalam satu kolom digambar
    // sekaligus sebagai satu potongan; hanya kotak yang terlepas digambar satu per satu.
    // Proyeksi dihitung langsung per kolom (tanpa memanggil project() per kotak) agar ringan.
    function drawTiles(card, angle, image, crop, cardDissolve) {
        const columns = Math.ceil(cardWidth / TILE_SIZE);
        const rows = Math.ceil(cardHeight / TILE_SIZE);
        const halfWidth = cardWidth / 2;
        const halfHeight = cardHeight / 2;
        const cornerRadius = Math.min(CARD_RADIUS, halfWidth, halfHeight);
        const sinAngle = Math.sin(angle);
        const cosAngle = Math.cos(angle);
        const sinTilt = Math.sin(CAMERA_TILT);
        const cosTilt = Math.cos(CAMERA_TILT);
        const sourceTileSize = TILE_SIZE * crop.scale;
        const colors = tileColors(image);
        const randoms = tileRandoms(card, columns, rows);

        function screenY(localY, depthZ) {
            return height / 2 + (localY * cosTilt - depthZ * sinTilt) * FOCAL_LENGTH / (FOCAL_LENGTH + localY * sinTilt + depthZ * cosTilt);
        }

        // Kotak di luar sudut membulat tidak digambar
        function isInsideCard(localX, localY) {
            const dx = Math.abs(localX) - (halfWidth - cornerRadius);
            const dy = Math.abs(localY) - (halfHeight - cornerRadius);
            return dx <= 0 || dy <= 0 || dx * dx + dy * dy <= cornerRadius * cornerRadius;
        }

        const scattered = [];
        context.save();
        roundedOutline(angle, 0);
        context.clip();

        for (let column = 0; column < columns; column += 1) {
            const localLeft = -halfWidth + column * TILE_SIZE;
            const tileWidth = Math.min(TILE_SIZE, cardWidth - column * TILE_SIZE);
            const left = project(angle, localLeft, 0, 0);
            const right = project(angle, localLeft + tileWidth, 0, 0);
            const centerX = (left.x + right.x) / 2;
            const edge = Math.max(edgeAmount(centerX), cardDissolve);
            const outward = centerX < width / 2 ? -1 : 1;
            const localCenterX = localLeft + tileWidth / 2;
            const depthZ = radius * (1 - cosAngle) + localCenterX * sinAngle;
            const destinationWidth = right.x - left.x + 0.5;
            const sourceX = crop.x + column * sourceTileSize;
            const sourceWidth = tileWidth * crop.scale;
            let runStart = -1;

            const flushRun = function (endRow) {
                if (runStart < 0) return;
                const top = screenY(-halfHeight + runStart * TILE_SIZE, depthZ);
                const bottom = screenY(Math.min(halfHeight, -halfHeight + endRow * TILE_SIZE), depthZ);
                const sourceHeight = Math.min(cardHeight - runStart * TILE_SIZE, (endRow - runStart) * TILE_SIZE) * crop.scale;
                context.drawImage(image, sourceX, crop.y + runStart * sourceTileSize, sourceWidth, sourceHeight, left.x, top, destinationWidth, bottom - top + 0.5);
                runStart = -1;
            };

            for (let row = 0; row < rows; row += 1) {
                const localTop = -halfHeight + row * TILE_SIZE;
                const tileHeight = Math.min(TILE_SIZE, cardHeight - row * TILE_SIZE);
                const tileIndex = row * columns + column;
                const dissolve = edge === 0 ? 0 : clamp((edge * 1.4 - randoms.threshold[tileIndex]) / 0.4, 0, 1);
                if (dissolve === 0) {
                    if (runStart < 0) runStart = row;
                    continue;
                }
                flushRun(row);
                if (dissolve >= 1 || !isInsideCard(localCenterX, localTop + tileHeight / 2)) continue;

                const top = screenY(localTop, depthZ);
                const bottom = screenY(localTop + tileHeight, depthZ);
                const offsetX = outward * dissolve * SCATTER * randoms.spreadX[tileIndex];
                const offsetY = randoms.spreadY[tileIndex] * dissolve * SCATTER * 0.9;
                const size = 1 - dissolve * 0.55;
                const alpha = 1 - dissolve * Math.sqrt(dissolve);
                if (alpha < 0.04) continue;
                scattered.push(
                    tileIndex, alpha, left.x + offsetX, top + offsetY, destinationWidth * size, (bottom - top + 0.5) * size,
                    sourceX, crop.y + row * sourceTileSize, sourceWidth, tileHeight * crop.scale,
                );
            }
            flushRun(rows);
        }
        context.restore();

        // Kotak yang terlepas: di luar potongan pojok
        for (let index = 0; index < scattered.length; index += 10) {
            context.globalAlpha = scattered[index + 1];
            if (colors) {
                context.fillStyle = colors[scattered[index]];
                context.fillRect(scattered[index + 2], scattered[index + 3], scattered[index + 4], scattered[index + 5]);
            } else {
                context.drawImage(
                    image,
                    scattered[index + 6], scattered[index + 7], scattered[index + 8], scattered[index + 9],
                    scattered[index + 2], scattered[index + 3], scattered[index + 4], scattered[index + 5],
                );
            }
        }
        context.globalAlpha = 1;
    }

    // Gelombang suara: garis tipis putih yang naik-turun seperti equalizer, ikut perspektif kartu
    function drawWaveform(card, angle, strength) {
        if (!waveLayout || strength <= 0.05) return;
        const time = prefersReducedMotion ? 0 : performance.now() / 1000;
        const gap = waveLayout.width / WAVE_BARS;
        context.save();
        roundedOutline(angle, 0);
        context.clip();
        context.globalAlpha = strength;
        context.strokeStyle = '#ffffff';
        context.lineCap = 'round';
        for (let index = 0; index < WAVE_BARS; index += 1) {
            const random1 = hash(index, card.seed, 11);
            const random2 = hash(index, card.seed, 23);
            const random3 = hash(index, card.seed, 37);
            // Puncak di tengah lebih tinggi, tiap garis berdenyut dengan tempo sendiri
            const envelope = 0.45 + 0.55 * Math.sin(Math.PI * (index + 0.5) / WAVE_BARS);
            const pulse = Math.abs(Math.sin(time * (3 + random1 * 4) + random2 * Math.PI * 2))
                * (0.65 + 0.35 * Math.sin(time * (1.3 + random3) + random1 * 10));
            const amount = 0.12 + 0.88 * envelope * pulse;
            const halfHeight = Math.max(0.6, (waveLayout.height * amount) / 2);
            const localX = waveLayout.left + gap * (index + 0.5);
            const top = project(angle, localX, waveLayout.centerY - halfHeight, 0);
            const bottom = project(angle, localX, waveLayout.centerY + halfHeight, 0);
            context.lineWidth = Math.max(1, gap * 0.22 * top.scale);
            context.beginPath();
            context.moveTo(top.x, top.y);
            context.lineTo(bottom.x, bottom.y);
            context.stroke();
        }
        context.restore();
    }

    function drawCard(card) {
        const image = card.image;
        if (!image.complete || !image.naturalWidth) return;

        const angle = cardAngle(card);
        const angleDissolve = angleAmount(angle);
        if (angleDissolve >= 1) return;

        const texture = cardTexture(image);
        if (!texture) return;
        const crop = { x: 0, y: 0, scale: TEXTURE_SCALE };
        const leftPoint = project(angle, -cardWidth / 2, 0, 0);
        const rightPoint = project(angle, cardWidth / 2, 0, 0);
        const cardEdge = Math.max(edgeAmount(leftPoint.x), edgeAmount(rightPoint.x), angleDissolve);

        drawShadow(angle, 1 - cardEdge);
        drawThickness(angle, texture, 1 - cardEdge);

        if (cardEdge === 0) {
            // Foto utuh: dipotong mengikuti sudut membulat yang ikut berperspektif
            context.save();
            roundedOutline(angle, 0);
            context.clip();
            drawStrips(angle, texture, crop);
            context.restore();

            // Garis tepi tipis mengikuti lengkungan 3D yang sama, agar pojok tetap utuh & rapi
            context.strokeStyle = 'rgba(255, 255, 255, 0.14)';
            context.lineWidth = 1;
            context.lineJoin = 'round';
            roundedOutline(angle, 0);
            context.stroke();
        } else {
            drawTiles(card, angle, texture, crop, angleDissolve);
        }

        drawWaveform(card, angle, 1 - cardEdge);
    }

    function draw() {
        context.clearRect(0, 0, width, height);
        // Yang lebih jauh (sudut lebih besar) digambar dulu
        cards
            .slice()
            .sort(function (a, b) { return Math.abs(cardAngle(b)) - Math.abs(cardAngle(a)); })
            .forEach(drawCard);
    }

    /* ---------- Gerak ---------- */

    // Geser semua kartu; kartu yang keluar di satu sisi muncul lagi di sisi lain dengan foto berikutnya
    function moveCards(deltaX) {
        const span = cards.length * (cardWidth + CARD_GAP);
        const minX = minimumX();
        cards.forEach(function (card) {
            card.x += deltaX;
            let wrapped = false;
            while (card.x < minX) {
                card.x += span;
                wrapped = true;
            }
            while (card.x >= minX + span) {
                card.x -= span;
                wrapped = true;
            }
            if (wrapped) {
                card.image = takeNextImage();
                card.seed = Math.random() * 1000;
            }
        });
        cards.sort(function (a, b) { return a.x - b.x; });
        draw();
    }

    function step(now) {
        const deltaSeconds = lastTime === null ? 0 : Math.min(0.1, (now - lastTime) / 1000);
        lastTime = now;

        if (!dragState) {
            const autoSpeed = prefersReducedMotion ? 0 : SPEED_PX_PER_SECOND;
            velocity *= Math.exp(-deltaSeconds * 3.5);
            if (Math.abs(velocity) < 2) velocity = 0;
            moveCards((autoSpeed + velocity) * deltaSeconds);
        }

        if (!prefersReducedMotion || velocity !== 0 || dragState) {
            idleFrame = requestAnimationFrame(step);
        } else {
            lastTime = null;
            idleFrame = null;
        }
    }

    function wake() {
        if (idleFrame === null) {
            idleFrame = requestAnimationFrame(step);
        }
    }

    /* ---------- Geser ke samping: drag & scroll ---------- */
    panel.addEventListener('pointerdown', function (event) {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        dragState = {
            pointerId: event.pointerId,
            lastX: event.clientX,
            lastTime: performance.now(),
            startX: event.clientX,
            startY: event.clientY,
            isHorizontal: event.pointerType === 'mouse',
        };
        velocity = 0;
        panel.classList.add('is-dragging');
        wake();
    });

    panel.addEventListener('pointermove', function (event) {
        if (!dragState || event.pointerId !== dragState.pointerId) return;

        // Sentuhan: hanya ambil alih kalau geraknya lebih ke samping (gerak vertikal tetap scroll halaman)
        if (!dragState.isHorizontal) {
            const totalX = Math.abs(event.clientX - dragState.startX);
            const totalY = Math.abs(event.clientY - dragState.startY);
            if (totalY > totalX && totalY > 8) {
                endDrag();
                return;
            }
            if (totalX <= 8) return;
            dragState.isHorizontal = true;
        }
        if (!panel.hasPointerCapture(event.pointerId)) panel.setPointerCapture(event.pointerId);

        const now = performance.now();
        const deltaX = event.clientX - dragState.lastX;
        const deltaTime = Math.max(1, now - dragState.lastTime) / 1000;
        velocity = velocity * 0.6 + (deltaX / deltaTime) * 0.4;
        dragState.lastX = event.clientX;
        dragState.lastTime = now;
        moveCards(deltaX);
    });

    function endDrag() {
        if (!dragState) return;
        if (performance.now() - dragState.lastTime > 120) velocity = 0;
        dragState = null;
        panel.classList.remove('is-dragging');
        wake();
    }

    panel.addEventListener('pointerup', endDrag);
    panel.addEventListener('pointercancel', endDrag);
    panel.addEventListener('lostpointercapture', endDrag);

    panel.addEventListener('wheel', function (event) {
        const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
        if (!delta) return;
        event.preventDefault();
        const pixels = event.deltaMode === 1 ? delta * 32 : delta;
        moveCards(-pixels);
        velocity = 0;
        wake();
    }, { passive: false });

    images.forEach(function (image) {
        image.addEventListener('load', draw);
    });

    if ('ResizeObserver' in window) {
        new ResizeObserver(layout).observe(panel);
    } else {
        window.addEventListener('resize', layout);
    }
    layout();
    wake();

    // Font kartu baru siap setelah halaman dimuat: gambar ulang teksturnya
    if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(function () {
            cardTextures.clear();
            tileColorCache.clear();
            draw();
        });
    }
})();
