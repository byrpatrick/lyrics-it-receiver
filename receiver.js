(() => {
  const KARAOKE_NAMESPACE = "urn:x-cast:com.lyricsit.karaoke";
  const MIN_LINE_DURATION = 0.25;
  const DEFAULT_FINAL_DURATION = 4.0;
  const WAVE_BAR_COUNT = 48;

  const LAYOUTS = ["split", "center", "cinema", "terminal"];
  const LYRICS_STYLES = ["karaoke", "wordBox", "sentenceBox", "typewriter", "liquidSweep"];
  const SURFACES = ["clean", "glass", "cyberpunk"];
  const DEMO_THEMES = [
    {
      name: "Midnight Amber",
      isDark: true,
      background: "#08090E",
      backgroundGradientEnd: "#111320",
      surface: "#141722",
      primaryText: "#F5F2EB",
      secondaryText: "#949AA8",
      accent: "#F5A623"
    },
    {
      name: "Crimson Noir",
      isDark: true,
      background: "#0D070A",
      backgroundGradientEnd: "#1B0D14",
      surface: "#1B1117",
      primaryText: "#FAF3F5",
      secondaryText: "#A9939B",
      accent: "#F43F5E"
    },
    {
      name: "Cyber Cyan",
      isDark: true,
      background: "#060A12",
      backgroundGradientEnd: "#0E1629",
      surface: "#111B2E",
      primaryText: "#EEF6FF",
      secondaryText: "#8BA2C0",
      accent: "#22D3EE"
    },
    {
      name: "Daylight Paper",
      isDark: false,
      background: "#F7F5F0",
      backgroundGradientEnd: "#EAE5DC",
      surface: "#FFFFFF",
      primaryText: "#16171C",
      secondaryText: "#626773",
      accent: "#D97706"
    }
  ];

  const els = {
    stage: document.getElementById("stage"),
    bgCanvas: document.getElementById("bg-canvas"),
    stageCanvas: document.getElementById("stage-canvas"),
    termTabActive: document.getElementById("term-tab-active"),
    termTabNext: document.getElementById("term-tab-next"),
    statusPill: document.getElementById("status-pill"),
    vizBadgeText: document.getElementById("viz-badge-text"),
    badgeDivider: document.getElementById("badge-divider"),
    langBadgeText: document.getElementById("lang-badge-text"),
    upNextCard: document.getElementById("up-next-card"),
    upNextArt: document.getElementById("up-next-art"),
    upNextArtFallback: document.getElementById("up-next-art-fallback"),
    upNextTitle: document.getElementById("up-next-title"),
    upNextSub: document.getElementById("up-next-sub"),
    termUpNext: document.getElementById("term-up-next"),
    termUpNextDur: document.getElementById("term-up-next-dur"),
    termUpNextArt: document.getElementById("term-up-next-art"),
    termUpNextArtFallback: document.getElementById("term-up-next-art-fallback"),
    termUpNextLine: document.getElementById("term-up-next-line"),
    artworkImg: document.getElementById("artwork-img"),
    artworkPlaceholder: document.getElementById("artwork-placeholder"),
    miniArtImg: document.getElementById("mini-art-img"),
    miniArtFallback: document.getElementById("mini-art-fallback"),
    trackArtistTop: document.getElementById("track-artist-top"),
    artist: document.getElementById("track-artist"),
    title: document.getElementById("track-title"),
    album: document.getElementById("track-album"),
    termArtist: document.getElementById("term-artist"),
    termTrack: document.getElementById("term-track"),
    termAlbum: document.getElementById("term-album"),
    termAlbumRow: document.getElementById("term-album-row"),
    lyricsPanel: document.getElementById("lyrics-panel"),
    lyricsViewport: document.getElementById("lyrics-viewport"),
    lyricsList: document.getElementById("lyrics-list"),
    hudPrev: document.getElementById("hud-prev"),
    hudPlay: document.getElementById("hud-play"),
    hudNext: document.getElementById("hud-next"),
    tmuxState: document.getElementById("tmux-state"),
    waveBar: document.getElementById("wave-bar"),
    classicFill: document.getElementById("classic-fill"),
    timeElapsed: document.getElementById("time-elapsed"),
    timeRemaining: document.getElementById("time-remaining"),
    demoDock: document.getElementById("demo-dock"),
    dockBarBtn: document.getElementById("dock-bar-btn"),
    dockThemeBtn: document.getElementById("dock-theme-btn"),
    dockPlay: document.getElementById("dock-play"),
    dockFileBtn: document.getElementById("dock-file-btn"),
    dockMicBtn: document.getElementById("dock-mic-btn"),
    dockFsBtn: document.getElementById("dock-fs-btn"),
    dockFileInput: document.getElementById("dock-file-input")
  };

  let state = null;
  let activeLineIndex = -1;
  let rowElements = [];
  let wavePills = [];
  let playerManager = null;
  let demoStartEpoch = null;
  let demoPaused = false;
  let demoPausedOffset = 0;
  let demoThemeIdx = 0;
  let demoAudioEl = null;
  let demoAudioCtx = null;
  let demoMicStream = null;
  let dockIdleTimer = null;

  let currentLayout = "cinema";
  let currentLyricsStyle = "liquidSweep";
  let currentSurface = "clean";
  let currentBarStyle = "wave";
  let currentLangBadge = null;
  let currentVizLabel = "Bars & Waves";
  let currentVizId = "barsAndWaves";
  let currentWaveKey = "";
  let visualizer = null;

  function escapeHTML(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function formatDuration(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
    const total = Math.floor(seconds);
    const min = Math.floor(total / 60);
    const sec = total % 60;
    return min + ":" + (sec < 10 ? "0" : "") + sec;
  }

  function formatBracketTimestamp(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return "[00:00]";
    const total = Math.floor(seconds);
    const min = Math.floor(total / 60);
    const sec = total % 60;
    return "[" + (min < 10 ? "0" : "") + min + ":" + (sec < 10 ? "0" : "") + sec + "]";
  }

  function syncVisualArtworkVisibility() {
    const showStaticArt = currentVizId === "albumArt" || currentVizId === "off";
    const hasImage = Boolean(state && state.artworkDataURI);
    if (showStaticArt) {
      els.stageCanvas.classList.add("hidden");
      if (hasImage) {
        els.artworkImg.classList.remove("hidden");
        els.artworkPlaceholder.classList.add("hidden");
      } else {
        els.artworkImg.classList.add("hidden");
        els.artworkPlaceholder.classList.remove("hidden");
      }
    } else {
      els.stageCanvas.classList.remove("hidden");
      els.artworkImg.classList.add("hidden");
      els.artworkPlaceholder.classList.add("hidden");
    }
  }

  function updateStatusPill() {
    const hasViz = currentVizLabel && currentVizLabel !== "Off";
    const hasLang = Boolean(currentLangBadge);
    if (!hasViz && !hasLang) {
      els.statusPill.classList.add("hidden");
      return;
    }
    els.statusPill.classList.remove("hidden");
    if (hasViz) {
      els.vizBadgeText.textContent = currentVizLabel;
      els.vizBadgeText.classList.remove("hidden");
    } else {
      els.vizBadgeText.classList.add("hidden");
    }
    if (hasLang) {
      els.langBadgeText.textContent = currentLangBadge;
      els.langBadgeText.classList.remove("hidden");
    } else {
      els.langBadgeText.classList.add("hidden");
    }
    if (hasViz && hasLang) {
      els.badgeDivider.classList.remove("hidden");
    } else {
      els.badgeDivider.classList.add("hidden");
    }
  }

  function syncDemoDockHighlights() {
    if (!els.demoDock) return;
    const layoutBtns = els.demoDock.querySelectorAll("[data-layout]");
    for (let i = 0; i < layoutBtns.length; i++) {
      layoutBtns[i].classList.toggle("active", layoutBtns[i].getAttribute("data-layout") === currentLayout);
    }
    const lyricsBtns = els.demoDock.querySelectorAll("[data-lyrics]");
    for (let i = 0; i < lyricsBtns.length; i++) {
      lyricsBtns[i].classList.toggle("active", lyricsBtns[i].getAttribute("data-lyrics") === currentLyricsStyle);
    }
    const surfBtns = els.demoDock.querySelectorAll("[data-surface]");
    for (let i = 0; i < surfBtns.length; i++) {
      surfBtns[i].classList.toggle("active", surfBtns[i].getAttribute("data-surface") === currentSurface);
    }
    const vizBtns = els.demoDock.querySelectorAll("[data-viz]");
    const activeVizKey = visualizer && visualizer.isAutoCycle() ? "auto" : currentVizId;
    for (let i = 0; i < vizBtns.length; i++) {
      vizBtns[i].classList.toggle("active", vizBtns[i].getAttribute("data-viz") === activeVizKey);
    }
    if (els.dockBarBtn) {
      els.dockBarBtn.textContent = "Bar: " + (currentBarStyle === "wave" ? "Wave" : "Classic");
    }
  }

  function applyLayout(layout) {
    const next = LAYOUTS.indexOf(layout) >= 0 ? layout : "cinema";
    currentLayout = next;
    for (let i = 0; i < LAYOUTS.length; i++) {
      els.stage.classList.remove("layout-" + LAYOUTS[i]);
    }
    els.stage.classList.add("layout-" + next);
    if (visualizer) {
      visualizer.setTargetMode(next === "center");
    }
    syncVisualArtworkVisibility();
    syncDemoDockHighlights();
    if (activeLineIndex >= 0) {
      requestAnimationFrame(() => centerActiveRow(activeLineIndex));
    }
  }

  function applyLyricsStyle(style) {
    const next = LYRICS_STYLES.indexOf(style) >= 0 ? style : "liquidSweep";
    currentLyricsStyle = next;
    for (let i = 0; i < LYRICS_STYLES.length; i++) {
      els.stage.classList.remove("lyrics-" + LYRICS_STYLES[i]);
    }
    els.stage.classList.add("lyrics-" + next);
    if (activeLineIndex >= 0 && rowElements[activeLineIndex]) {
      rowElements[activeLineIndex].primaryEl.textContent = rowElements[activeLineIndex].primaryText;
      rowElements[activeLineIndex].primaryEl.classList.remove("liquid-sweep-text");
    }
    syncDemoDockHighlights();
    if (activeLineIndex >= 0) {
      requestAnimationFrame(() => centerActiveRow(activeLineIndex));
    }
  }

  function applySurface(surface) {
    const next = SURFACES.indexOf(surface) >= 0 ? surface : "clean";
    currentSurface = next;
    for (let i = 0; i < SURFACES.length; i++) {
      els.stage.classList.remove("surface-" + SURFACES[i]);
    }
    els.stage.classList.add("surface-" + next);
    syncDemoDockHighlights();
  }

  function applyBarStyle(barStyle) {
    currentBarStyle = barStyle === "classic" ? "classic" : "wave";
    els.stage.classList.toggle("bar-classic", currentBarStyle === "classic");
    els.stage.classList.toggle("bar-wave", currentBarStyle !== "classic");
    syncDemoDockHighlights();
  }

  function buildWaveformBars(samples, trackID) {
    const key = (trackID || "default") + "|" + (Array.isArray(samples) ? samples.join(",") : "fallback");
    if (key === currentWaveKey && wavePills.length === WAVE_BAR_COUNT) return;
    currentWaveKey = key;

    els.waveBar.innerHTML = "";
    wavePills = [];

    let seed = 17;
    const s = trackID || "lyrics-it";
    for (let i = 0; i < s.length; i++) seed = (seed * 31 + s.charCodeAt(i)) % 997;

    for (let i = 0; i < WAVE_BAR_COUNT; i++) {
      let pct;
      if (Array.isArray(samples) && samples.length > 0) {
        const srcIdx = Math.min(samples.length - 1, Math.floor((i / WAVE_BAR_COUNT) * samples.length));
        const raw = Number(samples[srcIdx]);
        pct = Number.isFinite(raw) ? (raw <= 1.05 ? raw * 100 : raw) : 35;
      } else {
        const u = i / (WAVE_BAR_COUNT - 1);
        pct = 24 + 54 * Math.abs(Math.sin(u * 13 + seed * 0.1) * Math.cos(u * 5.2 + seed * 0.05));
      }
      const clamped = Math.max(16, Math.min(100, Math.round(pct)));
      const pill = document.createElement("span");
      pill.className = "wave-pill";
      pill.style.height = clamped + "%";
      els.waveBar.appendChild(pill);
      wavePills.push(pill);
    }
  }

  function updateProgressVisuals(current, duration) {
    const safeDur = Math.max(duration || 0, current, 0);
    const ratio = safeDur > 0 ? Math.min(Math.max(current / safeDur, 0), 1) : 0;
    els.classicFill.style.width = (ratio * 100).toFixed(2) + "%";
    els.timeElapsed.textContent = formatDuration(current);
    els.timeRemaining.textContent = "-" + formatDuration(Math.max(safeDur - current, 0));

    if (wavePills.length > 0) {
      const headIdx = Math.min(wavePills.length - 1, Math.floor(ratio * wavePills.length));
      for (let i = 0; i < wavePills.length; i++) {
        wavePills[i].classList.toggle("played", i < headIdx);
        wavePills[i].classList.toggle("head", i === headIdx && ratio > 0.002);
      }
    }
  }

  if (window.LyricsItVisualizer && els.stageCanvas) {
    visualizer = window.LyricsItVisualizer.create(els.stageCanvas, els.bgCanvas, (mode) => {
      currentVizId = mode ? mode.id : "off";
      currentVizLabel = mode ? mode.label : "Off";
      syncVisualArtworkVisibility();
      updateStatusPill();
      syncDemoDockHighlights();
    });
    visualizer.setArtworkElement(els.artworkImg);
  }

  function applyThemeAndTypography(payload) {
    const root = document.documentElement.style;
    if (payload.theme) {
      root.setProperty("--bg", payload.theme.background || "#08090E");
      root.setProperty("--bg-end", payload.theme.backgroundGradientEnd || "#111320");
      root.setProperty("--surface", payload.theme.surface || "#141722");
      root.setProperty("--primary-text", payload.theme.primaryText || "#F5F2EB");
      root.setProperty("--secondary-text", payload.theme.secondaryText || "#949AA8");
      root.setProperty("--accent", payload.theme.accent || "#F5A623");
      root.setProperty("--accent-contrast", payload.theme.isDark === false ? "#FFFFFF" : "#101116");
      root.setProperty(
        "--border-subtle",
        payload.theme.isDark === false ? "rgba(0, 0, 0, 0.12)" : "rgba(255, 255, 255, 0.13)"
      );
      if (visualizer) visualizer.setTheme(payload.theme);
    }

    const typo = payload.typography || {};
    const phoneSize = Number(typo.fontSize) || 26;
    const tvSize = Math.round(Math.min(Math.max(phoneSize * 1.66, 34), 62));
    root.setProperty("--lyric-size", tvSize + "px");
    root.setProperty("--lyric-transform", typo.allCaps ? "uppercase" : "none");

    switch (typo.fontStyle) {
      case "narrow":
        root.setProperty("--lyric-weight", "700");
        root.setProperty("--lyric-stretch", "condensed");
        break;
      case "wide":
        root.setProperty("--lyric-weight", "700");
        root.setProperty("--lyric-stretch", "expanded");
        break;
      case "black":
        root.setProperty("--lyric-weight", "900");
        root.setProperty("--lyric-stretch", "normal");
        break;
      default:
        root.setProperty("--lyric-weight", "700");
        root.setProperty("--lyric-stretch", "normal");
        break;
    }
  }

  function renderMetadataAndUpNext(payload) {
    const artist = payload.artist || "";
    const title = payload.title || "lyrics-it";
    const album = payload.album && payload.album.trim().length > 0 ? payload.album : "";

    els.trackArtistTop.textContent = artist || "LYRICS-IT";
    els.artist.textContent = artist;
    els.title.textContent = title;
    els.termArtist.textContent = artist || "Unknown Artist";
    els.termTrack.textContent = title;

    if (album) {
      els.album.textContent = album;
      els.album.classList.remove("hidden");
      els.termAlbum.textContent = album;
      els.termAlbumRow.classList.remove("hidden");
    } else {
      els.album.classList.add("hidden");
      els.termAlbumRow.classList.add("hidden");
    }

    els.termTabActive.textContent = "♫ " + (artist ? artist + " — " : "") + title + (album ? " [" + album + "]" : "");

    if (payload.artworkDataURI) {
      els.artworkImg.src = payload.artworkDataURI;
      els.miniArtImg.src = payload.artworkDataURI;
      els.miniArtImg.classList.remove("hidden");
      els.miniArtFallback.classList.add("hidden");
    } else {
      els.artworkImg.removeAttribute("src");
      els.miniArtImg.classList.add("hidden");
      els.miniArtFallback.classList.remove("hidden");
    }
    syncVisualArtworkVisibility();

    const next = payload.upNext;
    if (next && next.title) {
      const nextArtist = next.artist || "";
      const nextDur = next.duration ? formatDuration(next.duration) : "";
      els.upNextTitle.textContent = next.title;
      els.upNextSub.textContent = nextArtist + (nextArtist && nextDur ? " · " : "") + nextDur;
      if (next.artworkDataURI) {
        els.upNextArt.src = next.artworkDataURI;
        els.upNextArt.classList.remove("hidden");
        els.upNextArtFallback.classList.add("hidden");
        els.termUpNextArt.src = next.artworkDataURI;
        els.termUpNextArt.classList.remove("hidden");
        els.termUpNextArtFallback.classList.add("hidden");
      } else {
        els.upNextArt.classList.add("hidden");
        els.upNextArtFallback.classList.remove("hidden");
        els.termUpNextArt.classList.add("hidden");
        els.termUpNextArtFallback.classList.remove("hidden");
      }
      els.upNextCard.classList.remove("hidden");
      els.termUpNext.classList.remove("hidden");
      els.termUpNextDur.textContent = nextDur;
      els.termUpNextLine.textContent = next.title + (nextArtist ? " — " + nextArtist : "");
      els.termTabNext.textContent = "up next: " + next.title + (nextArtist ? " — " + nextArtist : "");
      els.termTabNext.classList.remove("hidden");
    } else {
      els.upNextCard.classList.add("hidden");
      els.termUpNext.classList.add("hidden");
      els.termTabNext.classList.add("hidden");
    }

    currentLangBadge = payload.translationLanguageBadge || null;
    updateStatusPill();
    buildWaveformBars(payload.waveformBars, payload.trackID);
  }

  function hasValidTranslation(payload, expectedCount) {
    return (
      payload.translationDisplayMode &&
      payload.translationDisplayMode !== "originalOnly" &&
      !payload.isSameLanguageTranslation &&
      Array.isArray(payload.translatedLines) &&
      payload.translatedLines.length === expectedCount
    );
  }

  function rebuildLyricsDOM(payload) {
    els.lyricsList.innerHTML = "";
    rowElements = [];
    activeLineIndex = -1;

    const isSynced = payload.lyricsMode === "synced" && Array.isArray(payload.syncedLines) && payload.syncedLines.length > 0;
    const isPlain = payload.lyricsMode === "plain" && Array.isArray(payload.plainLines) && payload.plainLines.length > 0;

    if (!isSynced && !isPlain) {
      els.stage.classList.add("mode-no-lyrics");
      els.lyricsPanel.classList.add("hidden");
      return;
    }

    els.stage.classList.remove("mode-no-lyrics");
    els.lyricsPanel.classList.remove("hidden");

    const lines = isSynced ? payload.syncedLines : payload.plainLines.map((text) => ({ timestamp: 0, text: text }));
    const validTrans = hasValidTranslation(payload, lines.length);

    lines.forEach((line, index) => {
      const row = document.createElement("div");
      row.className = "lyric-row";
      if (!isSynced) row.classList.add("active");

      const inner = document.createElement("div");
      inner.className = "lyric-line-inner";

      const tsEl = document.createElement("span");
      tsEl.className = "lyric-ts";
      tsEl.textContent = formatBracketTimestamp(line.timestamp);
      inner.appendChild(tsEl);

      const translated = validTrans ? payload.translatedLines[index] : null;
      const primaryText =
        payload.translationDisplayMode === "translationOnly" && translated
          ? translated
          : line.text || "···";

      const primaryEl = document.createElement("div");
      primaryEl.className = "lyric-primary";
      primaryEl.textContent = primaryText;
      inner.appendChild(primaryEl);
      row.appendChild(inner);

      if (payload.translationDisplayMode === "both" && translated && translated.trim().length > 0) {
        const subEl = document.createElement("div");
        subEl.className = "lyric-subtitle";
        subEl.textContent = translated;
        row.appendChild(subEl);
      }

      els.lyricsList.appendChild(row);
      rowElements.push({ row: row, primaryEl: primaryEl, line: line, translated: translated, primaryText: primaryText });
    });

    els.lyricsList.style.transform = "translateY(0px)";
  }

  function findActiveIndex(lines, effectiveTime) {
    if (!lines.length || effectiveTime < lines[0].timestamp) return -1;
    let low = 0;
    let high = lines.length - 1;
    let best = 0;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (lines[mid].timestamp <= effectiveTime) {
        best = mid;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    return best;
  }

  function lineBounds(payload, index) {
    const lines = payload.syncedLines;
    const line = lines[index];
    const nextTimestamp = index + 1 < lines.length ? lines[index + 1].timestamp : null;
    const duration = payload.duration || 0;
    const end =
      nextTimestamp !== null && nextTimestamp > line.timestamp
        ? Math.max(line.timestamp + MIN_LINE_DURATION, nextTimestamp)
        : line.timestamp + Math.max(Math.min(Math.max(duration - line.timestamp, 0), DEFAULT_FINAL_DURATION) || DEFAULT_FINAL_DURATION, MIN_LINE_DURATION);
    return { start: line.timestamp, end: end };
  }

  function computeWordSegments(payload, index, effectiveTime) {
    const item = rowElements[index];
    const line = payload.syncedLines[index];
    const bounds = lineBounds(payload, index);

    const useExact =
      payload.translationDisplayMode !== "translationOnly" &&
      Array.isArray(line.wordTimings) &&
      line.wordTimings.length > 0;

    if (useExact) {
      return line.wordTimings.map((wt, idx) => {
        const nextBound =
          wt.endTime && wt.endTime > wt.startTime
            ? wt.endTime
            : idx + 1 < line.wordTimings.length && line.wordTimings[idx + 1].startTime > wt.startTime
            ? line.wordTimings[idx + 1].startTime
            : Math.max(bounds.end, wt.startTime + 0.05);
        const span = Math.max(nextBound - wt.startTime, 0.05);
        const progress = Math.min(Math.max((effectiveTime - wt.startTime) / span, 0), 1);
        return { text: wt.text, progress: progress };
      });
    }

    const words = item.primaryText.split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const totalDur = Math.max(bounds.end - bounds.start, MIN_LINE_DURATION);
    const weights = words.map((w) => Math.max(w.length, 1));
    const totalWeight = weights.reduce((a, b) => a + b, 0);
    let acc = 0;
    return words.map((word, idx) => {
      const wStart = bounds.start + totalDur * (acc / totalWeight);
      const wEnd = bounds.start + totalDur * ((acc + weights[idx]) / totalWeight);
      acc += weights[idx];
      const progress = Math.min(Math.max((effectiveTime - wStart) / Math.max(wEnd - wStart, 0.01), 0), 1);
      return { text: word, progress: progress };
    });
  }

  function renderActiveLineEffect(payload, index, effectiveTime) {
    const item = rowElements[index];
    if (!item) return;

    const bounds = lineBounds(payload, index);
    const lineSpan = Math.max(bounds.end - bounds.start, MIN_LINE_DURATION);
    const lineProgress = Math.min(Math.max((effectiveTime - bounds.start) / lineSpan, 0), 1);

    if (currentLayout === "terminal" && currentLyricsStyle !== "sentenceBox" && currentLyricsStyle !== "wordBox") {
      const text = item.primaryText;
      const splitAt = Math.max(1, Math.min(text.length, Math.round(text.length * lineProgress)));
      item.primaryEl.classList.remove("liquid-sweep-text");
      item.primaryEl.innerHTML =
        escapeHTML(text.slice(0, splitAt)) +
        '<span class="terminal-block-cursor"></span>' +
        '<span style="opacity:0.55">' + escapeHTML(text.slice(splitAt)) + "</span>";
      return;
    }

    if (currentLyricsStyle === "sentenceBox") {
      item.primaryEl.classList.remove("liquid-sweep-text");
      if (item.primaryEl.textContent !== item.primaryText) {
        item.primaryEl.textContent = item.primaryText;
      }
      return;
    }

    if (currentLyricsStyle === "typewriter") {
      const text = item.primaryText;
      const chars = Math.max(1, Math.min(text.length, Math.ceil(text.length * Math.min(1, lineProgress * 1.15))));
      item.primaryEl.classList.remove("liquid-sweep-text");
      item.primaryEl.innerHTML = escapeHTML(text.slice(0, chars)) + '<span class="typewriter-cursor"></span>';
      return;
    }

    if (currentLyricsStyle === "liquidSweep") {
      item.primaryEl.classList.add("liquid-sweep-text");
      item.primaryEl.style.setProperty("--sweep-pct", Math.round(lineProgress * 100) + "%");
      if (item.primaryEl.textContent !== item.primaryText) {
        item.primaryEl.textContent = item.primaryText;
      }
      return;
    }

    item.primaryEl.classList.remove("liquid-sweep-text");
    const segments = computeWordSegments(payload, index, effectiveTime);
    if (!segments.length) return;

    if (currentLyricsStyle === "wordBox") {
      let activeWordIdx = 0;
      for (let i = 0; i < segments.length; i++) {
        if (segments[i].progress > 0.01) activeWordIdx = i;
      }
      item.primaryEl.innerHTML = segments
        .map((seg, idx) => {
          const safe = escapeHTML(seg.text);
          if (idx === activeWordIdx) return '<span class="word-box-pill">' + safe + "</span>";
          const opacity = idx < activeWordIdx ? "1" : "0.52";
          return '<span style="opacity:' + opacity + '">' + safe + "</span>";
        })
        .join(" ");
      return;
    }

    const useWords = !payload.typography || payload.typography.wordByWordHighlight !== false;
    if (!useWords) {
      if (item.primaryEl.textContent !== item.primaryText) {
        item.primaryEl.textContent = item.primaryText;
      }
      return;
    }

    item.primaryEl.innerHTML = segments
      .map((seg) => {
        let style = "opacity:0.42";
        if (seg.progress >= 1) style = "color:var(--accent);opacity:1";
        else if (seg.progress > 0.01) style = "color:var(--primary-text);opacity:1";
        return '<span style="' + style + '">' + escapeHTML(seg.text) + "</span>";
      })
      .join(" ");
  }

  function centerActiveRow(index) {
    if (index < 0 || !rowElements[index]) return;
    const viewportHeight = els.lyricsViewport.clientHeight;
    const row = rowElements[index].row;
    const anchorFactor = currentLayout === "cinema" ? 0.36 : 0.44;
    const targetOffset = row.offsetTop - viewportHeight * anchorFactor + row.offsetHeight * 0.5;
    els.lyricsList.style.transform = "translateY(" + (-Math.max(0, targetOffset)) + "px)";
  }

  function getCurrentPlaybackTime() {
    if (demoAudioEl) {
      return Number.isFinite(demoAudioEl.currentTime) ? demoAudioEl.currentTime : 0;
    }
    if (demoStartEpoch !== null) {
      const elapsed = demoPaused
        ? demoPausedOffset
        : (performance.now() - demoStartEpoch) / 1000;
      const dur = (state && state.duration) || 30;
      return elapsed % dur;
    }
    if (!playerManager) return 0;
    const t = playerManager.getCurrentTimeSec();
    return Number.isFinite(t) && t >= 0 ? t : 0;
  }

  function getPlaybackState() {
    if (demoAudioEl) {
      return { isPlaying: !demoAudioEl.paused, isPaused: demoAudioEl.paused };
    }
    if (demoStartEpoch !== null) {
      return { isPlaying: !demoPaused, isPaused: demoPaused };
    }
    if (!playerManager) {
      const payloadPaused = Boolean(state && state.isPaused);
      return { isPlaying: false, isPaused: payloadPaused };
    }
    const ps = playerManager.getPlayerState();
    const isPaused = ps === "PAUSED" || Boolean(state && state.isPaused && ps !== "PLAYING");
    const isPlaying = ps === "PLAYING" || ps === "BUFFERING";
    return { isPlaying: isPlaying, isPaused: isPaused };
  }

  function syncPauseHUD(isPaused) {
    els.stage.classList.toggle("is-paused", isPaused);
    if (els.hudPlay) els.hudPlay.textContent = isPaused ? "▶" : "❚❚";
    if (els.tmuxState) els.tmuxState.textContent = isPaused ? "PAUSED" : "PLAYING";
    if (els.dockPlay) els.dockPlay.textContent = isPaused ? "Play" : "Pause";
  }

  function tick() {
    const current = getCurrentPlaybackTime();
    const pb = getPlaybackState();
    syncPauseHUD(pb.isPaused);

    if (visualizer) {
      visualizer.render(pb.isPlaying || demoStartEpoch !== null ? current : performance.now() / 1000, pb.isPlaying);
    }

    if (state) {
      updateProgressVisuals(current, state.duration);

      if (state.lyricsMode === "synced" && rowElements.length > 0) {
        const effectiveTime = current + (state.effectiveOffsetSeconds || 0);
        const nextIndex = findActiveIndex(state.syncedLines, effectiveTime);

        if (nextIndex !== activeLineIndex) {
          if (activeLineIndex >= 0 && rowElements[activeLineIndex]) {
            rowElements[activeLineIndex].primaryEl.textContent = rowElements[activeLineIndex].primaryText;
            rowElements[activeLineIndex].primaryEl.classList.remove("liquid-sweep-text");
          }
          activeLineIndex = nextIndex;
          rowElements.forEach((item, idx) => {
            item.row.classList.toggle("active", idx === activeLineIndex);
            item.row.classList.toggle("past", activeLineIndex >= 0 && idx < activeLineIndex);
          });
          centerActiveRow(activeLineIndex);
        }

        if (activeLineIndex >= 0 && rowElements[activeLineIndex]) {
          renderActiveLineEffect(state, activeLineIndex, effectiveTime);
        }
      }
    }
    requestAnimationFrame(tick);
  }

  function applyPayload(payload) {
    const needsDOMRebuild =
      !state ||
      state.trackID !== payload.trackID ||
      state.lyricsMode !== payload.lyricsMode ||
      state.translationDisplayMode !== payload.translationDisplayMode ||
      state.isSameLanguageTranslation !== payload.isSameLanguageTranslation ||
      JSON.stringify(state.syncedLines) !== JSON.stringify(payload.syncedLines) ||
      JSON.stringify(state.plainLines) !== JSON.stringify(payload.plainLines) ||
      JSON.stringify(state.translatedLines) !== JSON.stringify(payload.translatedLines);

    const prevTrackID = state ? state.trackID : null;
    const prevFontSize = state && state.typography ? state.typography.fontSize : 0;

    state = payload;
    applyThemeAndTypography(payload);

    if (payload.tvStudio) {
      if (payload.tvStudio.layout) applyLayout(payload.tvStudio.layout);
      if (payload.tvStudio.lyricsStyle) applyLyricsStyle(payload.tvStudio.lyricsStyle);
      if (payload.tvStudio.surfaceStyle) applySurface(payload.tvStudio.surfaceStyle);
      if (payload.tvStudio.progressBarStyle) applyBarStyle(payload.tvStudio.progressBarStyle);
      if (visualizer && payload.tvStudio.visualMode) {
        visualizer.setModeById(payload.tvStudio.visualMode, payload.tvStudio.visualMode !== "auto");
      }
    }

    if (visualizer && payload.trackID && payload.trackID !== prevTrackID) {
      visualizer.setTrackSeed(payload.trackID);
    }

    renderMetadataAndUpNext(payload);

    if (needsDOMRebuild) {
      rebuildLyricsDOM(payload);
    } else if (payload.typography && payload.typography.fontSize !== prevFontSize && activeLineIndex >= 0) {
      requestAnimationFrame(() => centerActiveRow(activeLineIndex));
    }
  }

  function bumpDemoDock() {
    if (!els.demoDock) return;
    els.demoDock.classList.remove("dock-idle");
    els.stage.classList.add("hud-visible");
    if (dockIdleTimer) clearTimeout(dockIdleTimer);
    dockIdleTimer = setTimeout(() => {
      if (els.demoDock) els.demoDock.classList.add("dock-idle");
      els.stage.classList.remove("hud-visible");
    }, 5000);
  }

  function toggleDemoPlayback() {
    if (demoAudioEl) {
      if (demoAudioEl.paused) demoAudioEl.play();
      else demoAudioEl.pause();
      return;
    }
    if (!demoPaused) {
      demoPausedOffset = (performance.now() - demoStartEpoch) / 1000;
      demoPaused = true;
    } else {
      demoStartEpoch = performance.now() - demoPausedOffset * 1000;
      demoPaused = false;
    }
  }

  function seekDemoBy(deltaSeconds) {
    if (demoAudioEl) {
      demoAudioEl.currentTime = Math.max(0, Math.min(demoAudioEl.duration || 220, demoAudioEl.currentTime + deltaSeconds));
      return;
    }
    const nowSec = getCurrentPlaybackTime();
    const target = Math.max(0, nowSec + deltaSeconds);
    if (demoPaused) demoPausedOffset = target;
    else demoStartEpoch = performance.now() - target * 1000;
  }

  function setupDemoControls() {
    if (!els.demoDock) return;
    els.demoDock.classList.remove("hidden");
    bumpDemoDock();

    window.addEventListener("mousemove", bumpDemoDock);
    window.addEventListener("keydown", (e) => {
      bumpDemoDock();
      if (e.key >= "1" && e.key <= "7" && visualizer) {
        visualizer.setModeByIndex(parseInt(e.key, 10) - 1, true);
      } else if (e.key === "0" && visualizer) {
        visualizer.setModeById("off", true);
      } else if (e.key === "l" || e.key === "L") {
        applyLayout(LAYOUTS[(LAYOUTS.indexOf(currentLayout) + 1) % LAYOUTS.length]);
      } else if (e.code === "Space") {
        e.preventDefault();
        toggleDemoPlayback();
      } else if (e.key === "ArrowRight") {
        seekDemoBy(5);
      } else if (e.key === "ArrowLeft") {
        seekDemoBy(-5);
      } else if (e.key === "f" || e.key === "F") {
        if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
        else document.exitFullscreen().catch(() => {});
      }
    });

    const layoutBtns = els.demoDock.querySelectorAll("[data-layout]");
    for (let i = 0; i < layoutBtns.length; i++) {
      layoutBtns[i].addEventListener("click", (ev) => applyLayout(ev.currentTarget.getAttribute("data-layout")));
    }

    const lyricsBtns = els.demoDock.querySelectorAll("[data-lyrics]");
    for (let i = 0; i < lyricsBtns.length; i++) {
      lyricsBtns[i].addEventListener("click", (ev) => applyLyricsStyle(ev.currentTarget.getAttribute("data-lyrics")));
    }

    const surfBtns = els.demoDock.querySelectorAll("[data-surface]");
    for (let i = 0; i < surfBtns.length; i++) {
      surfBtns[i].addEventListener("click", (ev) => applySurface(ev.currentTarget.getAttribute("data-surface")));
    }

    const vizBtns = els.demoDock.querySelectorAll("[data-viz]");
    for (let i = 0; i < vizBtns.length; i++) {
      vizBtns[i].addEventListener("click", (ev) => {
        const modeId = ev.currentTarget.getAttribute("data-viz");
        if (visualizer && modeId) visualizer.setModeById(modeId, modeId !== "auto");
      });
    }

    if (els.dockBarBtn) {
      els.dockBarBtn.addEventListener("click", () => applyBarStyle(currentBarStyle === "wave" ? "classic" : "wave"));
    }

    if (els.dockThemeBtn) {
      els.dockThemeBtn.addEventListener("click", () => {
        demoThemeIdx = (demoThemeIdx + 1) % DEMO_THEMES.length;
        if (state) {
          state.theme = DEMO_THEMES[demoThemeIdx];
          applyThemeAndTypography(state);
        }
      });
    }

    if (els.dockPlay) els.dockPlay.addEventListener("click", toggleDemoPlayback);
    if (els.hudPlay) els.hudPlay.addEventListener("click", toggleDemoPlayback);
    if (els.hudPrev) els.hudPrev.addEventListener("click", () => seekDemoBy(-10));
    if (els.hudNext) els.hudNext.addEventListener("click", () => seekDemoBy(10));

    if (els.dockFsBtn) {
      els.dockFsBtn.addEventListener("click", () => {
        if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
        else document.exitFullscreen().catch(() => {});
      });
    }

    if (els.dockFileBtn && els.dockFileInput) {
      els.dockFileBtn.addEventListener("click", () => els.dockFileInput.click());
      els.dockFileInput.addEventListener("change", (ev) => {
        const file = ev.target.files && ev.target.files[0];
        if (!file) return;
        const url = URL.createObjectURL(file);
        if (demoAudioEl) demoAudioEl.pause();
        const audio = new Audio(url);
        audio.crossOrigin = "anonymous";
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx && visualizer) {
          if (!demoAudioCtx) demoAudioCtx = new AudioCtx();
          if (demoAudioCtx.state === "suspended") demoAudioCtx.resume();
          const source = demoAudioCtx.createMediaElementSource(audio);
          const analyser = demoAudioCtx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          analyser.connect(demoAudioCtx.destination);
          visualizer.attachAnalyser(analyser);
        }
        demoAudioEl = audio;
        audio.addEventListener("loadedmetadata", () => {
          if (state) {
            state.duration = audio.duration || state.duration;
            state.title = file.name.replace(/\.[^/.]+$/, "");
            state.artist = "Local Audio";
            renderMetadataAndUpNext(state);
          }
        });
        audio.play();
      });
    }

    if (els.dockMicBtn) {
      els.dockMicBtn.addEventListener("click", () => {
        if (demoMicStream) {
          demoMicStream.getTracks().forEach((tr) => tr.stop());
          demoMicStream = null;
          if (visualizer) visualizer.attachAnalyser(null);
          els.dockMicBtn.classList.remove("active");
          return;
        }
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
        navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
          demoMicStream = stream;
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          if (AudioCtx && visualizer) {
            if (!demoAudioCtx) demoAudioCtx = new AudioCtx();
            if (demoAudioCtx.state === "suspended") demoAudioCtx.resume();
            const source = demoAudioCtx.createMediaStreamSource(stream);
            const analyser = demoAudioCtx.createAnalyser();
            analyser.fftSize = 256;
            source.connect(analyser);
            visualizer.attachAnalyser(analyser);
          }
          els.dockMicBtn.classList.add("active");
        }).catch(() => {});
      });
    }
  }

  function startDemoMode() {
    demoStartEpoch = performance.now();
    setupDemoControls();
    applyPayload({
      version: 1,
      trackID: "demo-neon-horizon",
      title: "Neon Horizon",
      artist: "Midnight Echo",
      album: "After Hours · 2025",
      duration: 30,
      artworkDataURI: null,
      upNext: {
        title: "Starlight",
        artist: "Muse",
        duration: 242,
        artworkDataURI: null
      },
      waveformBars: [
        22, 34, 48, 30, 62, 78, 54, 40, 86, 95, 70, 52, 44, 66, 84, 92,
        75, 60, 48, 72, 88, 96, 82, 64, 50, 38, 58, 76, 90, 84, 68, 52,
        46, 62, 78, 86, 72, 54, 42, 64, 80, 92, 74, 58, 44, 36, 28, 20
      ],
      isPaused: false,
      tvStudio: {
        layout: "cinema",
        visualMode: "stickCrew",
        lyricsStyle: "liquidSweep",
        progressBarStyle: "wave",
        surfaceStyle: "clean"
      },
      lyricsMode: "synced",
      syncedLines: [
        { timestamp: 0, text: "Static hums along the empty avenue" },
        { timestamp: 4.5, text: "Streetlights flicker through the amber haze" },
        { timestamp: 9.5, text: "Chasing signals in the midnight air" },
        { timestamp: 14.5, text: "Every frequency remembers your name" },
        { timestamp: 19.5, text: "Hold the dial until the morning breaks" },
        { timestamp: 24.5, text: "Neon reflections on wet stone" }
      ],
      plainLines: [],
      translationDisplayMode: "both",
      translatedLines: [
        "La estática vibra en la avenida vacía",
        "Las farolas parpadean en la bruma ámbar",
        "Persiguiendo señales en el aire de medianoche",
        "Cada frecuencia recuerda tu nombre",
        "Sostén el dial hasta que amanezca",
        "Reflejos de neón sobre piedra mojada"
      ],
      isSameLanguageTranslation: false,
      translationLanguageBadge: "ORIG · ES",
      effectiveOffsetSeconds: 0,
      theme: DEMO_THEMES[0],
      typography: {
        fontStyle: "classic",
        allCaps: false,
        fontSize: 28,
        wordByWordHighlight: true
      }
    });
  }

  window.addEventListener("error", (ev) => {
    if (!state && els.artist) {
      els.artist.textContent = "JS Error: " + (ev.message || "unknown");
    }
  });

  applyLayout("cinema");
  applyLyricsStyle("liquidSweep");
  applySurface("clean");
  applyBarStyle("wave");
  buildWaveformBars(null, "ready");

  if (new URLSearchParams(window.location.search).get("demo") === "1") {
    startDemoMode();
  } else if (window.cast && window.cast.framework) {
    try {
      els.trackArtistTop.textContent = "INITIALIZING CAST";
      const context = window.cast.framework.CastReceiverContext.getInstance();
      playerManager = context.getPlayerManager();

      const options = new window.cast.framework.CastReceiverOptions();
      options.disableIdleTimeout = true;

      context.addCustomMessageListener(KARAOKE_NAMESPACE, (event) => {
        try {
          const data = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
          if (data) applyPayload(data);
        } catch (err) {
          console.warn("Invalid karaoke payload:", err);
        }
      });

      const sysEvents = window.cast.framework.system && window.cast.framework.system.EventType;
      if (sysEvents && sysEvents.READY) {
        context.addEventListener(sysEvents.READY, () => {
          if (!state) els.trackArtistTop.textContent = "READY TO CAST";
        });
      }
      if (sysEvents && sysEvents.SENDER_CONNECTED) {
        context.addEventListener(sysEvents.SENDER_CONNECTED, () => {
          if (!state) els.trackArtistTop.textContent = "CONNECTED · LOADING TRACK";
        });
      }

      context.start(options);
    } catch (err) {
      els.trackArtistTop.textContent = "Cast Init Error: " + (err && err.message ? err.message : String(err));
    }
  } else {
    els.trackArtistTop.textContent = "CAST SDK MISSING";
  }

  requestAnimationFrame(tick);
})();
