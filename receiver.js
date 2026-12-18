(() => {
  const KARAOKE_NAMESPACE = "urn:x-cast:com.lyricsit.karaoke";
  const MIN_LINE_DURATION = 0.25;
  const DEFAULT_FINAL_DURATION = 4.0;

  const els = {
    stage: document.getElementById("stage"),
    topBadge: document.getElementById("top-badge"),
    vizBadgeText: document.getElementById("viz-badge-text"),
    badgeDivider: document.getElementById("badge-divider"),
    langBadgeText: document.getElementById("lang-badge-text"),
    visualizerCanvas: document.getElementById("visualizer-canvas"),
    demoDock: document.getElementById("demo-dock"),
    dockPlay: document.getElementById("dock-play"),
    dockFileBtn: document.getElementById("dock-file-btn"),
    dockMicBtn: document.getElementById("dock-mic-btn"),
    dockFsBtn: document.getElementById("dock-fs-btn"),
    dockFileInput: document.getElementById("dock-file-input"),
    artworkImg: document.getElementById("artwork-img"),
    artworkPlaceholder: document.getElementById("artwork-placeholder"),
    artist: document.getElementById("track-artist"),
    title: document.getElementById("track-title"),
    album: document.getElementById("track-album"),
    progressFill: document.getElementById("progress-fill"),
    timeElapsed: document.getElementById("time-elapsed"),
    timeRemaining: document.getElementById("time-remaining"),
    lyricsPanel: document.getElementById("lyrics-panel"),
    lyricsViewport: document.getElementById("lyrics-viewport"),
    lyricsList: document.getElementById("lyrics-list")
  };

  let state = null;
  let activeLineIndex = -1;
  let rowElements = [];
  let playerManager = null;
  let demoStartEpoch = null;
  let demoPaused = false;
  let demoPausedOffset = 0;
  let demoAudioEl = null;
  let demoAudioCtx = null;
  let demoMicStream = null;
  let dockIdleTimer = null;
  let currentLangBadge = null;
  let currentVizLabel = "Bars & Waves";
  let visualizer = null;

  function updateTopBadge() {
    const hasViz = currentVizLabel && currentVizLabel !== "Off";
    const hasLang = Boolean(currentLangBadge);
    if (!hasViz && !hasLang) {
      els.topBadge.classList.add("hidden");
      return;
    }
    els.topBadge.classList.remove("hidden");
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

  function updateDemoDockHighlight(modeId) {
    if (!els.demoDock) return;
    const buttons = els.demoDock.querySelectorAll("[data-viz]");
    for (let i = 0; i < buttons.length; i++) {
      buttons[i].classList.toggle("active", buttons[i].getAttribute("data-viz") === modeId);
    }
  }

  if (window.LyricsItVisualizer && els.visualizerCanvas) {
    visualizer = window.LyricsItVisualizer.create(els.visualizerCanvas, (mode) => {
      currentVizLabel = mode ? mode.label : "Off";
      updateTopBadge();
      if (mode) updateDemoDockHighlight(mode.id);
    });
  }

  function formatDuration(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
    const total = Math.floor(seconds);
    const min = Math.floor(total / 60);
    const sec = total % 60;
    return `${min}:${sec < 10 ? "0" : ""}${sec}`;
  }

  function applyThemeAndTypography(payload) {
    const root = document.documentElement.style;
    if (payload.theme) {
      root.setProperty("--bg", payload.theme.background || "#07080B");
      root.setProperty("--bg-end", payload.theme.backgroundGradientEnd || "#0E1016");
      root.setProperty("--surface", payload.theme.surface || "#12151C");
      root.setProperty("--primary-text", payload.theme.primaryText || "#F5F2EB");
      root.setProperty("--secondary-text", payload.theme.secondaryText || "#8B91A0");
      root.setProperty("--accent", payload.theme.accent || "#F5A623");
      if (visualizer) visualizer.setTheme(payload.theme);
    }

    const typo = payload.typography || {};
    const phoneSize = Number(typo.fontSize) || 26;
    const tvSize = Math.round(Math.min(Math.max(phoneSize * 1.72, 34), 66));
    root.setProperty("--lyric-size", `${tvSize}px`);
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

  function renderMetadata(payload) {
    els.artist.textContent = payload.artist || "";
    els.title.textContent = payload.title || "lyrics-it";

    if (payload.album && payload.album.trim().length > 0) {
      els.album.textContent = payload.album;
      els.album.classList.remove("hidden");
    } else {
      els.album.classList.add("hidden");
    }

    if (payload.artworkDataURI) {
      els.artworkImg.src = payload.artworkDataURI;
      els.artworkImg.classList.remove("hidden");
      els.artworkPlaceholder.classList.add("hidden");
    } else {
      els.artworkImg.classList.add("hidden");
      els.artworkPlaceholder.classList.remove("hidden");
    }

    currentLangBadge = payload.translationLanguageBadge || null;
    updateTopBadge();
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
      els.stage.classList.add("mode-centered");
      els.lyricsPanel.classList.add("hidden");
      return;
    }

    els.stage.classList.remove("mode-centered");
    els.lyricsPanel.classList.remove("hidden");

    const lines = isSynced ? payload.syncedLines : payload.plainLines.map((text) => ({ timestamp: 0, text }));
    const validTrans = hasValidTranslation(payload, lines.length);

    lines.forEach((line, index) => {
      const row = document.createElement("div");
      row.className = "lyric-row";
      if (!isSynced) row.classList.add("active");

      const translated = validTrans ? payload.translatedLines[index] : null;
      const primaryText =
        payload.translationDisplayMode === "translationOnly" && translated
          ? translated
          : line.text || "···";

      const primaryEl = document.createElement("div");
      primaryEl.className = "lyric-primary";
      primaryEl.textContent = primaryText;
      row.appendChild(primaryEl);

      if (payload.translationDisplayMode === "both" && translated && translated.trim().length > 0) {
        const subEl = document.createElement("div");
        subEl.className = "lyric-subtitle";
        subEl.textContent = translated;
        row.appendChild(subEl);
      }

      els.lyricsList.appendChild(row);
      rowElements.push({ row, primaryEl, line, translated, primaryText });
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

  function computeWordSegments(payload, index, effectiveTime) {
    const lines = payload.syncedLines;
    const item = rowElements[index];
    const line = lines[index];
    const nextTimestamp = index + 1 < lines.length ? lines[index + 1].timestamp : null;
    const duration = payload.duration || 0;
    const lineEnd =
      nextTimestamp !== null && nextTimestamp > line.timestamp
        ? Math.max(line.timestamp + MIN_LINE_DURATION, nextTimestamp)
        : line.timestamp + Math.max(Math.min(Math.max(duration - line.timestamp, 0), DEFAULT_FINAL_DURATION) || DEFAULT_FINAL_DURATION, MIN_LINE_DURATION);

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
            : Math.max(lineEnd, wt.startTime + 0.05);
        const span = Math.max(nextBound - wt.startTime, 0.05);
        const progress = Math.min(Math.max((effectiveTime - wt.startTime) / span, 0), 1);
        return { text: wt.text, progress };
      });
    }

    const words = item.primaryText.split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const totalDur = Math.max(lineEnd - line.timestamp, MIN_LINE_DURATION);
    const weights = words.map((w) => Math.max(w.length, 1));
    const totalWeight = weights.reduce((a, b) => a + b, 0);
    let acc = 0;
    return words.map((word, idx) => {
      const wStart = line.timestamp + totalDur * (acc / totalWeight);
      const wEnd = line.timestamp + totalDur * ((acc + weights[idx]) / totalWeight);
      acc += weights[idx];
      const progress = Math.min(Math.max((effectiveTime - wStart) / Math.max(wEnd - wStart, 0.01), 0), 1);
      return { text: word, progress };
    });
  }

  function renderWordHighlight(item, segments) {
    const html = segments
      .map((seg) => {
        let color = "color-mix(in srgb, var(--primary-text) 36%, transparent)";
        if (seg.progress >= 1) {
          color = "var(--primary-text)";
        } else if (seg.progress > 0.01) {
          const pct = Math.round(seg.progress * 100);
          color = `color-mix(in srgb, var(--accent) ${pct}%, color-mix(in srgb, var(--primary-text) 36%, transparent))`;
        }
        const safe = seg.text
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;");
        return `<span class="lyric-word" style="color:${color}">${safe}</span>`;
      })
      .join(" ");
    item.primaryEl.innerHTML = html;
  }

  function centerActiveRow(index) {
    if (index < 0 || !rowElements[index]) return;
    const viewportHeight = els.lyricsViewport.clientHeight;
    const row = rowElements[index].row;
    const targetOffset = row.offsetTop - viewportHeight * 0.42 + row.offsetHeight * 0.5;
    els.lyricsList.style.transform = `translateY(${-Math.max(0, targetOffset)}px)`;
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

  function isCurrentlyPlaying() {
    if (demoAudioEl) return !demoAudioEl.paused;
    if (demoStartEpoch !== null) return !demoPaused;
    if (!playerManager) return false;
    const ps = playerManager.getPlayerState();
    return ps === "PLAYING" || ps === "BUFFERING";
  }

  function tick() {
    const current = getCurrentPlaybackTime();
    const playing = isCurrentlyPlaying();
    if (visualizer) {
      visualizer.render(playing || demoStartEpoch !== null ? current : performance.now() / 1000, playing);
    }

    if (state) {
      const duration = Math.max(state.duration || 0, current, 0);
      const pct = duration > 0 ? Math.min(Math.max((current / duration) * 100, 0), 100) : 0;
      els.progressFill.style.width = `${pct.toFixed(2)}%`;
      els.timeElapsed.textContent = formatDuration(current);
      els.timeRemaining.textContent = `-${formatDuration(Math.max(duration - current, 0))}`;

      if (state.lyricsMode === "synced" && rowElements.length > 0) {
        const effectiveTime = current + (state.effectiveOffsetSeconds || 0);
        const nextIndex = findActiveIndex(state.syncedLines, effectiveTime);

        if (nextIndex !== activeLineIndex) {
          if (activeLineIndex >= 0 && rowElements[activeLineIndex]) {
            rowElements[activeLineIndex].primaryEl.textContent = rowElements[activeLineIndex].primaryText;
          }
          activeLineIndex = nextIndex;
          rowElements.forEach((item, idx) => {
            item.row.classList.toggle("active", idx === activeLineIndex);
            item.row.classList.toggle("past", activeLineIndex >= 0 && idx < activeLineIndex);
          });
          centerActiveRow(activeLineIndex);
        }

        if (
          activeLineIndex >= 0 &&
          rowElements[activeLineIndex] &&
          state.typography &&
          state.typography.wordByWordHighlight
        ) {
          const segments = computeWordSegments(state, activeLineIndex, effectiveTime);
          renderWordHighlight(rowElements[activeLineIndex], segments);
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

    const prevWordByWord = state && state.typography ? state.typography.wordByWordHighlight : false;
    const prevFontSize = state && state.typography ? state.typography.fontSize : 0;

    const prevTrackID = state ? state.trackID : null;
    state = payload;
    applyThemeAndTypography(payload);
    if (visualizer && payload.trackID && payload.trackID !== prevTrackID) {
      visualizer.setTrackSeed(payload.trackID);
    }
    if (visualizer && payload.visualizerMode) {
      visualizer.setModeById(payload.visualizerMode, payload.visualizerMode !== "auto");
    }
    renderMetadata(payload);
    if (needsDOMRebuild) {
      rebuildLyricsDOM(payload);
    } else {
      if (prevWordByWord && !(payload.typography && payload.typography.wordByWordHighlight)) {
        if (activeLineIndex >= 0 && rowElements[activeLineIndex]) {
          rowElements[activeLineIndex].primaryEl.textContent = rowElements[activeLineIndex].primaryText;
        }
      }
      if (payload.typography && payload.typography.fontSize !== prevFontSize && activeLineIndex >= 0) {
        requestAnimationFrame(() => centerActiveRow(activeLineIndex));
      }
    }
  }

  function bumpDemoDock() {
    if (!els.demoDock) return;
    els.demoDock.classList.remove("dock-idle");
    if (dockIdleTimer) clearTimeout(dockIdleTimer);
    dockIdleTimer = setTimeout(() => {
      if (els.demoDock) els.demoDock.classList.add("dock-idle");
    }, 4500);
  }

  function toggleDemoPlayback() {
    if (demoAudioEl) {
      if (demoAudioEl.paused) {
        demoAudioEl.play();
        if (els.dockPlay) els.dockPlay.textContent = "Pause";
      } else {
        demoAudioEl.pause();
        if (els.dockPlay) els.dockPlay.textContent = "Play";
      }
      return;
    }
    if (!demoPaused) {
      demoPausedOffset = (performance.now() - demoStartEpoch) / 1000;
      demoPaused = true;
      if (els.dockPlay) els.dockPlay.textContent = "Play";
    } else {
      demoStartEpoch = performance.now() - demoPausedOffset * 1000;
      demoPaused = false;
      if (els.dockPlay) els.dockPlay.textContent = "Pause";
    }
  }

  function setupDemoControls() {
    if (!els.demoDock) return;
    els.demoDock.classList.remove("hidden");
    bumpDemoDock();

    window.addEventListener("mousemove", bumpDemoDock);
    window.addEventListener("keydown", (e) => {
      bumpDemoDock();
      if (e.key === "1" && visualizer) visualizer.setModeByIndex(0, true);
      else if (e.key === "2" && visualizer) visualizer.setModeByIndex(1, true);
      else if (e.key === "3" && visualizer) visualizer.setModeByIndex(2, true);
      else if (e.key === "4" && visualizer) visualizer.setModeByIndex(3, true);
      else if (e.key === "0" && visualizer) visualizer.setModeById("off", true);
      else if (e.code === "Space") {
        e.preventDefault();
        toggleDemoPlayback();
      } else if (e.key === "f" || e.key === "F") {
        if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
        else document.exitFullscreen().catch(() => {});
      }
    });

    const vizButtons = els.demoDock.querySelectorAll("[data-viz]");
    for (let i = 0; i < vizButtons.length; i++) {
      vizButtons[i].addEventListener("click", (ev) => {
        const modeId = ev.currentTarget.getAttribute("data-viz");
        if (visualizer && modeId) visualizer.setModeById(modeId, true);
      });
    }

    if (els.dockPlay) els.dockPlay.addEventListener("click", toggleDemoPlayback);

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
        if (demoAudioEl) {
          demoAudioEl.pause();
        }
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
            renderMetadata(state);
          }
        });
        audio.play();
        if (els.dockPlay) els.dockPlay.textContent = "Pause";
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
      trackID: "demo",
      title: "Neon Horizon",
      artist: "Midnight Echo",
      album: "After Hours",
      duration: 222,
      artworkDataURI: null,
      lyricsMode: "synced",
      syncedLines: [
        { timestamp: 0, text: "City lights are fading out tonight" },
        { timestamp: 4.5, text: "Dancing in the amber glow" },
        { timestamp: 9.5, text: "Every rhythm starts to flow" },
        { timestamp: 14.5, text: "Hold the moment, don't let go" }
      ],
      plainLines: [],
      translationDisplayMode: "both",
      translatedLines: [
        "Las luces de la ciudad se apagan esta noche",
        "Bailando en el resplandor ámbar",
        "Cada ritmo empieza a fluir",
        "Sostén el momento, no lo dejes ir"
      ],
      isSameLanguageTranslation: false,
      translationLanguageBadge: "ORIG · ES",
      effectiveOffsetSeconds: 0,
      theme: {
        isDark: true,
        background: "#07080B",
        backgroundGradientEnd: "#10121D",
        surface: "#12151C",
        primaryText: "#F5F2EB",
        secondaryText: "#8B91A0",
        accent: "#F5A623"
      },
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

  if (new URLSearchParams(window.location.search).get("demo") === "1") {
    startDemoMode();
  } else if (window.cast && window.cast.framework) {
    try {
      els.artist.textContent = "Initializing Cast...";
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
          if (!state) els.artist.textContent = "Ready to Cast";
        });
      }
      if (sysEvents && sysEvents.SENDER_CONNECTED) {
        context.addEventListener(sysEvents.SENDER_CONNECTED, () => {
          if (!state) els.artist.textContent = "Connected · Loading track...";
        });
      }

      context.start(options);
    } catch (err) {
      els.artist.textContent = "Cast Init Error: " + (err && err.message ? err.message : String(err));
    }
  } else {
    els.artist.textContent = "Cast SDK missing";
  }

  requestAnimationFrame(tick);
})();
