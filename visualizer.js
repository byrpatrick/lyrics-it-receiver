(() => {
  const MODES = [
    { id: "albumArt", label: "Album Art" },
    { id: "vinyl", label: "Spinning Vinyl" },
    { id: "waves", label: "Sporadic Waves" },
    { id: "barsAndWaves", label: "Bars & Waves" },
    { id: "galaxy", label: "Galaxy & Planet" },
    { id: "stickCrew", label: "2D Stick Crew" },
    { id: "cubes", label: "Morphing 3D Cubes" }
  ];

  const ANIMATED_CYCLE_IDS = ["vinyl", "waves", "barsAndWaves", "galaxy", "stickCrew", "cubes"];
  const MAX_CANVAS_WIDTH = 1280;
  const MAX_CANVAS_HEIGHT = 720;
  const AUTO_CYCLE_SECONDS = 25;

  function parseColor(input, fallback) {
    if (!input || typeof input !== "string") return fallback;
    const hex = input.trim();
    const mHex = /^#([0-9a-f]{6})$/i.exec(hex);
    if (mHex) {
      const n = parseInt(mHex[1], 16);
      return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
    }
    const mRgb = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(hex);
    if (mRgb) {
      return {
        r: Math.min(255, parseInt(mRgb[1], 10)),
        g: Math.min(255, parseInt(mRgb[2], 10)),
        b: Math.min(255, parseInt(mRgb[3], 10))
      };
    }
    return fallback;
  }

  function rgba(c, a) {
    return "rgba(" + c.r + "," + c.g + "," + c.b + "," + Math.max(0, Math.min(1, a)).toFixed(3) + ")";
  }

  function complementAccent(c) {
    return {
      r: Math.max(40, Math.min(255, Math.round(255 - c.r * 0.52))),
      g: Math.max(90, Math.min(255, Math.round(c.g * 0.55 + 115))),
      b: Math.max(110, Math.min(255, Math.round(255 - c.b * 0.22)))
    };
  }

  function hashString(str) {
    let h = 2166136261;
    const s = str || "lyrics-it";
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return Math.abs(h);
  }

  function createVisualizer(stageCanvas, bgCanvas, onModeChange) {
    let activeCanvas = stageCanvas;
    let ctx = activeCanvas.getContext("2d", { alpha: true });
    let width = MAX_CANVAS_WIDTH;
    let height = MAX_CANVAS_HEIGHT;

    let currentModeId = "barsAndWaves";
    let autoCycle = true;
    let lastCycleSwapSec = 0;
    let modeFade = 1;
    let smoothEnergy = 0.2;
    let smoothBass = 0.2;
    let lastFrameTime = performance.now();
    let trackSeed = 1.0;
    let vinylAngle = 0;
    let tonearmAngle = 0;
    let artworkImage = null;
    let isFullBleed = false;

    let theme = {
      isDark: true,
      bg: { r: 8, g: 9, b: 14 },
      accent: { r: 245, g: 166, b: 35 },
      accentAlt: complementAccent({ r: 245, g: 166, b: 35 }),
      primary: { r: 245, g: 242, b: 235 }
    };

    const BAR_COUNT = 52;
    const barHeights = new Float32Array(BAR_COUNT);
    const peakHeights = new Float32Array(BAR_COUNT);
    const peakVelocities = new Float32Array(BAR_COUNT);
    const waveSamples = new Float32Array(128);
    const freqBins = new Float32Array(BAR_COUNT);

    const stars = [];
    for (let i = 0; i < 150; i++) {
      stars.push({
        x: Math.random(),
        y: Math.random(),
        z: 0.2 + Math.random() * 0.9,
        size: 0.7 + Math.random() * 2.1,
        twinkle: Math.random() * Math.PI * 2,
        tint: i % 5 === 0 ? "accent" : i % 7 === 0 ? "alt" : "primary"
      });
    }

    let shootingStar = { active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0 };

    let analyser = null;
    let analyserFreq = null;
    let analyserTime = null;

    function findModeMeta(id) {
      if (id === "off") return { id: "off", label: "Off" };
      for (let i = 0; i < MODES.length; i++) {
        if (MODES[i].id === id) return MODES[i];
      }
      return MODES[3];
    }

    function syncCanvasSize(targetCanvas) {
      if (!targetCanvas) return;
      const rect = targetCanvas.getBoundingClientRect();
      const rawW = rect.width > 0 ? rect.width : MAX_CANVAS_WIDTH;
      const rawH = rect.height > 0 ? rect.height : MAX_CANVAS_HEIGHT;
      const aspect = rawW / Math.max(rawH, 1);
      let targetW = Math.min(Math.round(rawW), MAX_CANVAS_WIDTH);
      let targetH = Math.round(targetW / Math.max(aspect, 0.25));
      if (targetH > MAX_CANVAS_HEIGHT) {
        targetH = MAX_CANVAS_HEIGHT;
        targetW = Math.round(targetH * aspect);
      }
      width = Math.max(240, targetW);
      height = Math.max(160, targetH);
      if (targetCanvas.width !== width || targetCanvas.height !== height) {
        targetCanvas.width = width;
        targetCanvas.height = height;
      }
    }

    function setTargetMode(fullBleed) {
      isFullBleed = Boolean(fullBleed);
      const nextCanvas = isFullBleed && bgCanvas ? bgCanvas : stageCanvas;
      if (nextCanvas !== activeCanvas) {
        if (ctx) ctx.clearRect(0, 0, width, height);
        activeCanvas = nextCanvas;
        ctx = activeCanvas.getContext("2d", { alpha: true });
      }
      syncCanvasSize(activeCanvas);
    }

    window.addEventListener("resize", () => {
      syncCanvasSize(activeCanvas);
    });

    function notifyMode() {
      if (typeof onModeChange === "function") {
        onModeChange(findModeMeta(currentModeId), autoCycle);
      }
    }

    function setModeById(id, disableAuto) {
      if (id === "auto") {
        autoCycle = true;
        if (currentModeId === "off" || currentModeId === "albumArt") {
          currentModeId = "barsAndWaves";
        }
        lastCycleSwapSec = performance.now() / 1000;
        modeFade = 0;
        notifyMode();
        return;
      }
      if (id === "off") {
        currentModeId = "off";
        if (disableAuto) autoCycle = false;
        ctx.clearRect(0, 0, width, height);
        notifyMode();
        return;
      }
      const found = findModeMeta(id);
      currentModeId = found.id;
      modeFade = 0;
      if (disableAuto) autoCycle = false;
      ctx.clearRect(0, 0, width, height);
      notifyMode();
    }

    function setModeByIndex(idx, disableAuto) {
      if (idx < 0 || idx >= MODES.length) return;
      setModeById(MODES[idx].id, disableAuto);
    }

    function setTheme(themePayload) {
      if (!themePayload) return;
      const accent = parseColor(themePayload.accent, theme.accent);
      theme = {
        isDark: themePayload.isDark !== false,
        bg: parseColor(themePayload.background, theme.bg),
        accent: accent,
        accentAlt: complementAccent(accent),
        primary: parseColor(themePayload.primaryText, theme.primary)
      };
    }

    function setArtworkElement(imgEl) {
      artworkImage = imgEl;
    }

    function setTrackSeed(trackID) {
      const h = hashString(trackID);
      trackSeed = 0.85 + ((h % 1000) / 1000) * 0.45;
      if (autoCycle) {
        currentModeId = ANIMATED_CYCLE_IDS[h % ANIMATED_CYCLE_IDS.length];
        modeFade = 0;
        lastCycleSwapSec = performance.now() / 1000;
        ctx.clearRect(0, 0, width, height);
        notifyMode();
      }
    }

    function attachAnalyser(node) {
      analyser = node;
      if (node) {
        analyserFreq = new Uint8Array(node.frequencyBinCount);
        analyserTime = new Uint8Array(node.fftSize);
      } else {
        analyserFreq = null;
        analyserTime = null;
      }
    }

    function sampleAudioData(songTime, isPlaying) {
      if (analyser && analyserFreq && analyserTime) {
        analyser.getByteFrequencyData(analyserFreq);
        analyser.getByteTimeDomainData(analyserTime);

        let total = 0;
        let bassTotal = 0;
        const step = Math.max(1, Math.floor((analyserFreq.length * 0.72) / BAR_COUNT));
        for (let i = 0; i < BAR_COUNT; i++) {
          let sum = 0;
          for (let j = 0; j < step; j++) {
            sum += analyserFreq[Math.min(analyserFreq.length - 1, i * step + j)] / 255;
          }
          const v = sum / step;
          freqBins[i] = v;
          total += v;
          if (i < 8) bassTotal += v;
        }
        const waveStep = Math.max(1, Math.floor(analyserTime.length / waveSamples.length));
        for (let i = 0; i < waveSamples.length; i++) {
          waveSamples[i] = (analyserTime[Math.min(analyserTime.length - 1, i * waveStep)] - 128) / 128;
        }
        return { energy: total / BAR_COUNT, bass: bassTotal / 8 };
      }

      const tempo = 2.08 * trackSeed;
      const t = songTime;
      const activity = isPlaying ? 1.0 : 0.14;
      const beatPhase = (t * tempo) % 1;
      const kick = Math.pow(Math.max(0, 1 - beatPhase * 3.3), 2.1);
      const snarePhase = (t * tempo + 0.5) % 1;
      const snare = Math.pow(Math.max(0, 1 - snarePhase * 4.2), 2.5) * 0.78;
      const phrase = 0.64 + 0.36 * Math.sin(t * 0.31 * trackSeed + 0.7);
      const swell = 0.5 + 0.5 * Math.sin(t * 0.68 * trackSeed);

      let total = 0;
      let bassTotal = 0;
      for (let i = 0; i < BAR_COUNT; i++) {
        const norm = i / (BAR_COUNT - 1);
        const lowEnv = Math.exp(-norm * 4.0) * (0.44 + 0.56 * kick);
        const midEnv = Math.exp(-Math.pow((norm - 0.38) * 3.8, 2)) * (0.28 + 0.5 * snare + 0.24 * swell);
        const hiEnv = Math.exp(-Math.pow((norm - 0.76) * 4.2, 2)) * (0.22 + 0.4 * Math.abs(Math.sin(t * 5.6 + i * 0.72)));
        const jitter = 0.14 * Math.sin(t * 4.1 + i * 0.61) + 0.1 * Math.cos(t * 7.8 - i * 1.15);
        const val = Math.max(0.03, Math.min(1.0, (lowEnv + midEnv + hiEnv + jitter) * phrase * activity));
        freqBins[i] = val;
        total += val;
        if (i < 8) bassTotal += val;
      }

      for (let i = 0; i < waveSamples.length; i++) {
        const u = i / (waveSamples.length - 1);
        const env = Math.sin(u * Math.PI);
        const s1 = Math.sin(u * Math.PI * 6 + t * 5.6 * trackSeed) * (0.36 + 0.56 * kick);
        const s2 = Math.sin(u * Math.PI * 15 - t * 8.9) * (0.24 + 0.38 * snare);
        const s3 = Math.cos(u * Math.PI * 27 + t * 12.6) * (0.18 * swell);
        waveSamples[i] = (s1 + s2 + s3) * env * activity;
      }

      return { energy: total / BAR_COUNT, bass: bassTotal / 8 };
    }

    /* 1. ALBUM ART AMBIENT WASH (full-bleed fallback when center layout uses albumArt) */
    function drawAlbumArtAmbient(t) {
      ctx.clearRect(0, 0, width, height);
      const cx1 = width * (0.28 + 0.12 * Math.sin(t * 0.22));
      const cy1 = height * (0.42 + 0.1 * Math.cos(t * 0.18));
      const cx2 = width * (0.74 + 0.1 * Math.cos(t * 0.19));
      const cy2 = height * (0.58 + 0.12 * Math.sin(t * 0.24));
      const r = Math.max(width, height) * 0.55;

      const g1 = ctx.createRadialGradient(cx1, cy1, 10, cx1, cy1, r);
      g1.addColorStop(0, rgba(theme.accent, 0.28 + smoothBass * 0.1));
      g1.addColorStop(1, rgba(theme.accent, 0));
      ctx.fillStyle = g1;
      ctx.fillRect(0, 0, width, height);

      const g2 = ctx.createRadialGradient(cx2, cy2, 10, cx2, cy2, r * 0.9);
      g2.addColorStop(0, rgba(theme.accentAlt, 0.2 + smoothEnergy * 0.08));
      g2.addColorStop(1, rgba(theme.accentAlt, 0));
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, width, height);
    }

    /* 2. SPINNING VINYL (moving & spinning disc + album cover center label + tonearm) */
    function drawSpinningVinyl(t, dt, isPlaying) {
      ctx.clearRect(0, 0, width, height);
      if (isPlaying) {
        vinylAngle += dt * (1.25 + smoothEnergy * 0.35);
      }
      const targetArm = isPlaying ? 0.36 : 0.08;
      tonearmAngle += (targetArm - tonearmAngle) * Math.min(1, dt * 4.5);

      const wobbleX = isPlaying ? Math.sin(t * 1.4) * 5 : 0;
      const wobbleY = isPlaying ? Math.cos(t * 1.1) * 4 : 0;
      const cx = width * 0.48 + wobbleX;
      const cy = height * 0.5 + wobbleY;
      const radius = Math.min(width, height) * (isFullBleed ? 0.36 : 0.43) * (1 + smoothBass * 0.025);

      const halo = ctx.createRadialGradient(cx, cy, radius * 0.72, cx, cy, radius * 1.38);
      halo.addColorStop(0, rgba(theme.accent, 0.26 + smoothBass * 0.2));
      halo.addColorStop(1, rgba(theme.accent, 0));
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.38, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(vinylAngle);

      const discGrad = ctx.createRadialGradient(0, 0, radius * 0.22, 0, 0, radius);
      discGrad.addColorStop(0, "#1D1E24");
      discGrad.addColorStop(0.55, "#0B0C10");
      discGrad.addColorStop(0.85, "#15171F");
      discGrad.addColorStop(1, "#07080B");
      ctx.fillStyle = discGrad;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = "rgba(255,255,255,0.065)";
      ctx.lineWidth = 1;
      for (let g = 0.42; g <= 0.94; g += 0.048) {
        ctx.beginPath();
        ctx.arc(0, 0, radius * g, 0, Math.PI * 2);
        ctx.stroke();
      }

      const sheen = ctx.createConicGradient ? ctx.createConicGradient(0, 0, 0) : null;
      if (sheen) {
        sheen.addColorStop(0, "rgba(255,255,255,0.0)");
        sheen.addColorStop(0.12, "rgba(255,255,255,0.14)");
        sheen.addColorStop(0.24, "rgba(255,255,255,0.0)");
        sheen.addColorStop(0.5, "rgba(255,255,255,0.0)");
        sheen.addColorStop(0.62, "rgba(255,255,255,0.12)");
        sheen.addColorStop(0.74, "rgba(255,255,255,0.0)");
        sheen.addColorStop(1, "rgba(255,255,255,0.0)");
        ctx.fillStyle = sheen;
        ctx.beginPath();
        ctx.arc(0, 0, radius * 0.98, 0, Math.PI * 2);
        ctx.fill();
      }

      const labelR = radius * 0.36;
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, labelR, 0, Math.PI * 2);
      ctx.clip();

      if (artworkImage && artworkImage.complete && artworkImage.naturalWidth > 0) {
        ctx.drawImage(artworkImage, -labelR, -labelR, labelR * 2, labelR * 2);
      } else {
        const lbl = ctx.createLinearGradient(-labelR, -labelR, labelR, labelR);
        lbl.addColorStop(0, rgba(theme.accent, 0.95));
        lbl.addColorStop(0.6, rgba(theme.accentAlt, 0.85));
        lbl.addColorStop(1, "#181B26");
        ctx.fillStyle = lbl;
        ctx.fillRect(-labelR, -labelR, labelR * 2, labelR * 2);
      }
      ctx.restore();

      ctx.strokeStyle = rgba(theme.accent, 0.7);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, labelR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = "#0A0B0F";
      ctx.beginPath();
      ctx.arc(0, 0, radius * 0.055, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.45)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();

      const pivotX = cx + radius * 0.92;
      const pivotY = cy - radius * 0.72;
      ctx.save();
      ctx.translate(pivotX, pivotY);
      ctx.rotate(tonearmAngle);
      ctx.fillStyle = "#D4D7E0";
      ctx.beginPath();
      ctx.arc(0, 0, radius * 0.09, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#B8BDC9";
      ctx.lineWidth = Math.max(4, radius * 0.036);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-radius * 0.14, radius * 0.96);
      ctx.lineTo(-radius * 0.36, radius * 1.18);
      ctx.stroke();
      ctx.fillStyle = rgba(theme.accent, 0.95);
      ctx.fillRect(-radius * 0.42, radius * 1.14, radius * 0.14, radius * 0.09);
      ctx.restore();
    }

    /* 3. SPORADIC WAVES (denser multi-ribbon sporadic reactive waves) */
    function drawSporadicWaves(t) {
      ctx.fillStyle = rgba(theme.bg, theme.isDark ? 0.2 : 0.28);
      ctx.fillRect(0, 0, width, height);

      const alphaScale = theme.isDark ? 1.0 : 0.78;
      const ribbonCount = 7;
      for (let r = 0; r < ribbonCount; r++) {
        const normR = r / (ribbonCount - 1);
        const baseY = height * (0.28 + normR * 0.46);
        const amp = height * (0.09 + smoothBass * 0.16) * (0.65 + (r % 3) * 0.25);
        const freq = 3.2 + r * 1.75;
        const speed = (r % 2 === 0 ? 1 : -1) * (2.6 + r * 0.85) * trackSeed;
        const burst = 0.65 + 0.55 * Math.sin(t * (1.7 + r * 0.9) + r * 2.4);

        ctx.beginPath();
        for (let i = 0; i < waveSamples.length; i++) {
          const u = i / (waveSamples.length - 1);
          const x = u * width;
          const env = Math.pow(Math.sin(u * Math.PI), 0.75);
          const sporadic =
            Math.sin(u * Math.PI * freq + t * speed) * 0.55 +
            Math.cos(u * Math.PI * (freq * 2.3) - t * speed * 1.45 + r) * 0.35 +
            waveSamples[i] * 0.95;
          const y = baseY + sporadic * env * amp * burst;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }

        const color = r % 3 === 0 ? theme.accent : r % 3 === 1 ? theme.accentAlt : theme.primary;
        ctx.strokeStyle = rgba(color, (0.26 + (r % 2 === 0 ? 0.34 : 0.18)) * alphaScale);
        ctx.lineWidth = r === 3 ? 3.5 : 1.6 + (r % 3) * 0.7;
        ctx.lineCap = "round";
        ctx.stroke();
      }
    }

    /* 4. BARS & WAVES (WMP glowing spectrum + peak caps + twin waves) */
    function drawBarsAndWaves(t, dt) {
      ctx.clearRect(0, 0, width, height);
      const alphaScale = theme.isDark ? 1.0 : 0.76;
      const baseY = height * 0.92;
      const maxBarH = height * 0.56;
      const slotW = width / BAR_COUNT;
      const barW = Math.max(3, slotW * 0.62);

      for (let i = 0; i < BAR_COUNT; i++) {
        const target = freqBins[i] * maxBarH;
        barHeights[i] += (target - barHeights[i]) * Math.min(1, dt * 16);
        if (barHeights[i] > peakHeights[i]) {
          peakHeights[i] = barHeights[i];
          peakVelocities[i] = 0;
        } else {
          peakVelocities[i] += dt * 170;
          peakHeights[i] = Math.max(0, peakHeights[i] - peakVelocities[i] * dt);
        }

        const x = i * slotW + (slotW - barW) * 0.5;
        const h = Math.max(3, barHeights[i]);
        const y = baseY - h;

        const barGrad = ctx.createLinearGradient(x, baseY, x, y);
        barGrad.addColorStop(0, rgba(theme.accent, 0.25 * alphaScale));
        barGrad.addColorStop(0.55, rgba(theme.accent, 0.72 * alphaScale));
        barGrad.addColorStop(1, rgba(theme.accentAlt, 0.94 * alphaScale));
        ctx.fillStyle = barGrad;
        ctx.fillRect(x, y, barW, h);

        ctx.fillStyle = rgba(theme.primary, 0.85 * alphaScale);
        ctx.fillRect(x, baseY - peakHeights[i] - 4, barW, 3);
      }

      for (let layer = 0; layer < 3; layer++) {
        ctx.beginPath();
        const midY = height * (0.42 + layer * 0.1);
        const amp = height * (0.14 - layer * 0.025);
        for (let i = 0; i < waveSamples.length; i++) {
          const u = i / (waveSamples.length - 1);
          const x = u * width;
          const drift = Math.sin(u * 10 + t * (2.4 + layer) + layer * 2) * 0.25 * smoothEnergy;
          const y = midY + (waveSamples[i] + drift) * amp;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle =
          layer === 0
            ? rgba(theme.accent, 0.75 * alphaScale)
            : layer === 1
            ? rgba(theme.accentAlt, 0.62 * alphaScale)
            : rgba(theme.primary, 0.32 * alphaScale);
        ctx.lineWidth = layer === 0 ? 3 : 2;
        ctx.stroke();
      }
    }

    /* 5. GALAXY & PLANET (dense starfield + nebula + glowing ringed planet + shooting stars) */
    function drawGalaxyAndPlanet(t, dt, isPlaying) {
      ctx.clearRect(0, 0, width, height);
      const alphaScale = theme.isDark ? 1.0 : 0.72;

      const neb1 = ctx.createRadialGradient(
        width * (0.72 + Math.sin(t * 0.15) * 0.06),
        height * 0.34,
        10,
        width * 0.72,
        height * 0.34,
        width * 0.48
      );
      neb1.addColorStop(0, rgba(theme.accent, (0.2 + smoothBass * 0.14) * alphaScale));
      neb1.addColorStop(0.55, rgba(theme.accentAlt, 0.1 * alphaScale));
      neb1.addColorStop(1, rgba(theme.bg, 0));
      ctx.fillStyle = neb1;
      ctx.fillRect(0, 0, width, height);

      const speed = isPlaying ? 0.018 + smoothEnergy * 0.03 : 0.004;
      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        s.x -= dt * speed * s.z;
        if (s.x < -0.02) {
          s.x = 1.02;
          s.y = Math.random();
        }
        const tw = 0.45 + 0.55 * Math.sin(t * (2.2 + s.z * 3) + s.twinkle);
        const col = s.tint === "accent" ? theme.accent : s.tint === "alt" ? theme.accentAlt : theme.primary;
        ctx.fillStyle = rgba(col, tw * (0.35 + s.z * 0.6) * alphaScale);
        ctx.beginPath();
        ctx.arc(s.x * width, s.y * height, s.size * (0.8 + smoothBass * 0.35), 0, Math.PI * 2);
        ctx.fill();
      }

      if (!shootingStar.active && isPlaying && Math.random() < dt * 0.25) {
        shootingStar = {
          active: true,
          x: width * (0.55 + Math.random() * 0.4),
          y: height * (0.08 + Math.random() * 0.28),
          vx: -width * 0.55,
          vy: height * 0.22,
          life: 1.0
        };
      }
      if (shootingStar.active) {
        shootingStar.x += shootingStar.vx * dt;
        shootingStar.y += shootingStar.vy * dt;
        shootingStar.life -= dt * 1.4;
        if (shootingStar.life <= 0) {
          shootingStar.active = false;
        } else {
          ctx.strokeStyle = rgba(theme.primary, shootingStar.life * 0.8);
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(shootingStar.x, shootingStar.y);
          ctx.lineTo(shootingStar.x - shootingStar.vx * 0.08, shootingStar.y - shootingStar.vy * 0.08);
          ctx.stroke();
        }
      }

      const px = width * (isFullBleed ? 0.22 : 0.5);
      const py = height * (isFullBleed ? 0.28 : 0.5);
      const pr = Math.min(width, height) * (isFullBleed ? 0.11 : 0.22) * (1 + smoothBass * 0.05);
      const tilt = -0.34 + Math.sin(t * 0.35) * 0.05;

      ctx.save();
      ctx.translate(px, py);

      const pGlow = ctx.createRadialGradient(0, 0, pr * 0.6, 0, 0, pr * 2.2);
      pGlow.addColorStop(0, rgba(theme.accent, 0.24 * alphaScale));
      pGlow.addColorStop(1, rgba(theme.accent, 0));
      ctx.fillStyle = pGlow;
      ctx.beginPath();
      ctx.arc(0, 0, pr * 2.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.rotate(tilt);
      ctx.strokeStyle = rgba(theme.accentAlt, 0.52 * alphaScale);
      ctx.lineWidth = Math.max(4, pr * 0.13);
      ctx.beginPath();
      ctx.ellipse(0, 0, pr * 2.15, pr * 0.56, 0, Math.PI, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      const sphere = ctx.createRadialGradient(-pr * 0.35, -pr * 0.35, pr * 0.1, 0, 0, pr);
      sphere.addColorStop(0, rgba(theme.primary, 0.9));
      sphere.addColorStop(0.35, rgba(theme.accent, 0.88));
      sphere.addColorStop(0.85, rgba(theme.accentAlt, 0.55));
      sphere.addColorStop(1, "#0B0D14");
      ctx.fillStyle = sphere;
      ctx.beginPath();
      ctx.arc(0, 0, pr, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.rotate(tilt);
      ctx.strokeStyle = rgba(theme.accent, 0.76 * alphaScale);
      ctx.lineWidth = Math.max(4, pr * 0.13);
      ctx.beginPath();
      ctx.ellipse(0, 0, pr * 2.15, pr * 0.56, 0, 0, Math.PI);
      ctx.stroke();
      ctx.strokeStyle = rgba(theme.primary, 0.45 * alphaScale);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, pr * 1.85, pr * 0.44, 0, 0, Math.PI);
      ctx.stroke();
      ctx.restore();

      ctx.restore();
    }

    /* 6. 2D STICK CREW (3 dancing & playfully sparring monoline stick figures on soundwave horizon) */
    function drawStickFigure(cx, groundY, scale, phase, role) {
      const bounce = Math.abs(Math.sin(phase * 2)) * (10 + smoothBass * 22) * scale;
      const y = groundY - bounce;
      const headR = 11 * scale;
      const torsoLen = 34 * scale;
      const armLen = 26 * scale;
      const legLen = 32 * scale;

      const hipX = cx + Math.sin(phase) * 7 * scale;
      const hipY = y - legLen;
      const shoulderX = hipX + Math.sin(phase * 1.3) * 5 * scale;
      const shoulderY = hipY - torsoLen;
      const headX = shoulderX;
      const headY = shoulderY - headR - 4 * scale;

      let lArmAngle = -2.2 + Math.sin(phase * 2.1) * 0.85;
      let rArmAngle = -0.9 + Math.cos(phase * 2.1) * 0.85;
      let lLegAngle = 1.95 + Math.sin(phase * 2.0) * 0.45;
      let rLegAngle = 1.15 - Math.sin(phase * 2.0) * 0.45;

      if (role === "sparLeft") {
        const punch = Math.max(0, Math.sin(phase * 2.4));
        rArmAngle = -0.15 - punch * 0.35;
        lArmAngle = -2.35 + Math.sin(phase * 1.5) * 0.3;
        rLegAngle = 0.75 - punch * 0.55;
      } else if (role === "sparRight") {
        const kick = Math.max(0, Math.cos(phase * 2.4));
        lArmAngle = Math.PI + 0.15 + kick * 0.35;
        rArmAngle = -0.7 + Math.cos(phase * 1.5) * 0.3;
        lLegAngle = 2.35 + kick * 0.55;
      } else {
        lArmAngle = -2.45 + Math.sin(phase * 2.6) * 0.65;
        rArmAngle = -0.65 - Math.sin(phase * 2.6) * 0.65;
      }

      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      ctx.strokeStyle = rgba(theme.accent, 0.38);
      ctx.lineWidth = Math.max(6, 7.5 * scale);
      strokeStickBody(headX, headY, headR, shoulderX, shoulderY, hipX, hipY, armLen, legLen, lArmAngle, rArmAngle, lLegAngle, rLegAngle);

      ctx.strokeStyle = rgba(theme.primary, 0.96);
      ctx.lineWidth = Math.max(2.6, 3.2 * scale);
      strokeStickBody(headX, headY, headR, shoulderX, shoulderY, hipX, hipY, armLen, legLen, lArmAngle, rArmAngle, lLegAngle, rLegAngle);
      ctx.restore();
    }

    function strokeStickBody(headX, headY, headR, sx, sy, hx, hy, armLen, legLen, la, ra, ll, rl) {
      ctx.beginPath();
      ctx.arc(headX, headY, headR, 0, Math.PI * 2);
      ctx.moveTo(sx, sy);
      ctx.lineTo(hx, hy);

      const lElbowX = sx + Math.cos(la) * armLen * 0.58;
      const lElbowY = sy + Math.sin(la) * armLen * 0.58;
      ctx.moveTo(sx, sy);
      ctx.lineTo(lElbowX, lElbowY);
      ctx.lineTo(lElbowX + Math.cos(la - 0.55) * armLen * 0.55, lElbowY + Math.sin(la - 0.55) * armLen * 0.55);

      const rElbowX = sx + Math.cos(ra) * armLen * 0.58;
      const rElbowY = sy + Math.sin(ra) * armLen * 0.58;
      ctx.moveTo(sx, sy);
      ctx.lineTo(rElbowX, rElbowY);
      ctx.lineTo(rElbowX + Math.cos(ra + 0.55) * armLen * 0.55, rElbowY + Math.sin(ra + 0.55) * armLen * 0.55);

      const lKneeX = hx + Math.cos(ll) * legLen * 0.55;
      const lKneeY = hy + Math.sin(ll) * legLen * 0.55;
      ctx.moveTo(hx, hy);
      ctx.lineTo(lKneeX, lKneeY);
      ctx.lineTo(lKneeX + Math.cos(ll - 0.25) * legLen * 0.55, lKneeY + Math.sin(ll - 0.25) * legLen * 0.55);

      const rKneeX = hx + Math.cos(rl) * legLen * 0.55;
      const rKneeY = hy + Math.sin(rl) * legLen * 0.55;
      ctx.moveTo(hx, hy);
      ctx.lineTo(rKneeX, rKneeY);
      ctx.lineTo(rKneeX + Math.cos(rl + 0.25) * legLen * 0.55, rKneeY + Math.sin(rl + 0.25) * legLen * 0.55);
      ctx.stroke();
    }

    function drawStickCrew(t, isPlaying) {
      ctx.clearRect(0, 0, width, height);
      const groundY = height * 0.72;
      const alphaScale = theme.isDark ? 1.0 : 0.78;

      const barCount = 40;
      const slot = width / barCount;
      for (let i = 0; i < barCount; i++) {
        const h = freqBins[i % BAR_COUNT] * height * 0.36;
        ctx.fillStyle = rgba(i % 2 === 0 ? theme.accent : theme.accentAlt, 0.24 * alphaScale);
        ctx.fillRect(i * slot + slot * 0.2, groundY - h, Math.max(2, slot * 0.5), h);
      }

      for (let w = 0; w < 2; w++) {
        ctx.beginPath();
        for (let i = 0; i < waveSamples.length; i++) {
          const u = i / (waveSamples.length - 1);
          const x = u * width;
          const y = groundY + waveSamples[i] * height * (w === 0 ? 0.11 : 0.06) + Math.sin(u * 8 + t * (3 + w)) * 8;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = rgba(w === 0 ? theme.accent : theme.accentAlt, 0.8 * alphaScale);
        ctx.lineWidth = w === 0 ? 3 : 2;
        ctx.stroke();
      }

      const phase = isPlaying ? t * 2.4 * trackSeed : t * 0.35;
      const sparMode = Math.floor(t / 10) % 2 === 1;
      const scale = Math.min(width / 760, height / 340) * 1.15;
      const spread = Math.min(width * 0.19, 145 * scale);
      const midX = width * 0.5;

      if (sparMode) {
        drawStickFigure(midX - spread * 0.72, groundY, scale, phase, "sparLeft");
        drawStickFigure(midX + spread * 0.72, groundY, scale, phase + 0.4, "sparRight");
        drawStickFigure(midX, groundY - 6 * scale, scale * 0.9, phase + 1.1, "dance");
      } else {
        drawStickFigure(midX - spread, groundY, scale, phase, "dance");
        drawStickFigure(midX, groundY, scale * 1.08, phase + 0.9, "dance");
        drawStickFigure(midX + spread, groundY, scale, phase + 1.8, "dance");
      }
    }

    /* 7. MORPHING 3D CUBES (nested neon wireframe cubes spinning while shrinking & growing) */
    const CUBE_VERTS = [
      [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
      [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]
    ];
    const CUBE_EDGES = [
      [0, 1], [1, 2], [2, 3], [3, 0],
      [4, 5], [5, 6], [6, 7], [7, 4],
      [0, 4], [1, 5], [2, 6], [3, 7]
    ];

    function drawWireCube(cx, cy, size, rx, ry, rz, color, lineW, alpha) {
      const cosX = Math.cos(rx), sinX = Math.sin(rx);
      const cosY = Math.cos(ry), sinY = Math.sin(ry);
      const cosZ = Math.cos(rz), sinZ = Math.sin(rz);

      const projected = [];
      for (let i = 0; i < CUBE_VERTS.length; i++) {
        let x = CUBE_VERTS[i][0];
        let y = CUBE_VERTS[i][1];
        let z = CUBE_VERTS[i][2];

        const y1 = y * cosX - z * sinX;
        const z1 = y * sinX + z * cosX;
        const x2 = x * cosY + z1 * sinY;
        const z2 = -x * sinY + z1 * cosY;
        const x3 = x2 * cosZ - y1 * sinZ;
        const y3 = x2 * sinZ + y1 * cosZ;

        const perspective = 3.4 / (3.4 + z2 * 0.65);
        projected.push([cx + x3 * size * perspective, cy + y3 * size * perspective]);
      }

      ctx.strokeStyle = rgba(color, alpha);
      ctx.lineWidth = lineW;
      ctx.lineCap = "round";
      ctx.beginPath();
      for (let e = 0; e < CUBE_EDGES.length; e++) {
        const a = projected[CUBE_EDGES[e][0]];
        const b = projected[CUBE_EDGES[e][1]];
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
      }
      ctx.stroke();

      ctx.fillStyle = rgba(theme.primary, alpha * 0.9);
      for (let i = 0; i < projected.length; i++) {
        ctx.beginPath();
        ctx.arc(projected[i][0], projected[i][1], lineW * 1.05, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    function drawMorphingCubes(t) {
      ctx.fillStyle = rgba(theme.bg, theme.isDark ? 0.24 : 0.34);
      ctx.fillRect(0, 0, width, height);

      const cx = width * 0.5;
      const cy = height * 0.5;
      const base = Math.min(width, height) * (isFullBleed ? 0.23 : 0.28);
      const breatheOuter = 0.82 + 0.24 * Math.sin(t * 1.45) + smoothBass * 0.26;
      const breatheMid = 0.54 + 0.2 * Math.cos(t * 1.9 + 0.8) + smoothEnergy * 0.24;
      const breatheInner = 0.28 + 0.14 * Math.sin(t * 2.5 + 1.6) + smoothBass * 0.18;

      const glow = ctx.createRadialGradient(cx, cy, 8, cx, cy, base * 1.85);
      glow.addColorStop(0, rgba(theme.accent, 0.18 + smoothBass * 0.12));
      glow.addColorStop(0.55, rgba(theme.accentAlt, 0.08));
      glow.addColorStop(1, rgba(theme.bg, 0));
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);

      drawWireCube(cx, cy, base * breatheOuter, t * 0.55, t * 0.78, t * 0.22, theme.accent, 3.0, 0.88);
      drawWireCube(cx, cy, base * breatheMid, -t * 0.82, t * 0.64, -t * 0.45, theme.accentAlt, 2.5, 0.86);
      drawWireCube(cx, cy, base * breatheInner, t * 1.25, -t * 1.05, t * 0.72, theme.primary, 2.0, 0.8);
    }

    function render(songTime, isPlaying) {
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.004, (now - lastFrameTime) / 1000));
      lastFrameTime = now;

      syncCanvasSize(activeCanvas);

      if (currentModeId === "off") {
        ctx.clearRect(0, 0, width, height);
        return;
      }

      if (autoCycle && isPlaying) {
        const elapsed = now / 1000;
        if (lastCycleSwapSec === 0) {
          lastCycleSwapSec = elapsed;
        } else if (elapsed - lastCycleSwapSec >= AUTO_CYCLE_SECONDS) {
          lastCycleSwapSec = elapsed;
          const idx = ANIMATED_CYCLE_IDS.indexOf(currentModeId);
          currentModeId = ANIMATED_CYCLE_IDS[(idx + 1) % ANIMATED_CYCLE_IDS.length];
          modeFade = 0;
          ctx.clearRect(0, 0, width, height);
          notifyMode();
        }
      }

      const sampled = sampleAudioData(songTime, isPlaying);
      smoothEnergy += (sampled.energy - smoothEnergy) * Math.min(1, dt * 8);
      smoothBass += (sampled.bass - smoothBass) * Math.min(1, dt * 10);
      modeFade = Math.min(1, modeFade + dt * 1.6);

      ctx.save();
      ctx.globalAlpha = modeFade;
      if (currentModeId === "albumArt") {
        if (isFullBleed) drawAlbumArtAmbient(songTime);
        else ctx.clearRect(0, 0, width, height);
      } else if (currentModeId === "vinyl") {
        drawSpinningVinyl(songTime, dt, isPlaying);
      } else if (currentModeId === "waves") {
        drawSporadicWaves(songTime);
      } else if (currentModeId === "barsAndWaves") {
        drawBarsAndWaves(songTime, dt);
      } else if (currentModeId === "galaxy") {
        drawGalaxyAndPlanet(songTime, dt, isPlaying);
      } else if (currentModeId === "stickCrew") {
        drawStickCrew(songTime, isPlaying);
      } else if (currentModeId === "cubes") {
        drawMorphingCubes(songTime);
      }
      ctx.restore();
    }

    notifyMode();

    return {
      modes: MODES,
      render: render,
      setTheme: setTheme,
      setArtworkElement: setArtworkElement,
      setTargetMode: setTargetMode,
      setTrackSeed: setTrackSeed,
      setModeById: setModeById,
      setModeByIndex: setModeByIndex,
      attachAnalyser: attachAnalyser,
      getCurrentMode: function () {
        return findModeMeta(currentModeId);
      },
      isAutoCycle: function () {
        return autoCycle;
      }
    };
  }

  window.LyricsItVisualizer = {
    MODES: MODES,
    create: createVisualizer
  };
})();
