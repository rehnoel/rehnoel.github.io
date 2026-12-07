/* ==========================================================================
   Ink & Paper Shared Behavior:
   - Persistent Paper / Ink theme toggle (localStorage)
   - Mobile sidebar drawer
   - Procedural 4x4 Bayer Halftone / Dithered Hero Canvas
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
  }

  function toggleTheme() {
    applyTheme(getTheme() === 'ink' ? 'paper' : 'ink');
  }

  function drawHalftone(canvas, kind) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(320, Math.floor(rect.width));
    const h = Math.max(190, Math.floor(rect.height));
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Always render charcoal halftone ink on archival warm paper (SANROK signature)
    ctx.fillStyle = '#ECE9E2';
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5;
    const cy = h * 0.48;
    const step = 4;
    ctx.fillStyle = '#252928';

    for (let y = 8; y < h - 8; y += step) {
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
            const ringDist = Math.abs(r - coreR * 1.12);
            const photonRing = Math.exp(-(ringDist * ringDist) / 140) * 0.78;
            const diskR = Math.hypot(dx * 0.46, dy * 3.8);
            const diskBand = Math.exp(-Math.pow((diskR - coreR * 1.55) / 22, 2)) * 0.74;
            const arcR = Math.hypot(dx * 0.88, (dy + coreR * 0.22) * 1.15);
            const arc = Math.exp(-Math.pow((arcR - coreR * 1.38) / 16, 2)) * 0.55;
            const halo = Math.exp(-(r * r) / (coreR * coreR * 9.5)) * 0.17;
            density = Math.max(photonRing, diskBand, arc) + halo;
          }
        } else if (kind === 'estrellas') {
          const stars = [
            { ox: -145, oy: 14, r: 12 },
            { ox: -88, oy: 9, r: 22 },
            { ox: -12, oy: 2, r: 39 },
            { ox: 108, oy: -4, r: 68 }
          ];
          for (let i = 0; i < stars.length; i++) {
            const s = stars[i];
            const d = Math.hypot(dx - s.ox, dy - s.oy);
            if (d < s.r) {
              const nx = (dx - s.ox) / s.r;
              const ny = (dy - s.oy) / s.r;
              const shade = Math.max(0, 1 - (nx * 0.55 + ny * 0.55 + 0.65));
              density = Math.max(density, 0.22 + shade * 0.72);
            } else {
              density = Math.max(density, Math.exp(-Math.pow((d - s.r) / 14, 2)) * 0.16);
            }
          }
        } else if (kind === 'anatomia') {
          const r = Math.hypot(dx, dy);
          const r1 = 26, r2 = 54, r3 = 82;
          if (r < r1) density = 0.92;
          const ergoR = Math.hypot(dx * 0.78, dy * 1.08);
          const ringErgo = Math.exp(-Math.pow((ergoR - r2) / 5.5, 2)) * 0.75;
          const ringPhoton = Math.exp(-Math.pow((r - r3) / 4.5, 2)) * 0.55;
          const axisH = Math.abs(dy) < 2 && Math.abs(dx) < 135 ? 0.45 : 0;
          const axisV = Math.abs(dx) < 2 && Math.abs(dy) < 96 ? 0.45 : 0;
          const fillErgo = ergoR < r2 && r > r1 ? 0.22 : 0;
          density = Math.max(density, ringErgo, ringPhoton, axisH, axisV, fillErgo);
        } else if (kind === 'nebulosa') {
          const angle = Math.atan2(dy, dx);
          const r = Math.hypot(dx * 0.82, dy * 1.05);
          const wave = Math.sin(angle * 7) * 5 + Math.cos(angle * 3) * 6;
          const outer = Math.exp(-Math.pow((r - (76 + wave)) / 20, 2)) * 0.76;
          const inner = Math.exp(-Math.pow((r - (42 - wave * 0.5)) / 12, 2)) * 0.48;
          const core = Math.exp(-(r * r) / 90) * 0.85;
          density = Math.max(outer, inner, core);
        } else if (kind === 'waveform') {
          // Blog: rectified harmonic wave + oscilloscope grid
          const period = 110;
          const waveY = -Math.abs(Math.sin((dx / period) * Math.PI)) * 54 + 26;
          const waveY2 = Math.sin((dx / period) * Math.PI) * 54 + 26;
          const dRect = Math.abs(dy - waveY);
          const dSine = Math.abs(dy - waveY2);
          const mainCurve = Math.exp(-(dRect * dRect) / 28) * 0.86;
          const ghostCurve = Math.exp(-(dSine * dSine) / 14) * 0.28;
          const fillUnder = dy > waveY && dy < 26 ? 0.16 : 0;
          const gridH = Math.abs(dy - 26) < 1.5 && Math.abs(dx) < 210 ? 0.42 : 0;
          const gridV = Math.abs((dx + 220) % 55) < 1.5 && Math.abs(dy) < 76 ? 0.16 : 0;
          density = Math.max(mainCurve, ghostCurve, fillUnder, gridH, gridV);
        } else if (kind === 'circuit') {
          // CV: microelectronics / BioMEMS die + radial traces
          const adx = Math.abs(dx);
          const ady = Math.abs(dy);
          const die = adx < 36 && ady < 36 ? 0.78 : 0;
          const innerDie = adx < 22 && ady < 22 ? 0.24 : 0;
          const frame = Math.abs(Math.max(adx, ady) - 56) < 3 ? 0.52 : 0;
          const tracesH = ady < 32 && Math.abs(ady % 10) < 2 && adx > 36 && adx < 145 ? 0.56 : 0;
          const tracesV = adx < 32 && Math.abs(adx % 10) < 2 && ady > 36 && ady < 92 ? 0.56 : 0;
          const pads = (Math.abs(adx - 145) < 4 && ady < 34) || (Math.abs(ady - 92) < 4 && adx < 34) ? 0.7 : 0;
          density = Math.max(innerDie || die, frame, tracesH, tracesV, pads);
        } else {
          // Home ('orbital'): orbital rings + planetary nodes + BioMEMS micro-lattice
          const r = Math.hypot(dx, dy);
          const core = r < 20 ? 0.86 : 0;
          const orb1 = Math.exp(-Math.pow((Math.hypot(dx * 0.52, dy * 1.45) - 68) / 4.2, 2)) * 0.72;
          const rotX = dx * 0.82 - dy * 0.57;
          const rotY = dx * 0.57 + dy * 0.82;
          const orb2 = Math.exp(-Math.pow((Math.hypot(rotX * 0.56, rotY * 1.4) - 66) / 4.2, 2)) * 0.58;
          const outer = Math.exp(-Math.pow((r - 82) / 3.5, 2)) * 0.34;
          const sat1 = Math.hypot(dx - 116, dy + 16) < 8 ? 0.85 : 0;
          const sat2 = Math.hypot(dx + 96, dy - 28) < 6 ? 0.75 : 0;
          const halo = Math.exp(-(r * r) / 4800) * 0.22;
          density = Math.max(core, orb1, orb2, outer, sat1, sat2) + halo;
        }

        const edgeFade = Math.max(0, 1 - Math.hypot(dx / (w * 0.49), dy / (h * 0.49)) * 0.52);
        density = Math.min(1, density * (0.45 + edgeFade * 0.65));

        const threshold = (BAYER[(y / step) & 3][(x / step) & 3] + 0.5) / 16;
        if (density > threshold) {
          const size = density > 0.75 ? 2.6 : 1.9;
          ctx.fillRect(x, y, size, size);
        }
      }
    }
  }

  window.InkPaper = {
    drawHalftone: drawHalftone,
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
      sidebar.querySelectorAll('a, button[data-project]').forEach(function (el) {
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

    // Initial halftone render
    const heroCanvas = document.getElementById('halftone-canvas');
    if (heroCanvas) {
      const kind = heroCanvas.getAttribute('data-halftone') || 'orbital';
      drawHalftone(heroCanvas, kind);
      window.addEventListener('resize', function () {
        const currentKind = heroCanvas.getAttribute('data-halftone') || 'orbital';
        drawHalftone(heroCanvas, currentKind);
      });
    }
  });
})();
