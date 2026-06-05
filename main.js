const {
  core,
  sidebar,
  console,
  event,
  file,
  http,
  menu,
  mpv,
  preferences,
  utils,
} = iina;

const VOCAB_PATH = "@data/vocabulary.md";
const FAVORITE_LINES_PATH = "@data/favorite-lines.md";
const PREFS_PATH = "@data/preferences.json";
const DEBUG_PATH = "@data/debug.log";
const DEBUG_LOG_LIMIT = 160000;
const DEBUG_MEMORY_LIMIT = 500;
const DEFAULT_PREFS = {
  pauseMode: "off",
  pauseRate: 1.2,
};

let debugMemory = [];
const handledMessages = {};
let rpcRegisterCount = 0;

function safeStringify(value) {
  if (value === undefined) {
    return "";
  }

  try {
    return JSON.stringify(
      value,
      (key, item) => {
        if (typeof item === "function") {
          return `[Function ${item.name || "anonymous"}]`;
        }
        return item;
      },
      2,
    );
  } catch (error) {
    return String(value);
  }
}

function readDebugLog() {
  try {
    if (!file.exists(DEBUG_PATH)) {
      return "";
    }
    return file.read(DEBUG_PATH) || "";
  } catch (error) {
    console.error(`[English Subtitle Learner] Could not read debug log: ${error}`);
    return "";
  }
}

function appendDebugMemory(line) {
  debugMemory.push(String(line || ""));
  if (debugMemory.length > DEBUG_MEMORY_LIMIT) {
    debugMemory = debugMemory.slice(-DEBUG_MEMORY_LIMIT);
  }
}

function writeDebugLog(content) {
  try {
    const text = String(content || "");
    file.write(DEBUG_PATH, text.slice(-DEBUG_LOG_LIMIT));
  } catch (error) {
    appendDebugMemory(`${new Date().toISOString()} File debug log write failed ${String(error)}\n`);
    console.error(`[English Subtitle Learner] Could not write debug log: ${error}`);
  }
}

function log(message, detail) {
  const serialized = detail === undefined ? "" : ` ${safeStringify(detail)}`;
  const line = `${new Date().toISOString()} ${message}${serialized}\n`;

  appendDebugMemory(line);
  console.log(`[English Subtitle Learner] ${message}${serialized}`);
  try {
    const current = readDebugLog();
    writeDebugLog(current + line);
  } catch (error) {
    console.error(`[English Subtitle Learner] Could not append debug log: ${error}`);
  }
}

function getDebugLog() {
  const memoryText = debugMemory.join("").trim();
  const fileText = readDebugLog().trim();
  const parts = [];

  if (memoryText) {
    parts.push(`内存日志:\n${memoryText}`);
  }
  if (fileText) {
    parts.push(`文件日志 ${DEBUG_PATH}:\n${fileText}`);
  }

  return parts.join("\n\n").split(/\r?\n/).slice(-220).join("\n").trim();
}

function clearDebugLog() {
  debugMemory = [];
  writeDebugLog(`${new Date().toISOString()} Debug log cleared\n`);
  appendDebugMemory(`${new Date().toISOString()} Debug log cleared\n`);
  return getDebugLog();
}

function ensureVocabularyFile() {
  if (!file.exists(VOCAB_PATH)) {
    file.write(VOCAB_PATH, "# Vocabulary\n\n");
  }
}

function normalizeWord(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/^[^a-z]+|[^a-z]+$/g, "")
    .trim();
}

