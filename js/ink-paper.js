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

    // Dedicated crisp pixel-art nebula renderer ('nebula-sky', inspired by Blue Nebula pixel art)
    if (kind === 'nebula-sky') {
      const PAPER_PAL = [
        [236, 233, 226], // 0: archival paper void
        [221, 217, 207], // 1: outer dust fringe
        [187, 189, 182], // 2: upper cloud body
        [124, 140, 140], // 3: midtone rim
        [63, 86, 90],    // 4: glowing spine
        [26, 33, 33]     // 5: peak core & star flares
      ];
      const INK_PAL = [
        [24, 28, 29],    // 0: deep slate-ink void
        [33, 46, 51],    // 1: outer dust fringe
        [45, 72, 84],    // 2: upper cloud body
        [72, 122, 136],  // 3: midtone rim
        [126, 186, 192], // 4: glowing spine
        [231, 229, 223]  // 5: peak core & star flares
      ];

      let pw = 200;
      let ph = 128;
      let imgData = null;

      function resizePixel() {
        const rect = canvas.getBoundingClientRect();
        const cw = Math.max(320, Math.floor(rect.width));
        const ch = Math.max(200, Math.floor(rect.height));
        const pixelScale = cw > 900 ? 5 : 4;
        pw = Math.max(120, Math.floor(cw / pixelScale));
        ph = Math.max(84, Math.floor(ch / pixelScale));
        canvas.width = pw;
        canvas.height = ph;
        ctx.imageSmoothingEnabled = false;
        imgData = ctx.createImageData(pw, ph);
      }

      function renderPixelNebula(t) {
        if (!imgData) return;
        pointerX += (targetX - pointerX) * 0.08;
        pointerY += (targetY - pointerY) * 0.08;

        const targetMix = getTheme() === 'ink' ? 1 : 0;
        if (reducedMotion) {
          themeMix = targetMix;
        } else {
          themeMix += (targetMix - themeMix) * 0.16;
          if (Math.abs(targetMix - themeMix) < 0.005) themeMix = targetMix;
        }

        // Build current interpolated 6-color pixel palette
        const pal = [];
        for (let c = 0; c < 6; c++) {
          pal.push([
            lerpChannel(PAPER_PAL[c][0], INK_PAL[c][0], themeMix),
            lerpChannel(PAPER_PAL[c][1], INK_PAL[c][1], themeMix),
            lerpChannel(PAPER_PAL[c][2], INK_PAL[c][2], themeMix)
          ]);
        }

        const data = imgData.data;
        const shiftX = pointerX * 0.025;
        const shiftY = pointerY * 0.02;

        // Precompute planet center (upper-right area so lower-left stays clear for avatar/title)
        const planetX = 0.83 - shiftX * 0.6;
        const planetY = 0.66 - shiftY * 0.6;
        const planetR = 0.068;

        for (let y = 0; y < ph; y++) {
          const py = y / ph + shiftY;
          for (let x = 0; x < pw; x++) {
            const px = x / pw + shiftX;

            // Organic domain-warped fBM for painterly pixel-art cloud clusters
            const wx = fbm(px * 4.2 + 1.3 + t * 0.015, py * 4.2 + 0.7) * 0.16;
            const wy = fbm(px * 4.2 + 5.1, py * 4.2 + 2.9 - t * 0.012) * 0.14;
            const qx = px + wx;
            const qy = py + wy;

            const n1 = fbm(qx * 6.0 + t * 0.02, qy * 6.0);
            const n2 = fbm(qx * 12.5 - t * 0.025, qy * 12.5 + 3.1);

            // 1. Sweeping diagonal glowing spine (left-middle to right-middle)
            const spineY = 0.44 + (px - 0.5) * 0.19 + Math.sin(px * 5.2 + 0.6) * 0.055;
            const distSpine = Math.abs(qy - spineY);
            const xEnv = Math.exp(-Math.pow((px - 0.54) / 0.46, 2));
            const spine = Math.exp(-Math.pow(distSpine / (0.095 + n1 * 0.075), 2)) * (0.62 + 0.55 * xEnv);

            // 2. Billowing upper-left & upper-center cloud lobes rising above the spine
            const upperMass = (qy < spineY + 0.05)
              ? Math.exp(-Math.pow((px - 0.40) / 0.28, 2)) *
                Math.exp(-Math.pow((qy - (spineY - 0.15)) / 0.19, 2)) *
                (0.45 + n1 * 0.65)
              : 0;

            // 3. Secondary dark-teal tendrils extending into upper-right
            const upperRight = Math.exp(-Math.pow((px - 0.72) / 0.22, 2)) *
              Math.exp(-Math.pow((qy - 0.28) / 0.16, 2)) *
              Math.max(0, n1 - 0.34) * 0.75;

            // 4. Opaque dark dust bay intruding from lower-left-center (backlit by bright rim!)
            const bayDist = Math.hypot((px - 0.35) * 1.15, (py - 0.59) * 1.35 + (n1 - 0.5) * 0.08);
            const dustMask = bayDist < 0.155 ? Math.min(1, (0.155 - bayDist) / 0.032) : 0;
            const bayRim = Math.exp(-Math.pow((bayDist - 0.162) / 0.028, 2)) * (py < 0.62 ? 0.52 : 0.15);

            let val = Math.max(spine, upperMass * 0.76, upperRight) * (0.72 + n2 * 0.42) + bayRim;
            val = val * (1 - dustMask * 0.94);

            // Quantize to 6 crisp pixel-art shading bands with selective 1x1 checkerboard dithering at transitions
            const checker = ((x + y) & 1) === 0 ? 0.038 : -0.038;
            const dithered = val + checker * (val < 0.36 ? 1.15 : 0.45);

            let idx = 0;
            if (dithered > 0.84) idx = 5;
            else if (dithered > 0.64) idx = 4;
            else if (dithered > 0.45) idx = 3;
            else if (dithered > 0.28) idx = 2;
            else if (dithered > 0.16) idx = 1;

            // 5. Foreground crescent-lit pixel planet in lower-right
            const pdx = (px - planetX) * (pw / ph);
            const pdy = py - planetY;
            const pd = Math.hypot(pdx, pdy);
            if (pd < planetR) {
              // Lit from upper-left (facing the glowing nebula spine!)
              const nx = pdx / planetR;
              const ny = pdy / planetR;
              const light = (-nx * 0.68 - ny * 0.72) * 0.5 + 0.5 + (n2 - 0.5) * 0.14;
              const pCheck = ((x + y) & 1) === 0 ? 0.06 : -0.06;
              const lv = light + pCheck;
              if (lv > 0.76) idx = 4;
              else if (lv > 0.54) idx = 3;
              else if (lv > 0.34) idx = 2;
              else if (lv > 0.18) idx = 1;
              else idx = 0;
            }

            const rgb = pal[idx];
            const off = (y * pw + x) * 4;
            data[off] = rgb[0];
            data[off + 1] = rgb[1];
            data[off + 2] = rgb[2];
            data[off + 3] = 255;
          }
        }

        function setPx(ix, iy, palIdx) {
          if (ix < 0 || ix >= pw || iy < 0 || iy >= ph) return;
          const rgb = pal[palIdx];
          const off = (iy * pw + ix) * 4;
          data[off] = rgb[0];
          data[off + 1] = rgb[1];
          data[off + 2] = rgb[2];
          data[off + 3] = 255;
        }

        // 6. Crisp pixel-art stars: 4-point diamond flares, 3x3 '+' crosses, and 1x1 dots
        for (let i = 0; i < stars.length; i++) {
          const st = stars[i];
          const tw = 0.5 + 0.5 * Math.sin(t * st.speed + st.phase);
          const sx = Math.floor((st.x - shiftX * (st.bright ? 0.7 : 0.35)) * pw);
          const sy = Math.floor((st.y - shiftY * (st.bright ? 0.7 : 0.35)) * ph);

          if (st.bright) {
            const cCore = tw > 0.35 ? 5 : 4;
            const cArm = tw > 0.55 ? 4 : 3;
            setPx(sx, sy, cCore);
            setPx(sx - 1, sy, cArm);
            setPx(sx + 1, sy, cArm);
            setPx(sx, sy - 1, cArm);
            setPx(sx, sy + 1, cArm);
            if (tw > 0.45) {
              setPx(sx - 2, sy, 3);
              setPx(sx + 2, sy, 3);
              setPx(sx, sy - 2, 3);
              setPx(sx, sy + 2, 3);
            }
            if (tw > 0.78) {
              setPx(sx - 3, sy, 2);
              setPx(sx + 3, sy, 2);
              setPx(sx, sy - 3, 2);
              setPx(sx, sy + 3, 2);
            }
          } else if (st.size > 1.7) {
            if (tw > 0.25) {
              setPx(sx, sy, tw > 0.65 ? 5 : 4);
              if (tw > 0.6) {
                setPx(sx - 1, sy, 2);
                setPx(sx + 1, sy, 2);
                setPx(sx, sy - 1, 2);
                setPx(sx, sy + 1, 2);
              }
            }
          } else if (tw > 0.3) {
            setPx(sx, sy, tw > 0.75 ? 4 : 3);
          }
        }

        // 7. Occasional pixel-art shooting star / comet streaking diagonally across the upper sky
        const cycle = 9.5;
        const activeDur = 1.9;
        const localT = t % cycle;
        if (!reducedMotion && localT < activeDur) {
          const cycleIdx = Math.floor(t / cycle);
          const prog = localT / activeDur;
          const dir = cycleIdx % 2 === 0 ? 1 : -1;
          const startX = dir === 1 ? pw * 0.14 : pw * 0.86;
          const endX = dir === 1 ? pw * 0.84 : pw * 0.16;
          const startY = ph * (0.07 + ((cycleIdx * 13) % 7) * 0.025);
          const endY = startY + ph * 0.28;

          const hx = startX + (endX - startX) * prog;
          const hy = startY + (endY - startY) * prog;
          const vx = endX - startX;
          const vy = endY - startY;
          const vLen = Math.hypot(vx, vy) || 1;
          const ux = vx / vLen;
          const uy = vy / vLen;
          const tailLen = Math.floor(Math.sin(prog * Math.PI) * 20);

          for (let k = tailLen; k >= 0; k--) {
            const tx = Math.round(hx - ux * k);
            const ty = Math.round(hy - uy * k);
            const frac = k / Math.max(1, tailLen);
            const cIdx = frac < 0.18 ? 5 : frac < 0.45 ? 4 : frac < 0.75 ? 3 : 2;
            setPx(tx, ty, cIdx);
          }
          setPx(Math.round(hx), Math.round(hy), 5);
        }

        ctx.putImageData(imgData, 0, 0);
      }

      function pixelLoop(now) {
        if (!document.hidden && now - lastFrame >= 65) {
          lastFrame = now;
          renderPixelNebula(now * 0.001);
        }
        rafId = requestAnimationFrame(pixelLoop);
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

      resizePixel();
      window.addEventListener('resize', function () {
        resizePixel();
        if (reducedMotion) renderPixelNebula(0);
      });

      if (reducedMotion) {
        renderPixelNebula(0);
        window.addEventListener('ip-theme-change', function () {
          renderPixelNebula(0);
        });
      } else {
        rafId = requestAnimationFrame(pixelLoop);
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

      for (let y = 8; y < h - 8; y += step) {
        const gy = (y / step) & 3;
        for (let x = 8; x < w - 8; x += step) {
          const dx = x - cx;
          const dy = y - cy;
          let density = 0;

          if (kind === 'nebula-sky') {
            // Eagle Nebula (M16 — Pillars of Creation) in normalized screen coords
            const px = (x - pointerX * 16) / w;
            const py = (y - pointerY * 10) / h;

            // Slow cosmic drift for cloud texture & upward photoevaporation wisps
            const nCloud = fbm(px * 6.8 + t * 0.035, py * 6.8 + t * 0.045);
            const nFine = fbm(px * 13.5 - t * 0.05, py * 13.5 + t * 0.08);
            const nWisp = fbm(px * 9.5 + 4.2, py * 10.5 + t * 0.16);

            // Three iconic diagonal Pillars rising from lower-left toward upper-right
            const p1 = pillarField(px, py, 0.29, 1.02, 0.44, 0.14, 0.105, 0.042, nCloud, nWisp);
            const p2 = pillarField(px, py, 0.47, 1.04, 0.59, 0.28, 0.088, 0.035, nCloud * 0.8 + nFine * 0.2, nWisp);
            const p3 = pillarField(px, py, 0.64, 1.05, 0.74, 0.46, 0.078, 0.028, nFine * 0.65 + nCloud * 0.35, nWisp);

            // Broad dust base connecting the three pillars at the bottom
            const baseDust = py > 0.58
              ? Math.exp(-Math.pow((px - 0.52) / 0.36, 2)) * Math.pow((py - 0.58) / 0.42, 1.35) * (0.45 + nCloud * 0.55) * 0.72
              : 0;

            // Faint background ionized nebula veil behind the pillars
            const bgVeil = Math.exp(-Math.pow((px - 0.54) / 0.48, 2)) *
              Math.exp(-Math.pow((py - 0.42) / 0.42, 2)) *
              Math.max(0, nCloud - 0.38) * 0.46;

            // Carve subtle dark-dust contrast ridges inside the pillars
            const pillars = Math.max(p1, p2, p3, baseDust);
            const ridge = pillars > 0.15 ? (0.76 + nFine * 0.42) : 1;
            density = Math.min(0.98, pillars * ridge + bgVeil);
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
