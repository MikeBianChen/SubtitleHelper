(function () {
  const els = {
    openVocab: document.getElementById("open-vocab"),
    pauseMode: document.getElementById("pause-mode"),
    pauseRate: document.getElementById("pause-rate"),
    pauseRateWrap: document.getElementById("pause-rate-wrap"),
    mediaTitle: document.getElementById("media-title"),
    subtitleName: document.getElementById("subtitle-name"),
    playbackTime: document.getElementById("playback-time"),
    subtitleList: document.getElementById("subtitle-list"),
    lookupWord: document.getElementById("lookup-word"),
    lookupTranslation: document.getElementById("lookup-translation"),
    lookupStatus: document.getElementById("lookup-status"),
    removeWord: document.getElementById("remove-word"),
    wordTooltip: document.getElementById("word-tooltip"),
  };

  const state = {
    subtitles: [],
    activeIndex: -1,
    subtitleName: "",
    vocabulary: {},
    pendingRequests: new Map(),
    requestId: 1,
    pauseMode: "off",
    pauseRate: 1.2,
    pauseTriggered: new Set(),
    delayTimer: null,
    lastPosition: 0,
    subtitleSignature: "",
    subtitleMessage: "请先在 IINA 字幕设置中加载并启用外挂 SRT 字幕。",
    loadingSubtitle: false,
    translationCache: {},
    favoriteLines: {},
    currentLookupWord: "",
    hoverTimer: null,
    hoverToken: 0,
  };

  function rpc(method, params) {
    return new Promise((resolve, reject) => {
      const id = state.requestId++;
      const timer = setTimeout(() => {
        state.pendingRequests.delete(id);
        reject(new Error(`RPC timeout: ${method}`));
      }, 6000);
      state.pendingRequests.set(id, { resolve, reject, timer, method });
      iina.postMessage("rpc-request", { id, method, params });
    });
  }

  iina.onMessage("rpc-response", (message) => {
    const pending = state.pendingRequests.get(message.id);
    if (!pending) {
      return;
    }
    state.pendingRequests.delete(message.id);
    clearTimeout(pending.timer);
    if (message.error) {
      pending.reject(new Error(message.error));
    } else {
      pending.resolve(message.result);
    }
  });

  iina.onMessage("status", (status) => {
    handleStatus(status || {});
  });

  function parseTime(value) {
    const match = String(value || "").match(/(\d+):(\d{2}):(\d{2})[,.](\d{1,3})/);
    if (!match) {
      return 0;
    }

    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    const seconds = Number(match[3]);
    const ms = Number(match[4].padEnd(3, "0"));
    return hours * 3600 + minutes * 60 + seconds + ms / 1000;
  }

  function parseSrt(content) {
    return String(content || "")
      .replace(/^\uFEFF/, "")
      .replace(/\r/g, "")
      .split(/\n{2,}/)
      .map((block) => {
        const lines = block
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean);

        if (lines.length < 2) {
          return null;
        }

        if (/^\d+$/.test(lines[0])) {
          lines.shift();
        }

        const timeLine = lines.shift() || "";
        const timeMatch = timeLine.match(
          /(\d+:\d{2}:\d{2}[,.]\d{1,3})\s*-->\s*(\d+:\d{2}:\d{2}[,.]\d{1,3})/,
        );
        if (!timeMatch) {
          return null;
        }

        const text = lines.join("\n").replace(/<[^>]+>/g, "").trim();
        if (!text) {
          return null;
        }

        return {
          start: parseTime(timeMatch[1]),
          end: parseTime(timeMatch[2]),
          text,
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.start - b.start);
  }

  function normalizeWord(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/^[^a-z]+|[^a-z]+$/g, "")
      .trim();
  }

  function formatTime(seconds) {
    const safe = Math.max(0, Number(seconds) || 0);
    const mins = Math.floor(safe / 60);
    const secs = Math.floor(safe % 60);
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function favoriteLineKey(subtitle) {
    const start = Math.round((Number(subtitle.start) || 0) * 1000);
    const text = String(subtitle.text || "")
      .toLowerCase()
      .replace(/[^a-z0-9:_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48);
    return `t${start}-${text}`;
  }

  function findActiveSubtitle(position) {
    return state.subtitles.findIndex((sub) => position >= sub.start && position < sub.end);
  }

  function updatePauseControls() {
    els.pauseRateWrap.style.display = state.pauseMode === "delay" ? "flex" : "none";
  }

  function setLookupStatus(message, isError) {
    els.lookupStatus.textContent = message || "";
    els.lookupStatus.classList.toggle("error", Boolean(isError));
  }

  function setCurrentLookupWord(word) {
    state.currentLookupWord = normalizeWord(word);
    els.removeWord.hidden = !state.currentLookupWord || !state.vocabulary[state.currentLookupWord];
  }

  function clearHoverTimer() {
    if (state.hoverTimer) {
      clearTimeout(state.hoverTimer);
      state.hoverTimer = null;
    }
  }

  function showWordTooltip(anchor, message, isError) {
    if (!els.wordTooltip || !anchor) {
      return;
    }

    const rect = anchor.getBoundingClientRect();
    const width = 220;
    const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - width - 8));
    const top = Math.min(rect.bottom + 6, Math.max(8, window.innerHeight - 72));
    els.wordTooltip.textContent = message;
    els.wordTooltip.classList.toggle("error", Boolean(isError));
    els.wordTooltip.style.left = `${left}px`;
    els.wordTooltip.style.top = `${top}px`;
    els.wordTooltip.hidden = false;
  }

  function hideWordTooltip() {
    clearHoverTimer();
    state.hoverToken += 1;
    if (els.wordTooltip) {
      els.wordTooltip.hidden = true;
    }
  }

  function handleWordHover(anchor, word) {
    const safeWord = normalizeWord(word);
    if (!safeWord) {
      return;
    }

    clearHoverTimer();
    const token = state.hoverToken + 1;
    state.hoverToken = token;

    if (state.translationCache[safeWord]) {
      showWordTooltip(anchor, state.translationCache[safeWord]);
      return;
    }

    showWordTooltip(anchor, "查询中...");
    state.hoverTimer = setTimeout(async () => {
      try {
        const result = await rpc("translateWord", { word: safeWord });
        if (token !== state.hoverToken) {
          return;
        }
        state.translationCache[safeWord] = result.translation || "";
        showWordTooltip(anchor, state.translationCache[safeWord] || "未返回释义");
      } catch (error) {
        if (token === state.hoverToken) {
          showWordTooltip(anchor, error.message, true);
        }
      }
    }, 260);
  }

  function speakWordInWebView(word) {
    if (!("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) {
      return false;
    }

    const utterance = new SpeechSynthesisUtterance(word);
    utterance.lang = "en-US";
    utterance.rate = 0.9;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
    return true;
  }

  function pronounceWord(word) {
    rpc("pronounceWord", { word }).catch(() => {
      speakWordInWebView(word);
    });
  }

  function renderSubtitleText(container, subtitle) {
    container.textContent = "";
    const pattern = /[A-Za-z]+(?:['-][A-Za-z]+)?/g;
    let lastIndex = 0;
    let match;

    while ((match = pattern.exec(subtitle.text))) {
      if (match.index > lastIndex) {
        container.appendChild(document.createTextNode(subtitle.text.slice(lastIndex, match.index)));
      }

      const rawWord = match[0];
      const word = normalizeWord(rawWord);
      const button = document.createElement("button");
      button.type = "button";
      button.className = `word${state.vocabulary[word] ? " known" : ""}`;
      button.textContent = rawWord;
      button.addEventListener("mouseenter", () => {
        handleWordHover(button, word);
      });
      button.addEventListener("mouseleave", hideWordTooltip);
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        hideWordTooltip();
        lookupWord(word, subtitle.text);
      });
      container.appendChild(button);
      lastIndex = match.index + rawWord.length;
    }

    if (lastIndex < subtitle.text.length) {
      container.appendChild(document.createTextNode(subtitle.text.slice(lastIndex)));
    }
  }

  function renderSubtitles() {
    els.subtitleList.textContent = "";

    if (!state.subtitles.length) {
      const empty = document.createElement("div");
      empty.className = "empty";
      empty.textContent = state.subtitleMessage || "请先在 IINA 字幕设置中加载并启用外挂 SRT 字幕。";
      els.subtitleList.appendChild(empty);
      return;
    }

    state.subtitles.forEach((subtitle, index) => {
      const item = document.createElement("div");
      item.className = `subtitle-item${index === state.activeIndex ? " active" : ""}`;
      item.dataset.index = String(index);
      item.role = "button";
      item.tabIndex = 0;

      const head = document.createElement("div");
      head.className = "subtitle-head";

      const time = document.createElement("div");
      time.className = "subtitle-time";
      time.textContent = `${formatTime(subtitle.start)} - ${formatTime(subtitle.end)}`;

      const favoriteKey = favoriteLineKey(subtitle);
      const favorite = document.createElement("button");
      favorite.type = "button";
      favorite.className = `line-favorite${state.favoriteLines[favoriteKey] ? " active" : ""}`;
      favorite.textContent = state.favoriteLines[favoriteKey] ? "已收藏" : "收藏";
      favorite.title = state.favoriteLines[favoriteKey] ? "取消收藏这句台词" : "收藏这句台词";
      favorite.addEventListener("click", (event) => {
        event.stopPropagation();
        toggleFavoriteLine(subtitle, favoriteKey).catch((error) => {
          setLookupStatus(error.message, true);
        });
      });

      const text = document.createElement("div");
      text.className = "subtitle-text";
      renderSubtitleText(text, subtitle);

      head.appendChild(time);
      head.appendChild(favorite);
      item.appendChild(head);
      item.appendChild(text);
      const seek = () => {
        state.pauseTriggered.clear();
        clearDelayTimer();
        rpc("seekTo", { seconds: subtitle.start }).catch((error) => {
          setLookupStatus(error.message, true);
        });
      };
      item.addEventListener("click", seek);
      item.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          seek();
        }
      });
      els.subtitleList.appendChild(item);
    });
  }

  function scrollActiveIntoView() {
    const active = els.subtitleList.querySelector(".subtitle-item.active");
    if (active) {
      active.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }

  function buildSubtitleMessage(result, fallback) {
    const message = (result && result.message) || fallback || "请先在 IINA 字幕设置中加载并启用外挂 SRT 字幕。";
    if (!result || !result.debug) {
      return message;
    }

    return `${message}\n\n调试信息：\n${result.debug}`;
  }

  function updateActive(position) {
    const nextIndex = findActiveSubtitle(position);
    if (nextIndex === state.activeIndex) {
      return;
    }

    state.activeIndex = nextIndex;
    renderSubtitles();
    scrollActiveIntoView();
  }

  function clearDelayTimer() {
    if (state.delayTimer) {
      clearTimeout(state.delayTimer);
      state.delayTimer = null;
    }
  }

  function maybePauseAtSentenceEnd(status, previousPosition) {
    if (state.pauseMode === "off" || status.paused) {
      return;
    }

    const position = Number(status.position) || 0;
    const previous = Number(previousPosition) || 0;
    const delta = position - previous;
    if (delta < 0 || delta > 2.5) {
      return;
    }

    const subtitleIndex = findActiveSubtitle(previous);
    if (subtitleIndex < 0) {
      return;
    }

    const subtitle = state.subtitles[subtitleIndex];
    if (!subtitle) {
      return;
    }

    const key = `${subtitleIndex}:${subtitle.start}:${subtitle.end}`;
    const nearEnd = subtitle.end - 0.05;
    const crossedEnd = previous < nearEnd && position >= nearEnd;
    const stillNearEnd = position >= nearEnd && position <= subtitle.end + 0.9;
    if ((!crossedEnd && !stillNearEnd) || state.pauseTriggered.has(key)) {
      return;
    }

    state.pauseTriggered.add(key);
    clearDelayTimer();

    rpc("pause").catch((error) => {
      setLookupStatus(error.message, true);
    });

    if (state.pauseMode === "delay") {
      const durationMs = Math.max(300, (subtitle.end - subtitle.start) * state.pauseRate * 1000);
      state.delayTimer = setTimeout(() => {
        state.delayTimer = null;
        rpc("resume").catch((error) => {
          setLookupStatus(error.message, true);
        });
      }, durationMs);
    }
  }

  function handleStatus(status) {
    const position = Number(status.position) || 0;
    const previousPosition = state.lastPosition;
    const delta = position - previousPosition;
    if (position + 0.7 < previousPosition || Math.abs(delta) > 2.5) {
      state.pauseTriggered.clear();
      clearDelayTimer();
    }

    els.mediaTitle.textContent = status.title || "等待 IINA 播放媒体";
    els.playbackTime.textContent = `${formatTime(position)} / ${formatTime(status.duration)}`;

    const nextSignature = status.subtitle && status.subtitle.signature;
    if (nextSignature && nextSignature !== state.subtitleSignature && !state.loadingSubtitle) {
      loadCurrentSubtitle(true).catch((error) => {
        setLookupStatus(error.message, true);
      });
    }

    maybePauseAtSentenceEnd({ ...status, position }, previousPosition);
    state.lastPosition = position;
    updateActive(position);
  }

  function clearSubtitles(message, signature) {
    state.subtitles = [];
    state.subtitleName = "";
    state.subtitleSignature = signature || state.subtitleSignature || "none";
    state.subtitleMessage = message || "请先在 IINA 字幕设置中加载并启用外挂 SRT 字幕。";
    state.activeIndex = -1;
    state.pauseTriggered.clear();
    clearDelayTimer();
    els.subtitleName.textContent = "未加载字幕";
    renderSubtitles();
  }

  function applySrtContent(name, content, signature, debug) {
    state.subtitles = parseSrt(content);
    state.subtitleSignature = signature || state.subtitleSignature;
    state.subtitleName = name || "SRT 字幕";
    state.activeIndex = -1;
    state.pauseTriggered.clear();
    clearDelayTimer();
    els.subtitleName.textContent = `${state.subtitleName} · ${state.subtitles.length} 条`;
    renderSubtitles();
    if (!state.subtitles.length) {
      state.subtitleMessage = debug
        ? `当前外挂字幕不是有效 SRT 格式。请先到 IINA 字幕设置中加载并启用外挂 SRT 字幕。\n\n调试信息：\n${debug}`
        : "当前外挂字幕不是有效 SRT 格式。请先到 IINA 字幕设置中加载并启用外挂 SRT 字幕。";
      renderSubtitles();
      setLookupStatus("当前字幕不是有效 SRT 格式", true);
      return;
    }
    state.subtitleMessage = "";
    setLookupStatus("已读取当前外挂字幕");
  }

  async function loadCurrentSubtitle(force) {
    if (state.loadingSubtitle) {
      return;
    }

    state.loadingSubtitle = true;
    try {
      const result = await rpc("getCurrentSubtitle");
      if (!result || !result.available) {
        clearSubtitles(
          buildSubtitleMessage(result),
          result && result.signature,
        );
        setLookupStatus("未读取到可用外挂字幕", true);
        return;
      }
      applySrtContent(result.name, result.content, result.signature, result.debug);
    } finally {
      state.loadingSubtitle = false;
    }
  }

  async function lookupWord(word, example) {
    const safeWord = normalizeWord(word);
    if (!safeWord) {
      return;
    }

    els.lookupWord.textContent = safeWord;
    els.lookupTranslation.textContent = "暂停并查询中...";
    setCurrentLookupWord("");
    setLookupStatus("");

    try {
      rpc("pause").catch((error) => {
        setLookupStatus(error.message, true);
      });
      pronounceWord(safeWord);
      const result = await rpc("lookupWord", {
        word: safeWord,
        example,
      });
      state.vocabulary = result.vocabulary || state.vocabulary;
      state.translationCache[safeWord] = result.translation || state.translationCache[safeWord] || "";
      els.lookupWord.textContent = result.word;
      els.lookupTranslation.textContent = result.translation;
      setCurrentLookupWord(result.word);
      setLookupStatus("已暂停、发音并添加到生词本");
      renderSubtitles();
    } catch (error) {
      els.lookupTranslation.textContent = "查询失败";
      setLookupStatus(error.message, true);
    }
  }

  async function removeCurrentWord() {
    const word = state.currentLookupWord;
    if (!word) {
      return;
    }

    try {
      const result = await rpc("removeVocabularyWord", { word });
      state.vocabulary = result.vocabulary || {};
      els.lookupWord.textContent = "打开单词本";
      els.lookupTranslation.textContent = "已取消收藏该单词。生词保存在插件默认目录。";
      setCurrentLookupWord("");
      setLookupStatus("已从生词本移除");
      renderSubtitles();
    } catch (error) {
      setLookupStatus(error.message, true);
    }
  }

  async function toggleFavoriteLine(subtitle, key) {
    const result = await rpc("toggleFavoriteLine", {
      key,
      start: subtitle.start,
      end: subtitle.end,
      time: `${formatTime(subtitle.start)} - ${formatTime(subtitle.end)}`,
      text: subtitle.text,
    });
    state.favoriteLines = result.favorites || state.favoriteLines;
    renderSubtitles();
    setLookupStatus(result.favorite ? "已收藏这句台词" : "已取消收藏这句台词");
  }

  async function loadInitialState() {
    try {
      const [prefs, vocabulary, favoriteLines, status] = await Promise.all([
        rpc("getPreferences"),
        rpc("getVocabulary"),
        rpc("getFavoriteLines"),
        rpc("getStatus"),
      ]);
      state.vocabulary = vocabulary || {};
      state.favoriteLines = favoriteLines || {};
      state.pauseMode = prefs.pauseMode || "off";
      state.pauseRate = Number(prefs.pauseRate) || 1.2;
      els.pauseMode.value = state.pauseMode;
      els.pauseRate.value = String(state.pauseRate);
      updatePauseControls();
      handleStatus(status || {});
      await loadCurrentSubtitle(true);
    } catch (error) {
      setLookupStatus(error.message, true);
    }
  }

  els.openVocab.addEventListener("click", () => {
    rpc("openVocabulary")
      .then(() => {
        setLookupStatus("已请求打开单词本目录");
      })
      .catch((error) => {
        setLookupStatus(error.message, true);
      });
  });

  els.removeWord.addEventListener("click", (event) => {
    event.stopPropagation();
    removeCurrentWord();
  });

  els.openVocab.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      rpc("openVocabulary")
        .then(() => {
          setLookupStatus("已请求打开单词本目录");
        })
        .catch((error) => {
          setLookupStatus(error.message, true);
        });
    }
  });

  els.pauseMode.addEventListener("change", () => {
    state.pauseMode = els.pauseMode.value;
    state.pauseTriggered.clear();
    clearDelayTimer();
    updatePauseControls();
    rpc("savePreferences", {
      pauseMode: state.pauseMode,
      pauseRate: state.pauseRate,
    }).catch((error) => {
      setLookupStatus(error.message, true);
    });
  });

  els.pauseRate.addEventListener("change", () => {
    state.pauseRate = Number(els.pauseRate.value) || 1.2;
    state.pauseTriggered.clear();
    clearDelayTimer();
    rpc("savePreferences", {
      pauseMode: state.pauseMode,
      pauseRate: state.pauseRate,
    }).catch((error) => {
      setLookupStatus(error.message, true);
    });
  });

  loadInitialState();
})();
