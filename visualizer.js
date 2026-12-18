(() => {
  const MODES = [
    { id: "bars", label: "Bars & Waves" },
    { id: "oscilloscope", label: "Oscilloscope" },
    { id: "alchemy", label: "Alchemy" },
    { id: "storm", label: "Rock Storm" }
  ];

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
    return "rgba(" + c.r + "," + c.g + "," + c.b + "," + a.toFixed(3) + ")";
  }

  function shiftColor(c, factor) {
    return {
      r: Math.max(0, Math.min(255, Math.round(c.r * factor + (factor > 1 ? 35 * (factor - 1) : 0)))),
      g: Math.max(0, Math.min(255, Math.round(c.g * factor + (factor > 1 ? 18 * (factor - 1) : 0)))),
      b: Math.max(0, Math.min(255, Math.round(c.b * factor + (factor > 1 ? 65 * (factor - 1) : 0))))
    };
  }

  function complementAccent(c) {
    return {
      r: Math.max(30, Math.min(255, Math.round(255 - c.r * 0.45))),
      g: Math.max(40, Math.min(255, Math.round(c.g * 0.65 + 75))),
      b: Math.max(60, Math.min(255, Math.round(255 - c.b * 0.3)))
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

  function createVisualizer(canvas, onModeChange) {
    const ctx = canvas.getContext("2d", { alpha: true });
    let width = MAX_CANVAS_WIDTH;
    let height = MAX_CANVAS_HEIGHT;

    let modeIndex = 0;
    let enabled = true;
    let autoCycle = true;
    let lastCycleSwapSec = 0;
    let modeFade = 1;
    let smoothEnergy = 0.15;
    let smoothBass = 0.15;
    let lastFrameTime = performance.now();
    let trackSeed = 1.0;

    let theme = {
      isDark: true,
      bg: { r: 7, g: 8, b: 11 },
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

    const sparks = [];
    for (let i = 0; i < 64; i++) {
      sparks.push({
        x: Math.random(),
        y: Math.random(),
        vx: (Math.random() - 0.5) * 0.08,
        vy: -(0.04 + Math.random() * 0.14),
        size: 1.2 + Math.random() * 2.8,
        life: Math.random()
      });
    }

    const shockwaves = [];
    let lastBeatBucket = -1;

    let analyser = null;
    let analyserFreq = null;
    let analyserTime = null;

    function resize() {
      const rect = canvas.getBoundingClientRect();
      const aspect = rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 16 / 9;
      let targetW = Math.min(Math.round(rect.width || MAX_CANVAS_WIDTH), MAX_CANVAS_WIDTH);
      let targetH = Math.round(targetW / aspect);
      if (targetH > MAX_CANVAS_HEIGHT) {
        targetH = MAX_CANVAS_HEIGHT;
        targetW = Math.round(targetH * aspect);
      }
      width = Math.max(320, targetW);
      height = Math.max(180, targetH);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
    }

    resize();
    window.addEventListener("resize", resize);

    function notifyMode() {
      if (typeof onModeChange === "function") {
        onModeChange(enabled ? MODES[modeIndex] : { id: "off", label: "Off" }, autoCycle);
      }
    }

    function setModeById(id, disableAuto) {
      if (id === "off") {
        enabled = false;
        if (disableAuto) autoCycle = false;
        ctx.clearRect(0, 0, width, height);
        notifyMode();
        return;
      }
      if (id === "auto") {
        enabled = true;
        autoCycle = true;
        notifyMode();
        return;
      }
      for (let i = 0; i < MODES.length; i++) {
        if (MODES[i].id === id) {
          enabled = true;
          modeIndex = i;
          modeFade = 0;
          if (disableAuto) autoCycle = false;
          ctx.clearRect(0, 0, width, height);
          notifyMode();
          return;
        }
      }
    }

    function setModeByIndex(idx, disableAuto) {
      if (idx < 0 || idx >= MODES.length) return;
      enabled = true;
      modeIndex = idx;
      modeFade = 0;
      if (disableAuto) autoCycle = false;
      ctx.clearRect(0, 0, width, height);
      notifyMode();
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

    function setTrackSeed(trackID) {
      const h = hashString(trackID);
      trackSeed = 0.85 + ((h % 1000) / 1000) * 0.45;
      if (autoCycle) {
        modeIndex = h % MODES.length;
        modeFade = 0;
        lastCycleSwapSec = 0;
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
        return {
          energy: total / BAR_COUNT,
          bass: bassTotal / 8
        };
      }

      const tempo = 2.05 * trackSeed;
      const t = songTime;
      const activity = isPlaying ? 1.0 : 0.16;
      const beatPhase = (t * tempo) % 1;
      const kick = Math.pow(Math.max(0, 1 - beatPhase * 3.4), 2.2);
      const snarePhase = ((t * tempo) + 0.5) % 1;
      const snare = Math.pow(Math.max(0, 1 - snarePhase * 4.5), 2.6) * 0.75;
      const phrase = 0.62 + 0.38 * Math.sin(t * 0.28 * trackSeed + 0.7);
      const swell = 0.5 + 0.5 * Math.sin(t * 0.65 * trackSeed);

      let total = 0;
      let bassTotal = 0;
      for (let i = 0; i < BAR_COUNT; i++) {
        const norm = i / (BAR_COUNT - 1);
        const lowEnv = Math.exp(-norm * 4.2) * (0.42 + 0.58 * kick);
        const midEnv = Math.exp(-Math.pow((norm - 0.38) * 4.0, 2)) * (0.28 + 0.48 * snare + 0.24 * swell);
        const hiEnv = Math.exp(-Math.pow((norm - 0.76) * 4.5, 2)) * (0.22 + 0.36 * Math.abs(Math.sin(t * 5.2 + i * 0.65)));
        const ripple = 0.12 * Math.sin(t * 3.8 + i * 0.55) + 0.08 * Math.cos(t * 7.1 - i * 0.9);
        const val = Math.max(0.03, Math.min(1.0, (lowEnv + midEnv + hiEnv + ripple) * phrase * activity));
        freqBins[i] = val;
        total += val;
        if (i < 8) bassTotal += val;
      }

      for (let i = 0; i < waveSamples.length; i++) {
        const u = i / (waveSamples.length - 1);
        const env = Math.sin(u * Math.PI);
        const s1 = Math.sin(u * Math.PI * 6 + t * 5.4 * trackSeed) * (0.35 + 0.55 * kick);
        const s2 = Math.sin(u * Math.PI * 14 - t * 8.2) * (0.2 + 0.35 * snare);
        const s3 = Math.cos(u * Math.PI * 24 + t * 11.5) * 0.14 * swell;
        waveSamples[i] = (s1 + s2 + s3) * env * activity;
      }

      return {
        energy: total / BAR_COUNT,
        bass: bassTotal / 8
      };
    }

    function drawBarsAndWaves(t, dt) {
      ctx.clearRect(0, 0, width, height);
      const alphaScale = theme.isDark ? 1.0 : 0.72;
      const baseY = height * 0.96;
      const maxBarH = height * 0.44;
      const slotW = width / BAR_COUNT;
      const barW = Math.max(4, slotW * 0.66);

      const glowGrad = ctx.createRadialGradient(
        width * 0.55,
        height * 0.92,
        height * 0.05,
        width * 0.55,
        height * 0.85,
        width * 0.55
      );
      glowGrad.addColorStop(0, rgba(theme.accent, (0.14 + smoothBass * 0.14) * alphaScale));
      glowGrad.addColorStop(1, rgba(theme.accent, 0));
      ctx.fillStyle = glowGrad;
      ctx.fillRect(0, 0, width, height);

      for (let i = 0; i < BAR_COUNT; i++) {
        const target = freqBins[i] * maxBarH;
        barHeights[i] += (target - barHeights[i]) * Math.min(1, dt * 16);
        if (barHeights[i] > peakHeights[i]) {
          peakHeights[i] = barHeights[i];
          peakVelocities[i] = 0;
        } else {
          peakVelocities[i] += dt * 150;
          peakHeights[i] = Math.max(0, peakHeights[i] - peakVelocities[i] * dt);
        }

        const x = i * slotW + (slotW - barW) * 0.5;
        const h = Math.max(3, barHeights[i]);
        const y = baseY - h;

        const barGrad = ctx.createLinearGradient(x, baseY, x, y);
        barGrad.addColorStop(0, rgba(theme.accent, 0.22 * alphaScale));
        barGrad.addColorStop(0.55, rgba(theme.accent, 0.58 * alphaScale));
        barGrad.addColorStop(1, rgba(theme.accentAlt, 0.88 * alphaScale));
        ctx.fillStyle = barGrad;
        ctx.fillRect(x, y, barW, h);

        const capY = baseY - peakHeights[i] - 4;
        ctx.fillStyle = rgba(theme.primary, 0.78 * alphaScale);
        ctx.fillRect(x, capY, barW, 3);
      }

      for (let layer = 0; layer < 2; layer++) {
        ctx.beginPath();
        const midY = height * (layer === 0 ? 0.64 : 0.71);
        const amp = height * (layer === 0 ? 0.14 : 0.09);
        for (let i = 0; i < waveSamples.length; i++) {
          const u = i / (waveSamples.length - 1);
          const x = u * width;
          const phaseShift = layer === 0 ? 0 : Math.sin(u * 9 + t * 2.4) * 0.25;
          const y = midY + (waveSamples[i] + phaseShift * smoothEnergy) * amp;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle =
          layer === 0
            ? rgba(theme.accent, 0.55 * alphaScale)
            : rgba(theme.accentAlt, 0.42 * alphaScale);
        ctx.lineWidth = layer === 0 ? 3 : 2;
        ctx.stroke();
      }
    }

    function drawOscilloscope(t) {
      ctx.fillStyle = rgba(theme.bg, theme.isDark ? 0.19 : 0.26);
      ctx.fillRect(0, 0, width, height);

      const alphaScale = theme.isDark ? 1.0 : 0.78;
      const centerY = height * 0.52;
      const amp = height * (0.24 + smoothBass * 0.12);

      ctx.strokeStyle = rgba(theme.primary, 0.06 * alphaScale);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, centerY);
      ctx.lineTo(width, centerY);
      ctx.stroke();

      const traces = [
        { color: theme.accentAlt, width: 6, alpha: 0.18, freq: 1.0, phase: 0.6, scale: 0.82 },
        { color: theme.accent, width: 8, alpha: 0.22, freq: 1.0, phase: 0.0, scale: 1.0 },
        { color: theme.primary, width: 2.2, alpha: 0.85, freq: 1.0, phase: 0.0, scale: 1.0 }
      ];

      for (let tr = 0; tr < traces.length; tr++) {
        const cfg = traces[tr];
        ctx.beginPath();
        for (let i = 0; i < waveSamples.length; i++) {
          const u = i / (waveSamples.length - 1);
          const x = u * width;
          const secondary = Math.sin(u * Math.PI * 5 + t * 3.1 + cfg.phase) * 0.18 * smoothEnergy;
          const y = centerY + (waveSamples[i] * cfg.scale + secondary) * amp;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = rgba(cfg.color, cfg.alpha * alphaScale);
        ctx.lineWidth = cfg.width;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.stroke();
      }

      const cx = width * 0.68;
      const cy = height * 0.5;
      const rx = Math.min(width, height) * (0.19 + smoothBass * 0.09);
      const ry = rx * 0.78;
      ctx.beginPath();
      for (let i = 0; i <= 90; i++) {
        const a = (i / 90) * Math.PI * 2;
        const w = waveSamples[i % waveSamples.length] * 0.32;
        const px = cx + Math.sin(a * 3 + t * 1.4) * rx * (1 + w);
        const py = cy + Math.cos(a * 2 - t * 1.1) * ry * (1 - w * 0.6);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = rgba(theme.accent, 0.34 * alphaScale);
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }

    function drawAlchemy(t) {
      ctx.fillStyle = rgba(theme.bg, theme.isDark ? 0.11 : 0.18);
      ctx.fillRect(0, 0, width, height);

      const alphaScale = theme.isDark ? 1.0 : 0.72;
      const cx = width * 0.64;
      const cy = height * 0.5;
      const baseRadius = Math.min(width, height) * (0.28 + smoothBass * 0.14);
      const petals = 6;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(t * 0.16);
      if (theme.isDark) {
        ctx.globalCompositeOperation = "lighter";
      }

      const aura = ctx.createRadialGradient(0, 0, baseRadius * 0.1, 0, 0, baseRadius * 1.55);
      aura.addColorStop(0, rgba(theme.accent, 0.16 * alphaScale));
      aura.addColorStop(0.55, rgba(theme.accentAlt, 0.09 * alphaScale));
      aura.addColorStop(1, rgba(theme.bg, 0));
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 0, baseRadius * 1.55, 0, Math.PI * 2);
      ctx.fill();

      for (let p = 0; p < petals; p++) {
        ctx.save();
        ctx.rotate((p / petals) * Math.PI * 2);
        const binA = freqBins[(p * 7) % BAR_COUNT];
        const binB = freqBins[(p * 7 + 14) % BAR_COUNT];

        const r1 = baseRadius * (0.55 + binA * 0.75);
        const r2 = baseRadius * (0.42 + binB * 0.85);
        const sway1 = Math.sin(t * 1.15 + p * 0.9) * baseRadius * 0.52;
        const sway2 = Math.cos(t * 0.88 - p * 1.2) * baseRadius * 0.48;

        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(
          r1 * 0.45,
          sway1,
          r1 * 0.95,
          -sway2,
          r2 * 1.15,
          Math.sin(t * 1.7 + p) * baseRadius * 0.25
        );
        ctx.strokeStyle =
          p % 2 === 0
            ? rgba(theme.accent, (0.32 + binA * 0.38) * alphaScale)
            : rgba(theme.accentAlt, (0.28 + binB * 0.36) * alphaScale);
        ctx.lineWidth = 2.5 + binA * 3.5;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(r2 * 0.92, Math.sin(t * 1.4 + p) * baseRadius * 0.18, 3 + binB * 6, 0, Math.PI * 2);
        ctx.fillStyle = rgba(theme.primary, (0.28 + binB * 0.42) * alphaScale);
        ctx.fill();
        ctx.restore();
      }

      ctx.restore();
    }

    function drawRockStorm(t, dt) {
      ctx.fillStyle = rgba(theme.bg, theme.isDark ? 0.22 : 0.3);
      ctx.fillRect(0, 0, width, height);

      const alphaScale = theme.isDark ? 1.0 : 0.76;
      const originX = width * 0.65;
      const originY = height * 0.52;

      const beatBucket = Math.floor(t * 2.05 * trackSeed);
      if (beatBucket !== lastBeatBucket && smoothBass > 0.36) {
        lastBeatBucket = beatBucket;
        shockwaves.push({ radius: 26, alpha: 0.65 + smoothBass * 0.3 });
        if (shockwaves.length > 6) shockwaves.shift();
      }

      for (let i = shockwaves.length - 1; i >= 0; i--) {
        const sw = shockwaves[i];
        sw.radius += dt * (260 + smoothBass * 340);
        sw.alpha -= dt * 0.68;
        if (sw.alpha <= 0.01) {
          shockwaves.splice(i, 1);
          continue;
        }
        ctx.beginPath();
        ctx.arc(originX, originY, sw.radius, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(theme.accent, sw.alpha * 0.55 * alphaScale);
        ctx.lineWidth = 2.5 + sw.alpha * 3;
        ctx.stroke();
      }

      const boltCount = smoothBass > 0.48 ? 3 : 2;
      for (let b = 0; b < boltCount; b++) {
        ctx.beginPath();
        const startY = height * (0.25 + b * 0.26);
        let x = 0;
        let y = startY;
        ctx.moveTo(x, y);
        const segs = 22;
        for (let s = 1; s <= segs; s++) {
          const u = s / segs;
          x = u * width;
          const jitter =
            Math.sin(t * 14 + s * 2.1 + b * 5) * (18 + smoothBass * 58) +
            waveSamples[(s * 5) % waveSamples.length] * 72;
          y = startY + jitter;
          ctx.lineTo(x, y);
        }
        ctx.strokeStyle =
          b === 0
            ? rgba(theme.accent, (0.36 + smoothBass * 0.42) * alphaScale)
            : rgba(theme.accentAlt, (0.28 + smoothEnergy * 0.36) * alphaScale);
        ctx.lineWidth = b === 0 ? 3.2 : 1.8;
        ctx.stroke();
      }

      const hotColor = shiftColor(theme.accent, 1.35);
      for (let i = 0; i < sparks.length; i++) {
        const sp = sparks[i];
        const speedBoost = 0.6 + smoothEnergy * 2.1;
        sp.x += sp.vx * dt * speedBoost;
        sp.y += sp.vy * dt * speedBoost;
        sp.life -= dt * 0.35;
        if (sp.y < -0.05 || sp.life <= 0 || sp.x < -0.05 || sp.x > 1.05) {
          sp.x = Math.random();
          sp.y = 1.02 + Math.random() * 0.08;
          sp.life = 0.55 + Math.random() * 0.45;
        }
        ctx.beginPath();
        ctx.arc(sp.x * width, sp.y * height, sp.size * (0.8 + smoothBass * 0.6), 0, Math.PI * 2);
        ctx.fillStyle = rgba(i % 3 === 0 ? theme.primary : hotColor, sp.life * 0.72 * alphaScale);
        ctx.fill();
      }
    }

    function render(songTime, isPlaying) {
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.004, (now - lastFrameTime) / 1000));
      lastFrameTime = now;

      if (!enabled) return;

      if (autoCycle && isPlaying) {
        const elapsed = now / 1000;
        if (lastCycleSwapSec === 0) {
          lastCycleSwapSec = elapsed;
        } else if (elapsed - lastCycleSwapSec >= AUTO_CYCLE_SECONDS) {
          lastCycleSwapSec = elapsed;
          modeIndex = (modeIndex + 1) % MODES.length;
          modeFade = 0;
          ctx.clearRect(0, 0, width, height);
          notifyMode();
        }
      }

      const sampled = sampleAudioData(songTime, isPlaying);
      smoothEnergy += (sampled.energy - smoothEnergy) * Math.min(1, dt * 8);
      smoothBass += (sampled.bass - smoothBass) * Math.min(1, dt * 10);
      modeFade = Math.min(1, modeFade + dt * 1.4);

      ctx.save();
      ctx.globalAlpha = modeFade;
      const active = MODES[modeIndex].id;
      if (active === "bars") {
        drawBarsAndWaves(songTime, dt);
      } else if (active === "oscilloscope") {
        drawOscilloscope(songTime);
      } else if (active === "alchemy") {
        drawAlchemy(songTime);
      } else {
        drawRockStorm(songTime, dt);
      }
      ctx.restore();
    }

    notifyMode();

    return {
      modes: MODES,
      render: render,
      setTheme: setTheme,
      setTrackSeed: setTrackSeed,
      setModeById: setModeById,
      setModeByIndex: setModeByIndex,
      attachAnalyser: attachAnalyser,
      getCurrentMode: function () {
        return enabled ? MODES[modeIndex] : { id: "off", label: "Off" };
      }
    };
  }

  window.LyricsItVisualizer = {
    MODES: MODES,
    create: createVisualizer
  };
})();
