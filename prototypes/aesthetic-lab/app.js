(() => {
  const THEMES = {
    'pocket-synth': {
      id: 'pocket-synth',
      name: '1. Pocket Physics Synth',
      subtitle: 'Teenage Engineering × Dieter Rams Tactile Hardware',
      tag: 'TACTILE OLED',
      desc: 'Warm anodized off-white aluminum chassis, recessed matte graphite OLED scope well, safety orange & LCD mint.',
      swatches: ['#F1EFE9', '#181A1F', '#FF4D00', '#0057FF', '#00D084'],
      cardBg: '#F1EFE9',
      cardInk: '#181A1F',
      canvas: {
        bg: '#181A1F',
        grid: 'rgba(255,255,255,0.06)',
        axis: 'rgba(241,239,233,0.42)',
        circle: '#FF4D00',
        ball: '#FF4D00',
        beam: '#FBBF24',
        strobe: '#FBBF24',
        wave: '#00D084',
        ghost: 'rgba(0, 87, 255, 0.7)',
        text: 'rgba(241,239,233,0.75)',
        glow: true,
        brassTicks: false,
        chalk: false,
      },
    },
    risograph: {
      id: 'risograph',
      name: '2. Studio Risograph Zine',
      subtitle: 'Warm Cotton Graph Paper & Soy-Ink Print',
      tag: 'EDITORIAL PRINT',
      desc: 'Warm graph paper, soy-ink charcoal outlines, Riso vermilion, cobalt, ochre & emerald ink with hard print shadows.',
      swatches: ['#FAF5EB', '#1A1816', '#FF4338', '#1D4ED8', '#0D9468'],
      cardBg: '#FAF5EB',
      cardInk: '#1A1816',
      canvas: {
        bg: '#FAF5EB',
        grid: 'rgba(26,24,22,0.09)',
        axis: 'rgba(26,24,22,0.68)',
        circle: '#1D4ED8',
        ball: '#FF4338',
        beam: '#E59A00',
        strobe: '#E59A00',
        wave: '#0D9468',
        ghost: 'rgba(255, 67, 56, 0.45)',
        text: 'rgba(26,24,22,0.78)',
        glow: false,
        brassTicks: false,
        chalk: false,
      },
    },
    bauhaus: {
      id: 'bauhaus',
      name: '3. Bauhaus Kinetic Play',
      subtitle: 'Sunlit Daylight Neo-Brutalist Geometry',
      tag: 'DAYLIGHT POP',
      desc: 'Gallery ivory with bold 2.5px jet-black outlines, primary cobalt, signal red, sunburst yellow & projector-proof clarity.',
      swatches: ['#FFFFFF', '#111111', '#2454FF', '#FF3B30', '#FFD400'],
      cardBg: '#FFFFFF',
      cardInk: '#111111',
      canvas: {
        bg: '#FFFFFF',
        grid: 'rgba(17,17,17,0.08)',
        axis: '#111111',
        circle: '#2454FF',
        ball: '#FF3B30',
        beam: '#111111',
        strobe: '#FFD400',
        wave: '#10B981',
        ghost: 'rgba(167, 139, 250, 0.72)',
        text: '#111111',
        glow: false,
        brassTicks: false,
        chalk: false,
        inkStrokeDots: true,
      },
    },
    kyoto: {
      id: 'kyoto',
      name: '4. Kyoto Observatory Chalkboard',
      subtitle: 'Botanical Forest Slate & Warm Brass Chalk',
      tag: 'OBSERVATORY',
      desc: 'Handmade matcha-forest chalkboard with brass degree ticks, antique cream chalk, terracotta & luminous sage.',
      swatches: ['#0E1E1B', '#F5EFE2', '#F3B63F', '#F27255', '#6AE6BD'],
      cardBg: '#0E1E1B',
      cardInk: '#F5EFE2',
      canvas: {
        bg: '#0E1E1B',
        grid: 'rgba(245,239,226,0.06)',
        axis: 'rgba(245,239,226,0.48)',
        circle: '#F3B63F',
        ball: '#F5EFE2',
        beam: '#F27255',
        strobe: '#F3B63F',
        wave: '#6AE6BD',
        ghost: 'rgba(242, 114, 85, 0.55)',
        text: 'rgba(245,239,226,0.78)',
        glow: true,
        brassTicks: true,
        chalk: true,
      },
    },
    'solar-prism': {
      id: 'solar-prism',
      name: '5. Solar Prism Glass',
      subtitle: 'Apple VisionOS Daylight Aurora',
      tag: 'DAYLIGHT GLASS',
      desc: 'Luminous daylight sky with pastel aurora washes, frosted glass islands, electric indigo, sunset coral & bright teal.',
      swatches: ['#F2F6FF', '#14183B', '#4F46E5', '#EC4899', '#0D9488'],
      cardBg: '#F2F6FF',
      cardInk: '#14183B',
      canvas: {
        bg: 'transparent',
        grid: 'rgba(79,70,229,0.08)',
        axis: 'rgba(20,24,59,0.42)',
        circle: '#4F46E5',
        ball: '#EC4899',
        beam: '#EC4899',
        strobe: '#F59E0B',
        wave: '#0D9488',
        ghost: 'rgba(79, 70, 229, 0.42)',
        text: 'rgba(20,24,59,0.75)',
        glow: true,
        brassTicks: false,
        chalk: false,
      },
    },
  };

  const state = {
    view: 'overview',
    stage: 'construct',
    isPlaying: true,
    t: 1.4,
    duration: 4.0,
    basePeriod: 2.0,
    speed: 1,
    unspool: 0.72,
    showGhost: true,
    animatingUnspool: false,
    unspoolStartMs: 0,
  };

  // DOM refs
  const overviewSection = document.getElementById('overviewSection');
  const studioSection = document.getElementById('studioSection');
  const overviewGrid = document.getElementById('overviewGrid');
  const mainCanvas = document.getElementById('mainCanvas');
  const hudAngle = document.getElementById('hudAngle');
  const hudTime = document.getElementById('hudTime');
  const hudPeriod = document.getElementById('hudPeriod');
  const hudEquation = document.getElementById('hudEquation');
  const themeSubtitle = document.getElementById('themeSubtitle');
  const dataSourceBadge = document.getElementById('dataSourceBadge');
  const canvasCallout = document.getElementById('canvasCallout');
  const unspoolSlider = document.getElementById('unspoolSlider');
  const unspoolVal = document.getElementById('unspoolVal');
  const btnPlayPause = document.getElementById('btnPlayPause');
  const btnGhost = document.getElementById('btnGhost');
  const tutorFeed = document.getElementById('tutorFeed');

  // Build Overview Cards with live mini-canvases
  const miniCanvases = [];
  Object.values(THEMES).forEach((theme) => {
    const card = document.createElement('article');
    card.className = 'ov-card';
    card.style.background = theme.cardBg;
    card.style.color = theme.cardInk;
    if (theme.id === 'bauhaus') {
      card.style.border = '2.5px solid #111111';
      card.style.boxShadow = '5px 5px 0 #111111';
    } else if (theme.id === 'risograph') {
      card.style.border = '2px solid #1A1816';
      card.style.boxShadow = '4px 4px 0 #1A1816';
    }

    const wrap = document.createElement('div');
    wrap.className = 'ov-canvas-wrap';
    if (theme.id === 'solar-prism') {
      wrap.style.background =
        'radial-gradient(circle at 20% 20%, rgba(125,211,252,0.55), transparent 50%), radial-gradient(circle at 85% 30%, rgba(253,186,116,0.45), transparent 50%), #F2F6FF';
    } else {
      wrap.style.background = theme.canvas.bg;
    }

    const c = document.createElement('canvas');
    wrap.appendChild(c);
    miniCanvases.push({ canvas: c, theme });

    const body = document.createElement('div');
    body.className = 'ov-card-body';
    body.innerHTML = `
      <div class="ov-card-top">
        <div class="ov-card-title">${theme.name}</div>
        <span class="ov-card-tag" style="background:${theme.swatches[2]};color:${
      theme.id === 'kyoto' ? '#0E1E1B' : '#FFFFFF'
    }">${theme.tag}</span>
      </div>
      <div class="ov-card-desc">${theme.desc}</div>
      <div class="ov-swatches">
        ${theme.swatches.map((hex) => `<span class="ov-swatch" style="background:${hex}"></span>`).join('')}
        <span class="ov-cta">Launch Full View →</span>
      </div>
    `;

    card.appendChild(wrap);
    card.appendChild(body);
    card.addEventListener('click', () => setView(theme.id));
    overviewGrid.appendChild(card);
  });

  function setView(viewId) {
    state.view = viewId;
    document.body.dataset.theme = viewId;

    document.querySelectorAll('.sw-pill').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === viewId);
    });

    if (viewId === 'overview') {
      overviewSection.classList.remove('hidden');
      studioSection.classList.add('hidden');
    } else {
      overviewSection.classList.add('hidden');
      studioSection.classList.remove('hidden');
      themeSubtitle.textContent = THEMES[viewId].subtitle;
    }
  }

  // Switcher pill clicks & keyboard shortcuts 0-5
  document.querySelectorAll('.sw-pill').forEach((btn) => {
    btn.addEventListener('click', () => setView(btn.dataset.view));
  });

  const VIEW_KEYS = ['overview', 'pocket-synth', 'risograph', 'bauhaus', 'kyoto', 'solar-prism'];
  window.addEventListener('keydown', (e) => {
    const idx = Number(e.key);
    if (!Number.isNaN(idx) && idx >= 0 && idx < VIEW_KEYS.length && e.target.tagName !== 'INPUT') {
      setView(VIEW_KEYS[idx]);
    }
  });

  // Stage pills
  document.querySelectorAll('.st-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.stage = btn.dataset.stage;
      document.querySelectorAll('.st-pill').forEach((b) => b.classList.toggle('active', b === btn));
      if (state.stage === 'cluster') {
        state.unspool = 0;
        unspoolSlider.value = '0';
        unspoolVal.textContent = '0%';
        canvasCallout.textContent = 'Stage 4 · Equal Δt on circle → dots cluster near top & bottom!';
      } else if (state.stage === 'construct') {
        state.unspool = 0.72;
        unspoolSlider.value = '72';
        unspoolVal.textContent = '72%';
        canvasCallout.textContent = 'Stage 5 · Strobe dots glide horizontally onto time axis → sine wave';
      } else if (state.stage === 'experiment') {
        state.unspool = 1;
        unspoolSlider.value = '100';
        unspoolVal.textContent = '100%';
        state.speed = 2;
        state.showGhost = true;
        syncSpeedButtons();
        canvasCallout.textContent = 'Stage 7 · 2× speed B packs 2 full cycles into 1× baseline period';
      }
    });
  });

  function syncSpeedButtons() {
    document.querySelectorAll('.speed-btn').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.speed) === state.speed);
    });
    btnGhost.classList.toggle('active', state.showGhost);
    dataSourceBadge.textContent = state.speed === 1 ? 'FITTED MODEL' : 'SIMULATED · 2×';
  }

  btnPlayPause.addEventListener('click', () => {
    state.isPlaying = !state.isPlaying;
    btnPlayPause.textContent = state.isPlaying ? 'Pause' : 'Play';
  });

  document.getElementById('btnAnimateUnspool').addEventListener('click', () => {
    state.animatingUnspool = true;
    state.unspoolStartMs = performance.now();
    state.unspool = 0;
  });

  unspoolSlider.addEventListener('input', (e) => {
    state.animatingUnspool = false;
    state.unspool = Number(e.target.value) / 100;
    unspoolVal.textContent = `${e.target.value}%`;
  });

  document.querySelectorAll('.speed-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.speed = Number(btn.dataset.speed);
      syncSpeedButtons();
    });
  });

  btnGhost.addEventListener('click', () => {
    state.showGhost = !state.showGhost;
    syncSpeedButtons();
  });

  function appendTutor(role, text) {
    const div = document.createElement('div');
    div.className = `msg ${role}`;
    div.textContent = text;
    tutorFeed.appendChild(div);
    tutorFeed.scrollTop = tutorFeed.scrollHeight;
  }

  document.querySelectorAll('.prompt-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const action = chip.dataset.action;
      if (action === 'cluster') {
        state.unspool = 0;
        unspoolSlider.value = '0';
        unspoolVal.textContent = '0%';
        appendTutor('tool', '✦ Gemini highlighted extrema clustering');
        appendTutor(
          'tutor',
          'Near the top and bottom, the ball moves mostly horizontally—so its height barely changes each Δt step!'
        );
      } else if (action === 'double') {
        state.speed = 2;
        state.unspool = 1;
        state.showGhost = true;
        unspoolSlider.value = '100';
        unspoolVal.textContent = '100%';
        syncSpeedButtons();
        appendTutor('tool', '✦ Gemini set speed → 2× & overlaid 1× ghost');
        appendTutor(
          'tutor',
          'Count how many full emerald cycles fit inside one dashed 1× baseline cycle. Did amplitude A change?'
        );
      } else if (action === 'unspool') {
        state.animatingUnspool = true;
        state.unspoolStartMs = performance.now();
        appendTutor('tool', '✦ Gemini animated unspool (0% → 100%)');
      }
    });
  });

  document.getElementById('btnVoiceDemo').addEventListener('click', () => {
    appendTutor('tool', '✦ Voice orb listening · gemini-4-live ready');
  });

  // ═══════════════════════════════════════════════════════════════════════
  // UNIFIED 60FPS PHYSICS & THEMED CANVAS RENDERER
  // ═══════════════════════════════════════════════════════════════════════
  function renderPhysicsCanvas(canvas, theme, tSec, unspool, speed, showGhost, compact) {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const tw = Math.round(rect.width * dpr);
    const th = Math.round(rect.height * dpr);
    if (canvas.width !== tw || canvas.height !== th) {
      canvas.width = tw;
      canvas.height = th;
    }

    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.scale(dpr, dpr);
    const w = rect.width;
    const h = rect.height;
    const pal = theme.canvas;

    // Background fill
    if (pal.bg === 'transparent') {
      ctx.clearRect(0, 0, w, h);
    } else {
      ctx.fillStyle = pal.bg;
      ctx.fillRect(0, 0, w, h);
    }

    // Subtle millimeter grid
    const gridStep = compact ? 22 : 34;
    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 1;
    for (let x = gridStep; x < w; x += gridStep) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = gridStep; y < h; y += gridStep) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    const padTop = compact ? 24 : 92;
    const padBot = compact ? 24 : 86;
    const midY = (padTop + (h - padBot)) / 2;
    const radius = Math.min((h - padTop - padBot) * 0.42, w * 0.145);
    const circleCx = compact ? w * 0.2 : Math.max(radius + 48, w * 0.21);
    const axisX = circleCx + radius + (compact ? 26 : 58);
    const graphLeft = axisX + (compact ? 14 : 24);
    const graphRight = w - (compact ? 18 : 34);
    const graphW = Math.max(60, graphRight - graphLeft);

    const baseOmega = (2 * Math.PI) / state.basePeriod;
    const omega = baseOmega * speed;
    const angle = omega * tSec;
    const bx = circleCx + radius * Math.cos(angle);
    const by = midY - radius * Math.sin(angle);

    // Horizontal midline guide
    ctx.save();
    ctx.strokeStyle = pal.axis;
    ctx.globalAlpha = 0.4;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(circleCx - radius - 10, midY);
    ctx.lineTo(graphRight, midY);
    ctx.stroke();
    ctx.restore();

    // Kyoto brass degree ticks around circular orbit
    if (pal.brassTicks) {
      ctx.save();
      ctx.strokeStyle = 'rgba(243, 182, 63, 0.45)';
      ctx.lineWidth = 1;
      for (let d = 0; d < 36; d++) {
        const a = (d / 36) * Math.PI * 2;
        const inner = d % 3 === 0 ? radius + 4 : radius + 2;
        const outer = d % 3 === 0 ? radius + 11 : radius + 7;
        ctx.beginPath();
        ctx.moveTo(circleCx + inner * Math.cos(a), midY - inner * Math.sin(a));
        ctx.lineTo(circleCx + outer * Math.cos(a), midY - outer * Math.sin(a));
        ctx.stroke();
      }
      ctx.restore();
    }

    // Orbit circle
    ctx.save();
    ctx.strokeStyle = pal.circle;
    ctx.lineWidth = compact ? 2 : 2.6;
    if (pal.glow) {
      ctx.shadowColor = pal.circle;
      ctx.shadowBlur = pal.chalk ? 10 : 12;
    }
    ctx.beginPath();
    ctx.arc(circleCx, midY, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Radius arm
    ctx.save();
    ctx.strokeStyle = pal.circle;
    ctx.lineWidth = compact ? 1.5 : 2;
    ctx.beginPath();
    ctx.moveTo(circleCx, midY);
    ctx.lineTo(bx, by);
    ctx.stroke();
    ctx.restore();

    // Vertical number line
    ctx.save();
    ctx.strokeStyle = pal.axis;
    ctx.lineWidth = compact ? 1.6 : 2.2;
    ctx.beginPath();
    ctx.moveTo(axisX, midY - radius - 14);
    ctx.lineTo(axisX, midY + radius + 14);
    ctx.stroke();
    ctx.restore();

    // Horizontal projection beam
    ctx.save();
    ctx.strokeStyle = pal.beam;
    ctx.lineWidth = compact ? 1.5 : 2.2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(axisX, by);
    ctx.stroke();
    ctx.restore();

    // Equal-time strobe dots (12 per base period)
    const dt = state.basePeriod / 12;
    const count = Math.floor(state.duration / dt);
    const easedUnspool = 1 - Math.pow(1 - unspool, 3);

    // 1× Ghost wave
    if (showGhost && unspool > 0.35) {
      ctx.save();
      ctx.strokeStyle = pal.ghost;
      ctx.lineWidth = compact ? 1.5 : 2.2;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      for (let i = 0; i <= 140; i++) {
        const ti = (i / 140) * state.duration;
        const gx = graphLeft + (ti / state.duration) * graphW;
        const gy = midY - radius * Math.sin(baseOmega * ti);
        if (i === 0) ctx.moveTo(gx, gy);
        else ctx.lineTo(gx, gy);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Active sine wave (reveals as unspool sweeps 0.35 -> 1.0)
    const curveReveal = Math.max(0, Math.min(1, (unspool - 0.32) / 0.68));
    if (curveReveal > 0.01) {
      ctx.save();
      ctx.strokeStyle = pal.wave;
      ctx.lineWidth = compact ? 2.4 : 3.4;
      if (pal.glow) {
        ctx.shadowColor = pal.wave;
        ctx.shadowBlur = pal.chalk ? 9 : 12;
      }
      ctx.beginPath();
      const maxSteps = Math.floor(160 * curveReveal);
      for (let i = 0; i <= maxSteps; i++) {
        const ti = (i / 160) * state.duration;
        const gx = graphLeft + (ti / state.duration) * graphW;
        const gy = midY - radius * Math.sin(omega * ti);
        if (i === 0) ctx.moveTo(gx, gy);
        else ctx.lineTo(gx, gy);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Strobe dots on circle, vertical axis, and unspooled onto graph
    for (let i = 0; i <= count; i++) {
      const ti = i * dt;
      const ai = omega * ti;
      const sx = circleCx + radius * Math.cos(ai);
      const sy = midY - radius * Math.sin(ai);

      // Circle + vertical axis dots (first cycle only so clean)
      if (ti < state.basePeriod / speed - 0.01) {
        ctx.fillStyle = pal.strobe;
        ctx.beginPath();
        ctx.arc(sx, sy, compact ? 2.4 : 3.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        ctx.arc(axisX, sy, compact ? 2.8 : 4, 0, Math.PI * 2);
        ctx.fill();
        if (pal.inkStrokeDots) {
          ctx.strokeStyle = '#111111';
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
      }

      // Unspooled strobe dot
      const targetX = graphLeft + (ti / state.duration) * graphW;
      const curX = axisX + (targetX - axisX) * easedUnspool;
      if (unspool > 0.03 && unspool < 0.98 && !compact) {
        ctx.strokeStyle = pal.grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(axisX, sy);
        ctx.lineTo(curX, sy);
        ctx.stroke();
      }
      ctx.fillStyle = pal.strobe;
      ctx.beginPath();
      ctx.arc(curX, sy, compact ? 2.5 : 4, 0, Math.PI * 2);
      ctx.fill();
      if (pal.inkStrokeDots) {
        ctx.strokeStyle = '#111111';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }

    // Active playhead dot on graph
    if (unspool > 0.35) {
      const px = graphLeft + (tSec / state.duration) * graphW;
      ctx.save();
      ctx.fillStyle = pal.wave;
      if (pal.glow) {
        ctx.shadowColor = pal.wave;
        ctx.shadowBlur = 14;
      }
      ctx.beginPath();
      ctx.arc(px, by, compact ? 4.2 : 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Active orbiting ball & vertical axis dot
    ctx.save();
    ctx.fillStyle = pal.ball;
    if (pal.glow) {
      ctx.shadowColor = pal.ball;
      ctx.shadowBlur = 14;
    }
    ctx.beginPath();
    ctx.arc(bx, by, compact ? 5 : 7.5, 0, Math.PI * 2);
    ctx.fill();
    if (pal.inkStrokeDots) {
      ctx.strokeStyle = '#111111';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    ctx.fillStyle = pal.strobe;
    ctx.beginPath();
    ctx.arc(axisX, by, compact ? 4.5 : 6.5, 0, Math.PI * 2);
    ctx.fill();
    if (pal.inkStrokeDots) {
      ctx.strokeStyle = '#111111';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }
    ctx.restore();

    ctx.restore();
  }

  let lastMs = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - lastMs) / 1000);
    lastMs = now;

    if (state.isPlaying) {
      state.t = (state.t + dt) % state.duration;
    }

    if (state.animatingUnspool) {
      const frac = Math.min(1, (now - state.unspoolStartMs) / 1800);
      state.unspool = 1 - Math.pow(1 - frac, 3);
      unspoolSlider.value = String(Math.round(state.unspool * 100));
      unspoolVal.textContent = `${Math.round(state.unspool * 100)}%`;
      if (frac >= 1) state.animatingUnspool = false;
    }

    if (state.view === 'overview') {
      miniCanvases.forEach(({ canvas, theme }) => {
        renderPhysicsCanvas(canvas, theme, state.t, 0.85, 1, true, true);
      });
    } else {
      const theme = THEMES[state.view];
      renderPhysicsCanvas(
        mainCanvas,
        theme,
        state.t,
        state.unspool,
        state.speed,
        state.showGhost,
        false
      );

      // Update HUD readouts
      const omega = ((2 * Math.PI) / state.basePeriod) * state.speed;
      const deg = Math.round(((omega * state.t * 180) / Math.PI));
      const period = state.basePeriod / state.speed;
      hudAngle.textContent = `${deg}°`;
      hudTime.textContent = `${state.t.toFixed(2)} s`;
      hudPeriod.textContent = `${period.toFixed(2)} s`;
      hudEquation.textContent = `y(t) = 10.0 · sin(${omega.toFixed(2)}t) + 0.0 cm`;
    }

    requestAnimationFrame(frame);
  }

  // Expose quick view switcher for headless verification
  window.__AESTHETIC_LAB__ = { setView, state };
  requestAnimationFrame(frame);
})();
