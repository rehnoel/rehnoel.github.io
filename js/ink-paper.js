/* ==========================================================================
   Ink & Paper Shared Behavior:
   - Persistent Paper / Ink theme toggle (localStorage)
   - Expandable / collapsible sidebar tree groups
   - Mobile sidebar drawer
   - Dynamic Animated 4x4 Bayer Halftone Hero Canvas
   ========================================================================== */

(function () {
  const STORAGE_KEY = 'ip-theme';
  const BAYER = [
    [0, 8, 2, 10],
    [12, 4, 14, 6],
    [3, 11, 1, 9],
    [15, 7, 13, 5]
  ];

  function getTheme() {
    return document.documentElement.getAttribute('data-theme') || 'paper';
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch (_) {}

    const label = theme === 'ink' ? 'Ink' : 'Paper';
    document.querySelectorAll('[data-theme-label]').forEach(function (el) {
      el.textContent = label;
    });

    document.querySelectorAll('[data-theme-toggle]').forEach(function (btn) {
      btn.setAttribute(
        'title',
        theme === 'ink' ? 'Cambiar a modo Paper (claro)' : 'Cambiar a modo Ink (oscuro)'
      );
      btn.setAttribute(
        'aria-label',
        theme === 'ink' ? 'Cambiar a modo Paper' : 'Cambiar a modo Ink'
      );
    });

    window.dispatchEvent(new Event('ip-theme-change'));
  }

  function toggleTheme() {
    applyTheme(getTheme() === 'ink' ? 'paper' : 'ink');
  }

  function createHalftoneAnimator(canvas, kind) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let w = 600;
    let h = 240;
    let dpr = 1;
    let pointerX = 0;
    let pointerY = 0;
    let targetX = 0;
    let targetY = 0;
    let themeMix = getTheme() === 'ink' ? 1 : 0;
    let rafId = null;
    let lastFrame = 0;
    const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Smooth value noise + fBM for sculpted Eagle Nebula (M16 Pillars of Creation)
    function hash2(ix, iy) {
      const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
      return n - Math.floor(n);
    }

    function vnoise(x, y) {
      const ix = Math.floor(x);
      const iy = Math.floor(y);
      const fx = x - ix;
      const fy = y - iy;
      const ux = fx * fx * (3 - 2 * fx);
      const uy = fy * fy * (3 - 2 * fy);
      const a = hash2(ix, iy);
      const b = hash2(ix + 1, iy);
      const c = hash2(ix, iy + 1);
      const d = hash2(ix + 1, iy + 1);
      return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
    }

    function fbm(x, y) {
      let v = 0;
      let amp = 0.52;
      let freq = 1;
      for (let o = 0; o < 4; o++) {
        v += amp * vnoise(x * freq, y * freq);
        freq *= 2.05;
        amp *= 0.5;
      }
      return v;
    }

    // Distance from point (px, py) to segment (ax, ay)-(bx, by), returning [dist, tParam]
    function pillarField(px, py, ax, ay, bx, by, rBase, rTip, noiseVal, wispVal) {
      const vx = bx - ax;
      const vy = by - ay;
      const l2 = vx * vx + vy * vy || 1;
      let u = ((px - ax) * vx + (py - ay) * vy) / l2;
      const clampedU = Math.max(0, Math.min(1, u));
      const qx = ax + vx * clampedU;
      const qy = ay + vy * clampedU;
      const d = Math.hypot(px - qx, py - qy);

      // Taper from base to tip + slight bulbous head (EGGs) near u = 0.92
      const headBulge = Math.exp(-Math.pow((clampedU - 0.91) / 0.14, 2)) * (rTip * 0.42);
      const rad = rBase + (rTip - rBase) * Math.pow(clampedU, 0.85) + headBulge;

      // Sculpt billowing cloud edge with fBM
      const sculptedRad = rad * (0.68 + noiseVal * 0.68);
      const core = Math.max(0, 1 - d / Math.max(0.01, sculptedRad));

      // Ionized glowing rim & upward photoevaporation wisps near the crest
      const rimDist = Math.abs(d - sculptedRad * 0.92);
      const rim = Math.exp(-(rimDist * rimDist) / (rad * rad * 0.12)) * (0.35 + clampedU * 0.45);
      const steam = u > 0.72 && u < 1.32
        ? Math.exp(-Math.pow(d / (rad * 1.45), 2)) * Math.exp(-Math.pow((u - 1.04) / 0.24, 2)) * wispVal * 0.58
        : 0;

      // Dense inner dust core + sculpted edge + wispy evaporation
      return Math.min(1, Math.pow(core, 0.62) * 0.92 + rim * 0.42 + steam);
    }

    // Deterministic starfield for 'nebula-sky'
    const stars = [];
    for (let i = 0; i < 72; i++) {
      const s1 = Math.sin(i * 127.1 + 311.7) * 43758.5453;
      const s2 = Math.sin(i * 269.5 + 183.3) * 43758.5453;
      const s3 = Math.sin(i * 419.2 + 97.1) * 43758.5453;
      const rx = s1 - Math.floor(s1);
      const ry = s2 - Math.floor(s2);
      const rb = s3 - Math.floor(s3);
      stars.push({
        x: 0.03 + rx * 0.94,
        y: 0.04 + ry * 0.82,
        size: rb > 0.8 ? 2.6 : rb > 0.45 ? 1.9 : 1.3,
        bright: rb > 0.78,
        speed: 1.1 + rb * 2.4,
        phase: rx * Math.PI * 2
      });
    }

    function lerpChannel(a, b, t) {
      return Math.round(a + (b - a) * t);
    }

    // Ultra-lightweight offscreen-cached renderer for 'nebula-sky' (60fps, ~0.5ms/frame)
    if (kind === 'nebula-sky') {
      const offCanvas = document.createElement('canvas');
      const offCtx = offCanvas.getContext('2d');
      let pad = 28;
      let builtTheme = -1;

      function buildNebulaLayer(dotColor) {
        const ow = w + pad * 2;
        const oh = h + pad * 2;
        offCanvas.width = ow;
        offCanvas.height = oh;
        offCtx.clearRect(0, 0, ow, oh);
        offCtx.fillStyle = dotColor;

        const step = 4;
        for (let y = 4; y < oh - 4; y += step) {
          const gy = (y / step) & 3;
          const py = (y - pad) / h;
          for (let x = 4; x < ow - 4; x += step) {
            const px = (x - pad) / w;

            const wx = fbm(px * 4.2 + 1.3, py * 4.2 + 0.7) * 0.15;
            const wy = fbm(px * 4.2 + 5.1, py * 4.2 + 2.9) * 0.13;
            const qx = px + wx;
            const qy = py + wy;

            const n1 = fbm(qx * 6.0, qy * 6.0);
            const n2 = fbm(qx * 12.0, qy * 12.0 + 3.1);

            const spineY = 0.43 + (px - 0.5) * 0.19 + Math.sin(px * 5.2 + 0.6) * 0.055;
            const distSpine = Math.abs(qy - spineY);
            const xEnv = Math.exp(-Math.pow((px - 0.54) / 0.45, 2));
            const spine = Math.exp(-Math.pow(distSpine / (0.09 + n1 * 0.075), 2)) * (0.6 + 0.52 * xEnv);

            const upperMass = (qy < spineY + 0.05)
              ? Math.exp(-Math.pow((px - 0.40) / 0.28, 2)) *
                Math.exp(-Math.pow((qy - (spineY - 0.15)) / 0.19, 2)) *
                (0.42 + n1 * 0.64)
              : 0;

            const upperRight = Math.exp(-Math.pow((px - 0.73) / 0.22, 2)) *
              Math.exp(-Math.pow((qy - 0.27) / 0.16, 2)) *
              Math.max(0, n1 - 0.36) * 0.72;

            const bayDist = Math.hypot((px - 0.35) * 1.15, (py - 0.58) * 1.35 + (n1 - 0.5) * 0.08);
            const dustMask = bayDist < 0.152 ? Math.min(1, (0.152 - bayDist) / 0.03) : 0;
            const bayRim = Math.exp(-Math.pow((bayDist - 0.16) / 0.026, 2)) * (py < 0.61 ? 0.52 : 0.12);

            let density = Math.min(0.95, (Math.max(spine, upperMass * 0.76, upperRight) * (0.68 + n2 * 0.42) + bayRim) * (1 - dustMask * 0.96));
            const dx = (x - pad) - w * 0.5;
            const dy = (y - pad) - h * 0.48;
            const edgeFade = Math.max(0, 1 - Math.hypot(dx / (w * 0.49), dy / (h * 0.49)) * 0.52);
            density = Math.min(1, density * (0.45 + edgeFade * 0.65));

            const threshold = (BAYER[gy][(x / step) & 3] + 0.5) / 16;
            if (density > threshold) {
              const size = density > 0.75 ? 2.6 : 1.9;
              offCtx.fillRect(x, y, size, size);
            }
          }
        }
      }

      function retintNebula(dotColor) {
        if (!offCanvas.width || !offCanvas.height) return;
        offCtx.globalCompositeOperation = 'source-in';
        offCtx.fillStyle = dotColor;
        offCtx.fillRect(0, 0, offCanvas.width, offCanvas.height);
        offCtx.globalCompositeOperation = 'source-over';
      }

      function resizeFast() {
        const rect = canvas.getBoundingClientRect();
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        w = Math.max(320, Math.floor(rect.width));
        h = Math.max(190, Math.floor(rect.height));
        canvas.width = w * dpr;
        canvas.height = h * dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const dotColor = getTheme() === 'ink' ? 'rgb(231,229,223)' : 'rgb(37,41,40)';
        buildNebulaLayer(dotColor);
        builtTheme = getTheme() === 'ink' ? 1 : 0;
      }

      function renderFast(t) {
        pointerX += (targetX - pointerX) * 0.08;
        pointerY += (targetY - pointerY) * 0.08;

        const targetMix = getTheme() === 'ink' ? 1 : 0;
        if (reducedMotion) {
          themeMix = targetMix;
        } else {
          themeMix += (targetMix - themeMix) * 0.14;
          if (Math.abs(targetMix - themeMix) < 0.005) themeMix = targetMix;
        }

        const bgR = lerpChannel(236, 24, themeMix);
        const bgG = lerpChannel(233, 28, themeMix);
        const bgB = lerpChannel(226, 29, themeMix);
        const dotR = lerpChannel(37, 231, themeMix);
        const dotG = lerpChannel(41, 229, themeMix);
        const dotB = lerpChannel(40, 223, themeMix);
        const dotColor = 'rgb(' + dotR + ',' + dotG + ',' + dotB + ')';

        if (Math.abs(themeMix - builtTheme) > 0.01) {
          retintNebula(dotColor);
          builtTheme = themeMix;
        }

        ctx.fillStyle = 'rgb(' + bgR + ',' + bgG + ',' + bgB + ')';
        ctx.fillRect(0, 0, w, h);

        // Gentle cosmic drift + pointer parallax of pre-rendered stippled nebula
        const driftX = Math.sin(t * 0.22) * 8 + pointerX * 14;
        const driftY = Math.cos(t * 0.17) * 5 + pointerY * 8;
        ctx.drawImage(offCanvas, -pad + driftX, -pad + driftY);

        // Twinkling stars
        ctx.fillStyle = dotColor;
        const pxShift = pointerX * 10;
        const pyShift = pointerY * 6;
        for (let i = 0; i < stars.length; i++) {
          const st = stars[i];
          const tw = 0.22 + 0.78 * (0.5 + 0.5 * Math.sin(t * st.speed + st.phase));
          const sx = st.x * w + pxShift * (st.bright ? 1.4 : 0.7);
          const sy = st.y * h + pyShift * (st.bright ? 1.4 : 0.7);
          ctx.globalAlpha = tw * (st.bright ? 0.95 : 0.65);
          const sz = st.size * (0.75 + tw * 0.35);
          ctx.fillRect(sx - sz * 0.5, sy - sz * 0.5, sz, sz);

          if (st.bright && tw > 0.72) {
            const arm = 3.5 + (tw - 0.72) * 14;
            ctx.globalAlpha = (tw - 0.6) * 1.1;
            ctx.fillRect(sx - arm, sy - 0.5, arm * 2, 1);
            ctx.fillRect(sx - 0.5, sy - arm, 1, arm * 2);
          }
        }

        // Occasional dotted comet
        const cycle = 10.5;
        const activeDur = 2.4;
        const localT = t % cycle;
        if (!reducedMotion && localT < activeDur) {
          const cycleIdx = Math.floor(t / cycle);
          const prog = localT / activeDur;
          const ease = prog < 0.5 ? 2 * prog * prog : 1 - Math.pow(-2 * prog + 2, 2) / 2;
          const fade = Math.sin(prog * Math.PI);
          const dir = cycleIdx % 2 === 0 ? 1 : -1;
          const startX = dir === 1 ? w * 0.08 : w * 0.92;
          const endX = dir === 1 ? w * 0.88 : w * 0.12;
          const startY = h * (0.08 + ((cycleIdx * 17) % 10) * 0.025);
          const endY = startY + h * 0.34;

          const headX = startX + (endX - startX) * ease;
          const headY = startY + (endY - startY) * ease;
          const vx = endX - startX;
          const vy = endY - startY;
          const vLen = Math.hypot(vx, vy) || 1;
          const ux = vx / vLen;
          const uy = vy / vLen;

          for (let k = 1; k <= 24; k++) {
            const frac = k / 24;
            const dist = frac * 110;
            const spread = (Math.sin(k * 9.3 + t * 8) * 2.0) * frac;
            const tx = headX - ux * dist - uy * spread;
            const ty = headY - uy * dist + ux * spread;
            const dotSz = Math.max(1.1, (1 - frac) * 2.8);
            ctx.globalAlpha = fade * Math.pow(1 - frac, 1.55) * 0.85;
            ctx.fillRect(tx - dotSz * 0.5, ty - dotSz * 0.5, dotSz, dotSz);
          }

          ctx.globalAlpha = fade * 0.96;
          ctx.fillRect(headX - 2.3, headY - 2.3, 4.6, 4.6);
          ctx.globalAlpha = fade * 0.55;
          ctx.fillRect(headX - 7, headY - 0.6, 14, 1.2);
          ctx.fillRect(headX - 0.6, headY - 7, 1.2, 14);
        }

        ctx.globalAlpha = 1;
      }

      function fastLoop(now) {
        if (!document.hidden) {
          renderFast(now * 0.001);
        }
        rafId = requestAnimationFrame(fastLoop);
      }

      const hero = canvas.parentElement;
      if (hero && !reducedMotion) {
        hero.addEventListener('pointermove', function (e) {
          const rect = hero.getBoundingClientRect();
          targetX = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
          targetY = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
        });
        hero.addEventListener('pointerleave', function () {
          targetX = 0;
          targetY = 0;
        });
      }

      resizeFast();
      let resizeTimer = null;
      window.addEventListener('resize', function () {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(function () {
          resizeFast();
          if (reducedMotion) renderFast(0);
        }, 120);
      });

      if (reducedMotion) {
        renderFast(0);
        window.addEventListener('ip-theme-change', function () {
          renderFast(0);
        });
      } else {
        rafId = requestAnimationFrame(fastLoop);
      }

      return function stop() {
        if (rafId) cancelAnimationFrame(rafId);
      };
    }

    function resize() {
      const rect = canvas.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = Math.max(320, Math.floor(rect.width));
      h = Math.max(190, Math.floor(rect.height));
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function renderFrame(t) {
      // Smooth pointer easing for subtle parallax
      pointerX += (targetX - pointerX) * 0.08;
      pointerY += (targetY - pointerY) * 0.08;

      // Smoothly interpolate between Paper (0) and Ink (1) palette
      const targetMix = getTheme() === 'ink' ? 1 : 0;
      if (reducedMotion) {
        themeMix = targetMix;
      } else {
        themeMix += (targetMix - themeMix) * 0.18;
        if (Math.abs(targetMix - themeMix) < 0.005) themeMix = targetMix;
      }

      const bgR = lerpChannel(236, 24, themeMix);
      const bgG = lerpChannel(233, 28, themeMix);
      const bgB = lerpChannel(226, 29, themeMix);
      const dotR = lerpChannel(37, 231, themeMix);
      const dotG = lerpChannel(41, 229, themeMix);
      const dotB = lerpChannel(40, 223, themeMix);

      ctx.fillStyle = 'rgb(' + bgR + ',' + bgG + ',' + bgB + ')';
      ctx.fillRect(0, 0, w, h);

      // Scale orbital/nebula animation generously when occupying full Home viewport
      const isFullSky = (kind === 'nebula-sky' || kind === 'orbital') && h > 340;
      const scale = isFullSky ? Math.min(w, h) / 300 : 1;
      const cx = w * 0.5 + pointerX * (isFullSky ? 24 : 14);
      const cy = h * (isFullSky ? 0.38 : 0.48) + pointerY * (isFullSky ? 14 : 8);
      const step = kind === 'nebula-sky' ? 4 : (isFullSky ? 5 : 4);
      ctx.fillStyle = 'rgb(' + dotR + ',' + dotG + ',' + dotB + ')';

      // Precompute trig values per frame for smooth performance
      const rot1 = t * 0.28;
      const c1 = Math.cos(rot1);
      const s1 = Math.sin(rot1);
      const rot2 = -t * 0.21 + 0.65;
      const c2 = Math.cos(rot2);
      const s2 = Math.sin(rot2);

      // Orbiting satellite coordinates for 'orbital'
      const sat1Angle = t * 0.72;
      const sat1LocalX = Math.cos(sat1Angle) * 130 * scale;
      const sat1LocalY = Math.sin(sat1Angle) * 46 * scale;
      const sat1X = sat1LocalX * c1 - sat1LocalY * s1;
      const sat1Y = sat1LocalX * s1 + sat1LocalY * c1;

      const sat2Angle = -t * 0.55 + 2.1;
      const sat2LocalX = Math.cos(sat2Angle) * 116 * scale;
      const sat2LocalY = Math.sin(sat2Angle) * 44 * scale;
      const sat2X = sat2LocalX * c2 - sat2LocalY * s2;
      const sat2Y = sat2LocalX * s2 + sat2LocalY * c2;

      const pulseRadius = ((t * 46) % 120) + 32;
      const probeX = Math.sin(t * 0.55) * 44;
      const probeY = -44 + Math.cos(t * 1.1) * 5;
      const probePulse = (t * 48) % 95;
      const e1 = ((t * 95) % 270) - 135;
      const e2 = (((t * 95) + 135) % 270) - 135;

      for (let y = 8; y < h - 8; y += step) {
        const gy = (y / step) & 3;
        for (let x = 8; x < w - 8; x += step) {
          const dx = x - cx;
          const dy = y - cy;
          let density = 0;

          if (kind === 'nebula-sky') {
            // Monochrome stippled Blue-Nebula silhouette (same 4px Bayer grid, no planet, no extra colors)
            const px = (x - pointerX * 16) / w;
            const py = (y - pointerY * 10) / h;

            // Domain-warped fBM for painterly cloud lobes
            const wx = fbm(px * 4.2 + 1.3 + t * 0.02, py * 4.2 + 0.7) * 0.15;
            const wy = fbm(px * 4.2 + 5.1, py * 4.2 + 2.9 - t * 0.015) * 0.13;
            const qx = px + wx;
            const qy = py + wy;

            const n1 = fbm(qx * 6.0 + t * 0.025, qy * 6.0);
            const n2 = fbm(qx * 12.0 - t * 0.03, qy * 12.0 + 3.1);

            // Sweeping diagonal luminous spine
            const spineY = 0.43 + (px - 0.5) * 0.19 + Math.sin(px * 5.2 + 0.6) * 0.055;
            const distSpine = Math.abs(qy - spineY);
            const xEnv = Math.exp(-Math.pow((px - 0.54) / 0.45, 2));
            const spine = Math.exp(-Math.pow(distSpine / (0.09 + n1 * 0.075), 2)) * (0.6 + 0.52 * xEnv);

            // Billowing upper-left & upper-center cloud masses
            const upperMass = (qy < spineY + 0.05)
              ? Math.exp(-Math.pow((px - 0.40) / 0.28, 2)) *
                Math.exp(-Math.pow((qy - (spineY - 0.15)) / 0.19, 2)) *
                (0.42 + n1 * 0.64)
              : 0;

            // Wispy upper-right tendrils
            const upperRight = Math.exp(-Math.pow((px - 0.73) / 0.22, 2)) *
              Math.exp(-Math.pow((qy - 0.27) / 0.16, 2)) *
              Math.max(0, n1 - 0.36) * 0.72;

            // Dark dust-cloud bay intruding from lower-left-center with bright backlit rim
            const bayDist = Math.hypot((px - 0.35) * 1.15, (py - 0.58) * 1.35 + (n1 - 0.5) * 0.08);
            const dustMask = bayDist < 0.152 ? Math.min(1, (0.152 - bayDist) / 0.03) : 0;
            const bayRim = Math.exp(-Math.pow((bayDist - 0.16) / 0.026, 2)) * (py < 0.61 ? 0.52 : 0.12);

            let val = Math.max(spine, upperMass * 0.76, upperRight) * (0.68 + n2 * 0.42) + bayRim;
            density = Math.min(0.95, val * (1 - dustMask * 0.96));
          } else if (kind === 'agujero3d') {
            const r = Math.hypot(dx, dy);
            const coreR = Math.min(w, h) * 0.165;
            if (r < coreR * 0.9) {
              density = 0.94;
            } else {
              const angle = Math.atan2(dy, dx);
              const swirl = Math.sin(angle * 3 - t * 1.45) * 0.14 + Math.cos(angle * 2 + t * 0.9) * 0.08;
              const doppler = 0.88 + 0.22 * Math.cos(angle - 0.35 + Math.sin(t * 0.4) * 0.15);
              const ringDist = Math.abs(r - coreR * (1.12 + Math.sin(t * 1.1 + angle * 2) * 0.02));
              const photonRing = Math.exp(-(ringDist * ringDist) / 145) * 0.78 * doppler;
              const diskR = Math.hypot(dx * 0.46, dy * 3.7);
              const diskBand = Math.exp(-Math.pow((diskR - coreR * 1.55) / 22, 2)) * (0.68 + swirl) * doppler;
              const arcR = Math.hypot(dx * 0.88, (dy + coreR * 0.22) * 1.15);
              const arc = Math.exp(-Math.pow((arcR - coreR * 1.38) / 16, 2)) * (0.52 + swirl * 0.5);
              const halo = Math.exp(-(r * r) / (coreR * coreR * 9.5)) * 0.17;
              density = Math.max(photonRing, diskBand, arc) + halo;
            }
          } else if (kind === 'waveform') {
            const period = 112;
            const phase = dx - t * 44;
            const waveY = -Math.abs(Math.sin((phase / period) * Math.PI)) * 54 + 26;
            const waveY2 = Math.sin((phase / period) * Math.PI) * 54 + 26;
            const dRect = Math.abs(dy - waveY);
            const dSine = Math.abs(dy - waveY2);
            const mainCurve = Math.exp(-(dRect * dRect) / 28) * 0.88;
            const ghostCurve = Math.exp(-(dSine * dSine) / 14) * 0.26;
            const fillUnder = dy > waveY && dy < 26 ? 0.16 : 0;
            const gridH = Math.abs(dy - 26) < 1.5 && Math.abs(dx) < 220 ? 0.42 : 0;
            const gridV = Math.abs((dx + 220) % 55) < 1.5 && Math.abs(dy) < 76 ? 0.15 : 0;
            density = Math.max(mainCurve, ghostCurve, fillUnder, gridH, gridV);
          } else if (kind === 'icy-moon-probe') {
            const limbDist = Math.hypot(dx, dy - 310);
            const surface = limbDist < 245 ? (0.78 + 0.14 * Math.sin(dx * 0.08 + dy * 0.12)) : 0;
            const rim = Math.exp(-Math.pow((limbDist - 247) / 3.2, 2)) * 0.85;
            let plume = 0;
            if (dy < 72) {
              const hUp = 72 - dy;
              const spread = 10 + hUp * 0.36;
              const sway = Math.sin(hUp * 0.055 - t * 2.1) * (hUp * 0.05);
              const px = dx + 22 - sway;
              const cone = Math.exp(-Math.pow(px / spread, 2)) * Math.max(0, 1 - hUp / 175);
              const wisps = 0.5 + 0.5 * Math.sin(hUp * 0.15 - t * 3.8 + dx * 0.045);
              plume = cone * wisps * 0.62;
            }
            const qx = dx - probeX;
            const qy = dy - probeY;
            const bus = Math.abs(qx) < 11 && Math.abs(qy) < 9 ? 0.94 : 0;
            const dishR = Math.hypot(qx, qy + 22);
            const dish = qy < -6 && qy > -19 && Math.abs(qx) < 18 && Math.abs(dishR - 18) < 3.2 ? 0.92 : 0;
            const feed = Math.abs(qx) < 2 && qy < -12 && qy > -22 ? 0.85 : 0;
            const wing = Math.abs(qy) < 4.5 && Math.abs(qx) > 12 && Math.abs(qx) < 62 ? 0.82 : 0;
            const wingCells = wing > 0 && Math.abs(qx % 10) < 1.8 ? 0.25 : wing;
            let radar = 0;
            if (qy > 10 && qy < 105 && Math.abs(qx) < qy * 0.68) {
              const rr = Math.hypot(qx, qy);
              const arc1 = Math.exp(-Math.pow((rr - probePulse) / 3.8, 2));
              const arc2 = Math.exp(-Math.pow((rr - ((probePulse + 47) % 95)) / 3.8, 2));
              radar = Math.max(arc1, arc2) * Math.max(0, 1 - rr / 108) * 0.68;
            }
            density = Math.max(surface, rim, plume, bus, dish, feed, wingCells, radar);
          } else if (kind === 'nanoelectronics') {
            const sub = dy > 38 && Math.abs(dx) < 175 ? 0.22 : 0;
            const src = dx > -165 && dx < -54 && dy > -10 && dy < 44 ? 0.72 : 0;
            const drn = dx > 54 && dx < 165 && dy > -10 && dy < 44 ? 0.72 : 0;
            const contactL = dx > -142 && dx < -96 && dy > -36 && dy <= -10 ? 0.84 : 0;
            const contactR = dx > 96 && dx < 142 && dy > -36 && dy <= -10 ? 0.84 : 0;
            const oxide = Math.abs(dx) < 56 && dy > -26 && dy < -14 ? 0.42 : 0;
            const gate = Math.abs(dx) < 48 && dy > -64 && dy <= -26 ? 0.88 : 0;
            const gateLead = Math.abs(dx) < 8 && dy > -92 && dy <= -64 ? 0.78 : 0;
            const eField = Math.abs(dx) < 46 && dy > -14 && dy < 36 && Math.abs(((dx + 50) % 14) - 7) < 1.6
              ? (0.28 + 0.16 * Math.sin(dy * 0.25 - t * 4.0)) : 0;
            let wave = 0;
            if (Math.abs(dx) < 158 && Math.abs(dy - 12) < 28) {
              const env = Math.max(Math.exp(-Math.pow((dx - e1) / 26, 2)), Math.exp(-Math.pow((dx - e2) / 26, 2)));
              const psiY = 12 + Math.sin(dx * 0.24 - t * 6.5) * 14 * env;
              const psiCurve = Math.exp(-Math.pow((dy - psiY) / 4.2, 2)) * env * 0.96;
              const probCloud = Math.exp(-Math.pow((dy - 12) / 14, 2)) * env * 0.42;
              wave = Math.max(psiCurve, probCloud);
            }
            const lattice = dy > 44 && dy < 88 && Math.abs(dx) < 168 && (Math.abs((dx + 200) % 16) < 2.2 && Math.abs((dy + 200) % 16) < 2.2) ? 0.48 : 0;
            density = Math.max(sub, src, drn, contactL, contactR, oxide, gate, gateLead, eField, wave, lattice);
          } else if (kind === 'circuit') {
            const adx = Math.abs(dx);
            const ady = Math.abs(dy);
            const die = adx < 36 && ady < 36 ? 0.78 : 0;
            const innerPulse = 0.22 + 0.12 * Math.sin(t * 2.2);
            const innerDie = adx < 22 && ady < 22 ? innerPulse : 0;
            const frame = Math.abs(Math.max(adx, ady) - 56) < 3 ? 0.52 : 0;
            const onTraceH = ady < 32 && Math.abs(ady % 10) < 2 && adx > 36 && adx < 152;
            const onTraceV = adx < 32 && Math.abs(adx % 10) < 2 && ady > 36 && ady < 94;
            let traceVal = 0;
            if (onTraceH) {
              const pulseH = Math.exp(-Math.pow((adx - pulseRadius) / 14, 2)) * 0.4;
              traceVal = 0.48 + pulseH;
            }
            if (onTraceV) {
              const pulseV = Math.exp(-Math.pow((ady - (pulseRadius * 0.65)) / 12, 2)) * 0.4;
              traceVal = Math.max(traceVal, 0.48 + pulseV);
            }
            const pads = (Math.abs(adx - 152) < 4 && ady < 34) || (Math.abs(ady - 94) < 4 && adx < 34) ? 0.72 : 0;
            density = Math.max(innerDie || die, frame, traceVal, pads);
          } else {
            // 'orbital' (Inicio): animated rotating orbits + satellites + gentle breathing core
            const r = Math.hypot(dx, dy);
            const coreR = (19 + Math.sin(t * 1.6) * 1.4) * scale;
            const core = r < coreR ? 0.86 : 0;

            const rx1 = dx * c1 + dy * s1;
            const ry1 = -dx * s1 + dy * c1;
            const orb1 = Math.exp(-Math.pow((Math.hypot(rx1 * 0.52, ry1 * 1.46) - 68 * scale) / (4.4 * scale), 2)) * 0.72;

            const rx2 = dx * c2 + dy * s2;
            const ry2 = -dx * s2 + dy * c2;
            const orb2 = Math.exp(-Math.pow((Math.hypot(rx2 * 0.56, ry2 * 1.42) - 65 * scale) / (4.4 * scale), 2)) * 0.58;

            const outer = Math.exp(-Math.pow((r - 86 * scale) / (3.8 * scale), 2)) * 0.3;
            const sat1 = Math.hypot(dx - sat1X, dy - sat1Y) < 7.5 * scale ? 0.88 : 0;
            const sat2 = Math.hypot(dx - sat2X, dy - sat2Y) < 6 * scale ? 0.78 : 0;
            const halo = Math.exp(-(r * r) / (4800 * scale * scale)) * 0.22;
            density = Math.max(core, orb1, orb2, outer, sat1, sat2) + halo;
          }

          const edgeFade = Math.max(0, 1 - Math.hypot(dx / (w * 0.49), dy / (h * 0.49)) * 0.52);
          density = Math.min(1, density * (0.45 + edgeFade * 0.65));

          const threshold = (BAYER[gy][(x / step) & 3] + 0.5) / 16;
          if (density > threshold) {
            const size = density > 0.75 ? 2.6 : 1.9;
            ctx.fillRect(x, y, size, size);
          }
        }
      }

      // Overlay twinkling stars & occasional comet for 'nebula-sky'
      if (kind === 'nebula-sky') {
        const pxShift = pointerX * 10;
        const pyShift = pointerY * 6;

        for (let i = 0; i < stars.length; i++) {
          const st = stars[i];
          const tw = 0.22 + 0.78 * (0.5 + 0.5 * Math.sin(t * st.speed + st.phase));
          const sx = st.x * w + pxShift * (st.bright ? 1.4 : 0.7);
          const sy = st.y * h + pyShift * (st.bright ? 1.4 : 0.7);
          ctx.globalAlpha = tw * (st.bright ? 0.95 : 0.65);
          const sz = st.size * (0.75 + tw * 0.35);
          ctx.fillRect(sx - sz * 0.5, sy - sz * 0.5, sz, sz);

          // 4-point cross sparkle when bright star peaks
          if (st.bright && tw > 0.72) {
            const arm = 3.5 + (tw - 0.72) * 14;
            ctx.globalAlpha = (tw - 0.6) * 1.1;
            ctx.fillRect(sx - arm, sy - 0.5, arm * 2, 1);
            ctx.fillRect(sx - 0.5, sy - arm, 1, arm * 2);
          }
        }

        // Occasional comet streaking diagonally across the sky every ~11s
        const cycle = 11.0;
        const activeDur = 2.6;
        const localT = t % cycle;
        if (!reducedMotion && localT < activeDur) {
          const cycleIdx = Math.floor(t / cycle);
          const prog = localT / activeDur;
          const ease = prog < 0.5 ? 2 * prog * prog : 1 - Math.pow(-2 * prog + 2, 2) / 2;
          const fade = Math.sin(prog * Math.PI);
          const dir = cycleIdx % 2 === 0 ? 1 : -1;
          const startX = dir === 1 ? w * 0.08 : w * 0.92;
          const endX = dir === 1 ? w * 0.88 : w * 0.12;
          const startY = h * (0.08 + ((cycleIdx * 17) % 10) * 0.025);
          const endY = startY + h * 0.34;

          const headX = startX + (endX - startX) * ease;
          const headY = startY + (endY - startY) * ease;
          const vx = (endX - startX);
          const vy = (endY - startY);
          const vLen = Math.hypot(vx, vy) || 1;
          const ux = vx / vLen;
          const uy = vy / vLen;

          // Dotted tapering tail
          const tailSteps = 26;
          for (let k = 1; k <= tailSteps; k++) {
            const frac = k / tailSteps;
            const dist = frac * 115;
            const spread = (Math.sin(k * 9.3 + t * 8) * 2.2) * frac;
            const tx = headX - ux * dist - uy * spread;
            const ty = headY - uy * dist + ux * spread;
            const dotSz = Math.max(1.1, (1 - frac) * 3.0);
            ctx.globalAlpha = fade * Math.pow(1 - frac, 1.55) * 0.85;
            ctx.fillRect(tx - dotSz * 0.5, ty - dotSz * 0.5, dotSz, dotSz);
          }

          // Bright comet coma head
          ctx.globalAlpha = fade * 0.96;
          ctx.fillRect(headX - 2.4, headY - 2.4, 4.8, 4.8);
          ctx.globalAlpha = fade * 0.55;
          ctx.fillRect(headX - 7, headY - 0.6, 14, 1.2);
          ctx.fillRect(headX - 0.6, headY - 7, 1.2, 14);
        }

        ctx.globalAlpha = 1;
      }
    }

    function loop(now) {
      if (document.hidden) {
        rafId = requestAnimationFrame(loop);
        return;
      }
      // Subtle 22 fps print-motion cadence (crisp & light on CPU)
      if (now - lastFrame >= 45) {
        lastFrame = now;
        renderFrame(now * 0.001);
      }
      rafId = requestAnimationFrame(loop);
    }

    const hero = canvas.parentElement;
    if (hero && !reducedMotion) {
      hero.addEventListener('pointermove', function (e) {
        const rect = hero.getBoundingClientRect();
        targetX = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
        targetY = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
      });
      hero.addEventListener('pointerleave', function () {
        targetX = 0;
        targetY = 0;
      });
    }

    resize();
    window.addEventListener('resize', function () {
      resize();
      if (reducedMotion) renderFrame(0);
    });

    if (reducedMotion) {
      renderFrame(0);
      window.addEventListener('ip-theme-change', function () {
        renderFrame(0);
      });
    } else {
      rafId = requestAnimationFrame(loop);
    }

    return function stop() {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }

  window.InkPaper = {
    applyTheme: applyTheme,
    toggleTheme: toggleTheme
  };

  document.addEventListener('DOMContentLoaded', function () {
    applyTheme(getTheme());

    document.querySelectorAll('[data-theme-toggle]').forEach(function (btn) {
      btn.addEventListener('click', toggleTheme);
    });

    // Mobile drawer
    const sidebar = document.getElementById('ip-sidebar');
    const backdrop = document.getElementById('ip-backdrop');
    const menuBtn = document.getElementById('ip-menu-btn');

    function closeDrawer() {
      if (sidebar) sidebar.classList.remove('open');
      if (backdrop) backdrop.classList.remove('open');
    }

    if (menuBtn && sidebar && backdrop) {
      menuBtn.addEventListener('click', function () {
        sidebar.classList.toggle('open');
        backdrop.classList.toggle('open');
      });
      backdrop.addEventListener('click', closeDrawer);
      sidebar.querySelectorAll('a').forEach(function (el) {
        el.addEventListener('click', closeDrawer);
      });
    }

    // Expandable / Collapsible sidebar tree groups
    const navGroups = Array.from(document.querySelectorAll('.ip-nav-group[data-group]'));
    const toggleAllBtn = document.getElementById('ip-toggle-all');

    function updateToggleAllLabel() {
      if (!toggleAllBtn || navGroups.length === 0) return;
      const anyClosed = navGroups.some(function (g) {
        return !g.classList.contains('is-open');
      });
      toggleAllBtn.textContent = anyClosed ? 'Expandir' : 'Contraer';
    }

    navGroups.forEach(function (group) {
      const btn = group.querySelector('.ip-expand-btn');
      if (!btn) return;
      btn.setAttribute('aria-expanded', group.classList.contains('is-open') ? 'true' : 'false');
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        const isOpen = group.classList.toggle('is-open');
        btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        updateToggleAllLabel();
      });
    });

    if (toggleAllBtn) {
      toggleAllBtn.addEventListener('click', function () {
        const shouldOpen = navGroups.some(function (g) {
          return !g.classList.contains('is-open');
        });
        navGroups.forEach(function (group) {
          group.classList.toggle('is-open', shouldOpen);
          const btn = group.querySelector('.ip-expand-btn');
          if (btn) btn.setAttribute('aria-expanded', shouldOpen ? 'true' : 'false');
        });
        updateToggleAllLabel();
      });
      updateToggleAllLabel();
    }

    // Desktop sidebar rail collapse/expand (icon-only mode)
    const railBtn = document.getElementById('ip-rail-toggle');
    if (railBtn) {
      function updateRailAria() {
        const collapsed = document.documentElement.classList.contains('ip-rail-collapsed');
        railBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        railBtn.setAttribute('title', collapsed ? 'Expandir barra lateral' : 'Contraer a solo íconos');
      }
      updateRailAria();
      railBtn.addEventListener('click', function () {
        const collapsed = document.documentElement.classList.toggle('ip-rail-collapsed');
        try {
          localStorage.setItem('ip-rail', collapsed ? 'collapsed' : 'expanded');
        } catch (_) {}
        updateRailAria();
        // Resize hero canvas smoothly after grid column transition
        setTimeout(function () {
          window.dispatchEvent(new Event('resize'));
        }, 300);
      });
    }

    // Start dynamic halftone animation
    const heroCanvas = document.getElementById('halftone-canvas');
    if (heroCanvas) {
      const kind = heroCanvas.getAttribute('data-halftone') || 'orbital';
      createHalftoneAnimator(heroCanvas, kind);
    }
  });
})();