function normalizeExample(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeMarkdownLine(value) {
  return String(value || "")
    .replace(/\r?\n/g, " ")
    .trim();
}

function parseVocabularyMarkdown(markdown) {
  const entries = {};
  let current = null;
  const lines = String(markdown || "").split(/\r?\n/);

  for (const line of lines) {
    const heading = line.match(/^##\s+(.+?)\s*$/);
    if (heading) {
      const word = normalizeWord(heading[1]);
      if (word) {
        current = {
          word,
          translation: "",
          examples: [],
        };
        entries[word] = current;
      }
      continue;
    }

    if (!current) {
      continue;
    }

    const translation = line.match(/^-\s*中文:\s*(.*)$/);
    if (translation) {
      current.translation = translation[1].trim();
      continue;
    }

    const example = line.match(/^\s*-\s+(.+?)\s*$/);
    if (example && !line.match(/^-\s*例句:/)) {
      const text = normalizeExample(example[1]);
      if (text && !current.examples.includes(text)) {
        current.examples.push(text);
      }
    }
  }

  return entries;
}

function serializeVocabulary(entries) {
  const words = Object.keys(entries).sort((a, b) => a.localeCompare(b));
  let markdown = "# Vocabulary\n\n";

  for (const word of words) {
    const entry = entries[word];
    markdown += `## ${entry.word}\n`;
    markdown += `- 中文: ${escapeMarkdownLine(entry.translation)}\n`;
    markdown += "- 例句:\n";
    for (const example of entry.examples) {
      markdown += `  - ${escapeMarkdownLine(example)}\n`;
    }
    markdown += "\n";
  }

  return markdown;
}

function getVocabularyEntries() {
  ensureVocabularyFile();
  return parseVocabularyMarkdown(file.read(VOCAB_PATH) || "");
}

function saveVocabularyEntries(entries) {
  file.write(VOCAB_PATH, serializeVocabulary(entries));
}

function ensureFavoriteLinesFile() {
  if (!file.exists(FAVORITE_LINES_PATH)) {
    file.write(FAVORITE_LINES_PATH, "# Favorite Lines\n\n");
  }
}

function normalizeLineKey(value) {
  return String(value || "")
    .replace(/[^a-zA-Z0-9:_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function parseFavoriteLinesMarkdown(markdown) {
  const entries = {};
  let current = null;
  const lines = String(markdown || "").split(/\r?\n/);

  for (const line of lines) {
    const heading = line.match(/^##\s+(.+?)\s*$/);
    if (heading) {
      const key = normalizeLineKey(heading[1]);
      if (key) {
        current = {
          key,
          text: "",
          time: "",
        };
        entries[key] = current;
      }
      continue;
    }

    if (!current) {
      continue;
    }

    const time = line.match(/^-\s*时间:\s*(.*)$/);
    if (time) {
      current.time = time[1].trim();
      continue;
    }

    const text = line.match(/^-\s*台词:\s*(.*)$/);
    if (text) {
      current.text = text[1].trim();
    }
  }

  return entries;
}

function serializeFavoriteLines(entries) {
  const keys = Object.keys(entries).sort((a, b) => a.localeCompare(b));
  let markdown = "# Favorite Lines\n\n";

  for (const key of keys) {
    const entry = entries[key];
    markdown += `## ${entry.key}\n`;
    markdown += `- 时间: ${escapeMarkdownLine(entry.time)}\n`;
    markdown += `- 台词: ${escapeMarkdownLine(entry.text)}\n\n`;
  }

  return markdown;
}

function getFavoriteLineEntries() {
  ensureFavoriteLinesFile();
  return parseFavoriteLinesMarkdown(file.read(FAVORITE_LINES_PATH) || "");
}

function saveFavoriteLineEntries(entries) {
  file.write(FAVORITE_LINES_PATH, serializeFavoriteLines(entries));
}

function loadPreferences() {
  let prefs = { ...DEFAULT_PREFS };

  try {
    if (file.exists(PREFS_PATH)) {
      prefs = { ...prefs, ...JSON.parse(file.read(PREFS_PATH) || "{}") };
    }
  } catch (error) {
    log(`Could not parse preferences: ${error}`);
  }

  const prefPauseMode = preferences.get("pauseMode");
  const prefPauseRate = Number(preferences.get("pauseRate"));
  if (prefPauseMode) {
    prefs.pauseMode = prefPauseMode;
  }
  if (Number.isFinite(prefPauseRate) && prefPauseRate > 0) {
    prefs.pauseRate = prefPauseRate;
  }

  if (!["off", "manual", "delay"].includes(prefs.pauseMode)) {
    prefs.pauseMode = DEFAULT_PREFS.pauseMode;
  }
  if (![1, 1.2, 1.5, 1.8, 2].includes(Number(prefs.pauseRate))) {
    prefs.pauseRate = DEFAULT_PREFS.pauseRate;
  }

  return prefs;
}

function savePreferences(nextPrefs) {
  const prefs = {
    ...loadPreferences(),
    ...nextPrefs,
  };

  if (!["off", "manual", "delay"].includes(prefs.pauseMode)) {
    prefs.pauseMode = DEFAULT_PREFS.pauseMode;
  }
  if (![1, 1.2, 1.5, 1.8, 2].includes(Number(prefs.pauseRate))) {
    prefs.pauseRate = DEFAULT_PREFS.pauseRate;
  }

  file.write(PREFS_PATH, JSON.stringify(prefs, null, 2));
  preferences.set("pauseMode", prefs.pauseMode);
  preferences.set("pauseRate", prefs.pauseRate);
  preferences.sync();
  return prefs;
}

function getStatus() {
  const status = core.status || {};
  const position = status.position ?? status.pos ?? status["time-pos"];
  const duration = status.duration ?? status.length;
  const paused = status.paused ?? status.pause ?? getMpvFlag("pause", false);
  const subtitle = getCurrentSubtitleStatus();

  return {
    position: Number(position) || 0,
    duration: Number(duration) || 0,
    paused: Boolean(paused),
    title: status.title || "",
    idle: Boolean(status.idle),
    subtitle,
  };
}

function getFileName(path) {
  return String(path || "").split(/[\\/]/).pop() || path;
}

function normalizeFilePath(path) {
  const text = String(path || "").trim();
  if (!/^file:\/\//i.test(text)) {
    return text;
  }

  const withoutScheme = text.replace(/^file:\/\/localhost/i, "").replace(/^file:\/\//i, "");
  const absolutePath = withoutScheme.startsWith("/") ? withoutScheme : `/${withoutScheme}`;
  try {
    return decodeURIComponent(absolutePath);
  } catch (error) {
    return absolutePath;
  }
}

function getMpvString(name, options) {
  try {
    return mpv.getString(name);
  } catch (error) {
    if (options && options.verbose) {
      log("Could not read mpv string", { name, error: String(error) });
    }
    return "";
  }
}

function getMpvFlag(name, fallback, options) {
  try {
    return mpv.getFlag(name);
  } catch (error) {
    if (options && options.verbose) {
      log("Could not read mpv flag", { name, error: String(error) });
    }
    return fallback;
  }
}

function getMpvNumber(name, fallback, options) {
  try {
    return mpv.getNumber(name);
  } catch (error) {
    if (options && options.verbose) {
      log("Could not read mpv number", { name, error: String(error) });
    }
    return fallback;
  }
}

function getMpvTrackList(options) {
  try {
    const trackList = mpv.getNative("track-list");
    if (Array.isArray(trackList)) {
      return trackList;
    }
  } catch (error) {
    if (options && options.verbose) {
      log("Could not read mpv native track-list", { error: String(error) });
    }
  }

  const count = getMpvNumber("track-list/count", 0, options);
  const tracks = [];
  for (let index = 0; index < count; index += 1) {
    const prefix = `track-list/${index}`;
    const type = getMpvString(`${prefix}/type`, options);
    if (!type) {
      continue;
    }
    tracks.push({
      id: getMpvNumber(`${prefix}/id`, 0, options),
      type,
      selected: getMpvFlag(`${prefix}/selected`, false, options),
      external: getMpvFlag(`${prefix}/external`, false, options),
      codec: getMpvString(`${prefix}/codec`, options),
      title: getMpvString(`${prefix}/title`, options),
      lang: getMpvString(`${prefix}/lang`, options),
      "external-filename": getMpvString(`${prefix}/external-filename`, options),
    });
  }
  return tracks;
}

function normalizeTrack(track, source) {
  if (!track) {
    return null;
  }

  const id = Number(track.id);
  if (!Number.isFinite(id) || id <= 0) {
    return null;
  }

  const externalFilename = normalizeFilePath(
    track["external-filename"] || track.externalFilename || track.externalFileName || "",
  );
  const title = track.formattedTitle || track.title || track.lang || `Subtitle ${id}`;

  return {
    id,
    source,
    type: track.type || "sub",
    selected: Boolean(track.selected || track.isSelected || track.current),
    external: Boolean(track.external || track.isExternal || externalFilename),
    codec: String(track.codec || "").toLowerCase(),
    title,
    name: getFileName(externalFilename || title),
    path: externalFilename,
  };
}

function summarizeTrack(track) {
  if (!track) {
    return null;
  }

  return {
    keys: Object.keys(track),
    id: track.id,
    type: track.type,
    selected: track.selected,
    isSelected: track.isSelected,
    current: track.current,
    external: track.external,
    isExternal: track.isExternal,
    codec: track.codec,
    title: track.title,
    formattedTitle: track.formattedTitle,
    lang: track.lang,
    externalFilename: track["external-filename"] || track.externalFilename || track.externalFileName || "",
  };
}

function summarizeSubtitleApi() {
  const subtitleApi = core.subtitle || {};
  const tracks = Array.isArray(subtitleApi.tracks) ? subtitleApi.tracks : [];
  return {
    keys: Object.keys(subtitleApi),
    id: subtitleApi.id,
    currentTrack: summarizeTrack(subtitleApi.currentTrack),
    tracks: tracks.map(summarizeTrack),
  };
}

function summarizeCoreStatus() {
  const status = core.status || {};
  return {
    keys: Object.keys(status),
    position: status.position ?? status.pos ?? status["time-pos"],
    duration: status.duration ?? status.length,
    paused: status.paused,
    idle: status.idle,
    title: status.title,
    filename: status.filename,
    path: status.path,
  };
}

function addCandidate(candidates, seen, track, source) {
  const normalized = normalizeTrack(track, source);
  if (!normalized) {
    return;
  }

  if (seen.has(normalized.id)) {
    const existing = candidates.find((candidate) => candidate.id === normalized.id);
    if (!existing) {
      return;
    }

    existing.type = existing.type || normalized.type;
    existing.selected = existing.selected || normalized.selected;
    existing.external = existing.external || normalized.external;
    existing.codec = existing.codec || normalized.codec;
    existing.title = existing.title || normalized.title;
    existing.name = existing.path ? existing.name : normalized.name || existing.name;
    existing.path = existing.path || normalized.path;
    if (!String(existing.source || "").includes(source)) {
      existing.source = `${existing.source}+${source}`;
    }
    return;
  }

  seen.add(normalized.id);
  candidates.push(normalized);
}

function getSubtitleCandidates(options) {
  const candidates = [];
  const seen = new Set();
  const subtitleApi = core.subtitle || {};
  const subtitleTracks = Array.isArray(subtitleApi.tracks) ? subtitleApi.tracks : [];
  const mpvTracks = getMpvTrackList(options).filter((item) => item && item.type === "sub");
  const sid = Number(getMpvString("sid", options));

  addCandidate(candidates, seen, subtitleApi.currentTrack, "core.currentTrack");

  if (Number.isFinite(Number(subtitleApi.id)) && Number(subtitleApi.id) > 0) {
    addCandidate(
      candidates,
      seen,
      subtitleTracks.find((track) => Number(track.id) === Number(subtitleApi.id)) || { id: Number(subtitleApi.id) },
      "core.id",
    );
  }

  const selectedMpvTrack = mpvTracks.find((track) => Boolean(track.selected));
  addCandidate(candidates, seen, selectedMpvTrack, "mpv.selected");

  if (Number.isFinite(sid) && sid > 0) {
    addCandidate(
      candidates,
      seen,
      mpvTracks.find((track) => Number(track.id) === sid) || { id: sid },
      "mpv.sid",
    );
  }

  for (const track of subtitleTracks) {
    addCandidate(candidates, seen, track, "core.tracks");
  }
  for (const track of mpvTracks) {
    addCandidate(candidates, seen, track, "mpv.track-list");
  }

  return candidates;
}

function getSubtitleDebug(candidates, options) {
  const sid = getMpvString("sid", options) || "(empty)";
  const visible = getMpvFlag("sub-visibility", true, options);
  const coreId = core.subtitle ? core.subtitle.id : "(no core.subtitle)";
  const lines = [
    `sid=${sid}`,
    `core.subtitle.id=${coreId}`,
    `sub-visibility=${visible}`,
    `tracks=${candidates.length ? candidates.map((track) => `${track.id}:${track.codec || "unknown"}:${track.source}`).join(", ") : "none"}`,
  ];
  return lines.join("\n");
}

function getCurrentSubtitleStatus(options) {
  const status = core.status || {};
  if (status.idle) {
    return {
      available: false,
      signature: "idle",
      message: "当前没有播放媒体。",
    };
  }

  const visible = getMpvFlag("sub-visibility", true, options);
  const candidates = getSubtitleCandidates(options);
  if (!candidates.length) {
    return {
      available: false,
      signature: `none:${visible}`,
      message: "当前没有启用字幕。请先到 IINA 字幕设置中加载并启用外挂 SRT 字幕。",
      debug: getSubtitleDebug(candidates, options),
    };
  }

  if (!visible) {
    return {
      available: false,
      signature: `hidden:${candidates.map((track) => track.id).join(",")}`,
      message: "当前字幕显示已关闭。请先到 IINA 字幕设置中开启字幕显示。",
      debug: getSubtitleDebug(candidates, options),
    };
  }

  return {
    available: true,
    candidates,
    id: candidates[0].id,
    codec: candidates[0].codec,
    name: candidates[0].name,
    source: candidates[0].path,
    external: candidates[0].external,
    signature: `sub:${candidates.map((track) => `${track.id}:${track.path}:${track.codec}`).join("|")}`,
    message: "",
    debug: getSubtitleDebug(candidates, options),
  };
}

function getCurrentSubtitle() {
  const subtitle = getCurrentSubtitleStatus({ verbose: true });
  log("Subtitle read requested", {
    coreStatus: summarizeCoreStatus(),
    subtitleApi: summarizeSubtitleApi(),
    candidates: subtitle.candidates || [],
    debug: subtitle.debug || "",
  });

  if (!subtitle.available) {
    log("Subtitle not available", {
      message: subtitle.message,
      signature: subtitle.signature,
      debug: subtitle.debug || "",
    });
    return {
      ...subtitle,
      content: "",
    };
  }

  const readErrors = [];
  for (const candidate of subtitle.candidates || []) {
    const pseudoPath = `@sub/${candidate.id}`;
    log("Trying subtitle pseudo path", { pseudoPath, candidate });
    try {
      const content = file.read(pseudoPath);
      if (content && typeof content === "string") {
        log("Subtitle pseudo path read ok", {
          pseudoPath,
          id: candidate.id,
          length: content.length,
          preview: content.slice(0, 160),
        });
        return {
          ...subtitle,
          id: candidate.id,
          codec: candidate.codec,
          name: candidate.name,
          source: candidate.path,
          external: candidate.external,
          content,
        };
      }
      readErrors.push(`${pseudoPath}: empty`);
      log("Subtitle pseudo path read empty", { pseudoPath, id: candidate.id });
    } catch (error) {
      readErrors.push(`${pseudoPath}: ${error}`);
      log("Subtitle pseudo path read failed", { pseudoPath, id: candidate.id, error: String(error) });
    }

    if (candidate.path) {
      log("Trying subtitle file path", { path: candidate.path, candidate });
      try {
        const content = file.read(candidate.path);
        if (content && typeof content === "string") {
          log("Subtitle file path read ok", {
            path: candidate.path,
            id: candidate.id,
            length: content.length,
            preview: content.slice(0, 160),
          });
          return {
            ...subtitle,
            id: candidate.id,
            codec: candidate.codec,
            name: candidate.name,
            source: candidate.path,
            external: candidate.external,
            content,
          };
        }
        readErrors.push(`${candidate.path}: empty`);
        log("Subtitle file path read empty", { path: candidate.path, id: candidate.id });
      } catch (error) {
        readErrors.push(`${candidate.path}: ${error}`);
        log("Subtitle file path read failed", { path: candidate.path, id: candidate.id, error: String(error) });
      }
    }
  }

  log("Subtitle read failed for all candidates", {
    signature: subtitle.signature,
    readErrors,
    debug: subtitle.debug || "",
  });

  return {
    ...subtitle,
    available: false,
    content: "",
    message: "识别到了字幕轨，但无法读取字幕内容。请确认当前字幕是本地 SRT 文件。",
    debug: `${subtitle.debug}\nread=${readErrors.join(" | ")}`,
  };
}

function parseGoogleTranslateResponse(response) {
  let data = response.data;
  if (!data && response.text) {
    data = JSON.parse(response.text);
  }

  if (!Array.isArray(data) || !Array.isArray(data[0])) {
    throw new Error("Google Translate 返回格式不符合预期");
  }

  return data[0]
    .map((part) => (Array.isArray(part) ? part[0] : ""))
    .filter(Boolean)
    .join("")
    .trim();
}

async function translateEnglishText(word) {
  if (!word) {
    throw new Error("请选择一个英文单词");
  }

  const url =
    "https://translate.googleapis.com/translate_a/single" +
    `?client=gtx&sl=en&tl=zh-CN&dt=t&ie=UTF-8&oe=UTF-8&q=${encodeURIComponent(word)}`;
  const response = await http.get(url, {
    headers: {
      "User-Agent": "IINA English Subtitle Learner",
    },
    params: {},
  });

  if (response.statusCode < 200 || response.statusCode >= 300) {
    throw new Error(`Google Translate 请求失败：${response.statusCode} ${response.reason || ""}`);
  }

  const translation = parseGoogleTranslateResponse(response);
  if (!translation) {
    throw new Error("Google Translate 未返回中文释义");
  }

  return translation;
}

async function translateWord(params) {
  const word = normalizeWord(params && params.word);
  const translation = await translateEnglishText(word);
  return {
    word,
    translation,
  };
}

async function lookupWord(params) {
  const word = normalizeWord(params && params.word);
  const example = normalizeExample(params && params.example);
  const translation = await translateEnglishText(word);

  const entries = getVocabularyEntries();
  const existing = entries[word] || {
    word,
    translation,
    examples: [],
  };
  if (!existing.translation) {
    existing.translation = translation;
  }
  if (example && !existing.examples.includes(example)) {
    existing.examples.push(example);
  }
  entries[word] = existing;
  saveVocabularyEntries(entries);

  return {
    word,
    translation: existing.translation,
    examples: existing.examples,
    vocabulary: entries,
  };
}

function removeVocabularyWord(params) {
  const word = normalizeWord(params && params.word);
  if (!word) {
    throw new Error("请选择要取消收藏的单词");
  }

  const entries = getVocabularyEntries();
  delete entries[word];
  saveVocabularyEntries(entries);

  return {
    word,
    vocabulary: entries,
  };
}

function buildFavoriteLineKey(params) {
  const explicitKey = normalizeLineKey(params && params.key);
  if (explicitKey) {
    return explicitKey;
  }

  const start = Number(params && params.start);
  const text = normalizeExample(params && params.text);
  const timePart = Number.isFinite(start) ? `t${Math.round(start * 1000)}` : "line";
  const textPart = normalizeLineKey(text.toLowerCase()).slice(0, 48);
  return normalizeLineKey(`${timePart}-${textPart}`);
}

function toggleFavoriteLine(params) {
  const text = normalizeExample(params && params.text);
  if (!text) {
    throw new Error("没有可收藏的台词");
  }

  const key = buildFavoriteLineKey(params);
  const entries = getFavoriteLineEntries();
  const exists = Boolean(entries[key]);

  if (exists) {
    delete entries[key];
  } else {
    entries[key] = {
      key,
      time: escapeMarkdownLine(params && params.time),
      text,
    };
  }

  saveFavoriteLineEntries(entries);
  return {
    key,
    favorite: !exists,
    favorites: entries,
  };
}

function pausePlayback() {
  try {
    core.pause();
  } catch (error) {
    log("core.pause failed", { error: String(error) });
  }

  try {
    mpv.set("pause", true);
  } catch (error) {
    log("mpv pause set failed", { error: String(error) });
  }

  return getStatus();
}

function resumePlayback() {
  try {
    core.resume();
  } catch (error) {
    log("core.resume failed", { error: String(error) });
  }

  try {
    mpv.set("pause", false);
  } catch (error) {
    log("mpv pause unset failed", { error: String(error) });
  }

  return getStatus();
}

function pronounceWord(params) {
  const word = normalizeWord(params && params.word);
  if (!word) {
    throw new Error("请选择一个英文单词");
  }

  if (!utils || typeof utils.exec !== "function") {
    throw new Error("当前 IINA 版本不支持本地发音命令");
  }

  utils.exec("/usr/bin/say", ["-v", "Samantha", word]);
  return true;
}

function resetVideoLayoutFromPreviousBuild() {
  const resets = {
    "video-margin-ratio-right": 0,
    "video-margin-ratio-left": 0,
    "video-align-x": 0,
  };

  Object.keys(resets).forEach((name) => {
    [name, `options/${name}`, `file-local-options/${name}`].forEach((property) => {
      try {
        mpv.set(property, resets[name]);
      } catch (error) {
        log("Video layout reset skipped", { property, error: String(error) });
      }
    });
  });
}

function summarizeRpcResult(method, result) {
  if (method === "getCurrentSubtitle" && result) {
    return {
      ...result,
      candidates: result.candidates || [],
      content: result.content ? `[${result.content.length} chars]` : "",
    };
  }

  if (method === "getStatus" && result) {
    return {
      position: result.position,
      duration: result.duration,
      paused: result.paused,
      idle: result.idle,
      subtitle: result.subtitle
        ? {
            available: result.subtitle.available,
            signature: result.subtitle.signature,
            message: result.subtitle.message,
            debug: result.subtitle.debug,
          }
        : null,
    };
  }

  if (method === "getDebugLog") {
    return "[debug log text]";
  }

  return result;
}

function shouldHandleMessage(message, channel) {
  const id = message && message.id;
  const method = message && message.method;
  const key = `${id}:${method}`;
  const now = Date.now();

  Object.keys(handledMessages).forEach((item) => {
    if (now - handledMessages[item] > 10000) {
      delete handledMessages[item];
    }
  });

  if (id === undefined || !method) {
    log("Ignoring malformed RPC message", { channel, message });
    return false;
  }

  if (handledMessages[key]) {
    log("Ignoring duplicate RPC message", { channel, id, method });
    return false;
  }

  handledMessages[key] = now;
  return true;
}

function handleRequest(message, channel) {
  const { id, method, params } = message || {};
  if (!shouldHandleMessage(message, channel || "unknown")) {
    return;
  }

  if (!["getStatus"].includes(method)) {
    log("RPC request", { channel: channel || "unknown", id, method, params });
  }

  Promise.resolve()
    .then(async () => {
      switch (method) {
        case "getCurrentSubtitle":
          return getCurrentSubtitle();
        case "getStatus":
          return getStatus();
        case "seekTo":
          core.seekTo(Number(params.seconds) || 0);
          return getStatus();
        case "pause":
          return pausePlayback();
        case "resume":
          return resumePlayback();
        case "translateWord":
          return translateWord(params);
        case "lookupWord":
          return lookupWord(params);
        case "removeVocabularyWord":
          return removeVocabularyWord(params);
        case "getFavoriteLines":
          return getFavoriteLineEntries();
        case "toggleFavoriteLine":
          return toggleFavoriteLine(params);
        case "pronounceWord":
          return pronounceWord(params);
        case "getVocabulary":
          return getVocabularyEntries();
        case "getPreferences":
          return loadPreferences();
        case "savePreferences":
          return savePreferences(params || {});
        case "openVocabulary":
          log("Open vocabulary requested", { target: "@data/", vocabularyPath: VOCAB_PATH });
          ensureVocabularyFile();
          try {
            if (utils && typeof utils.open === "function") {
              const target = typeof utils.resolvePath === "function" ? utils.resolvePath("@data/") : "@data/";
              utils.open(target);
              log("utils.open called", { target });
            } else {
              file.showInFinder("@data/");
              log("showInFinder called", { target: "@data/" });
            }
            return {
              ok: true,
              target: "@data/",
              note: "IINA accepted request to open @data/.",
            };
          } catch (error) {
            log("open vocabulary primary method failed", { target: "@data/", error: String(error) });
            try {
              file.showInFinder("@data/");
              log("showInFinder fallback called", { target: "@data/" });
              return {
                ok: true,
                target: "@data/",
                note: "IINA accepted showInFinder fallback.",
              };
            } catch (fallbackError) {
              log("showInFinder fallback failed", { target: "@data/", error: String(fallbackError) });
              throw fallbackError;
            }
          }
        case "getDebugLog":
          return getDebugLog();
        case "clearDebugLog":
          return clearDebugLog();
        default:
          throw new Error(`未知方法：${method}`);
      }
    })
    .then((result) => {
      if (!["getStatus"].includes(method)) {
        log("RPC result", { channel: channel || "unknown", id, method, result: summarizeRpcResult(method, result) });
      }
      sidebar.postMessage("rpc-response", { id, result });
    })
    .catch((error) => {
      log("RPC failed", { channel: channel || "unknown", id, method, error: error && error.message ? error.message : String(error) });
      console.error(error);
      sidebar.postMessage("rpc-response", {
        id,
        error: error && error.message ? error.message : String(error),
      });
    });
}

function registerRpcHandlers() {
  rpcRegisterCount += 1;
  const generation = rpcRegisterCount;

  try {
    if (sidebar && typeof sidebar.onMessage === "function") {
      sidebar.onMessage("rpc-request", (message) => handleRequest(message, "sidebar.onMessage"));
      log("RPC channel registered", { channel: "sidebar.onMessage", generation });
    } else {
      log("RPC channel unavailable", { channel: "sidebar.onMessage", generation, type: typeof (sidebar && sidebar.onMessage) });
    }
  } catch (error) {
    log("RPC channel registration failed", { channel: "sidebar.onMessage", generation, error: String(error) });
  }

  try {
    if (typeof iina.onMessage === "function") {
      iina.onMessage("rpc-request", (message) => handleRequest(message, "iina.onMessage"));
      log("RPC channel registered", { channel: "iina.onMessage", generation });
    } else {
      log("RPC channel unavailable", { channel: "iina.onMessage", generation, type: typeof iina.onMessage });
    }
  } catch (error) {
    log("RPC channel registration failed", { channel: "iina.onMessage", generation, error: String(error) });
  }
}

function loadSidebar() {
  try {
    sidebar.loadFile("sidebar/index.html");
    registerRpcHandlers();
    sidebar.postMessage("status", getStatus());
    log("Sidebar loaded");
  } catch (error) {
    log(`Sidebar load deferred: ${error}`);
  }
}

event.on("iina.window-loaded", () => {
  resetVideoLayoutFromPreviousBuild();
  loadSidebar();
});

menu.addItem(
  menu.item(
    "Show Subtitle Learner",
    () => {
      loadSidebar();
      sidebar.show();
    },
    { keyBinding: "Meta+Shift+S" },
  ),
);

menu.addItem(
  menu.item("Open Vocabulary Folder", () => {
    handleRequest(
      {
        id: `menu-open-vocab-${Date.now()}`,
        method: "openVocabulary",
        params: {},
      },
      "menu",
    );
  }),
);

setInterval(() => {
  try {
    sidebar.postMessage("status", getStatus());
  } catch (error) {
    console.error(error);
  }
}, 300);

resetVideoLayoutFromPreviousBuild();
loadSidebar();
log("Plugin started");
