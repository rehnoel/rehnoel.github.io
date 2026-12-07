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

    function lerpChannel(a, b, t) {
      return Math.round(a + (b - a) * t);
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

      // Scale orbital animation generously when occupying full Home viewport
      const isFullOrbital = kind === 'orbital' && h > 340;
      const scale = isFullOrbital ? Math.min(w, h) / 300 : 1;
      const cx = w * 0.5 + pointerX * (isFullOrbital ? 22 : 14);
      const cy = h * (isFullOrbital ? 0.36 : 0.48) + pointerY * (isFullOrbital ? 14 : 8);
      const step = isFullOrbital ? 5 : 4;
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

          if (kind === 'agujero3d') {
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
