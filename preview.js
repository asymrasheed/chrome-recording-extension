import { getRecording, deleteRecording } from "./idb.js";

const playerView = document.getElementById("player-view");
const emptyView = document.getElementById("empty-view");
const player = document.getElementById("player");
const formatGroup = document.getElementById("format-group");
const qualityGroup = document.getElementById("quality-group");
const audioToggleLabel = document.getElementById("audio-toggle-label");
const audioCheckbox = document.getElementById("audio-checkbox");
const audioToggleText = document.getElementById("audio-toggle-text");
const downloadBtn = document.getElementById("download-btn");
const discardBtn = document.getElementById("discard-btn");
const progressRow = document.getElementById("progress-row");
const progressFill = document.getElementById("progress-fill");
const progressLabel = document.getElementById("progress-label");
const exportNote = document.getElementById("export-note");

const markInBtn = document.getElementById("mark-in-btn");
const markOutBtn = document.getElementById("mark-out-btn");
const markInLabel = document.getElementById("mark-in-label");
const markOutLabel = document.getElementById("mark-out-label");
const addClipBtn = document.getElementById("add-clip-btn");
const clipList = document.getElementById("clip-list");
const clipSummary = document.getElementById("clip-summary");
const clipClearBtn = document.getElementById("clip-clear-btn");

const WEBM_CANDIDATES = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
const MP4_CANDIDATES = [
  "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
  "video/mp4;codecs=h264,aac",
  "video/mp4",
];

function pickSupportedMime(candidates) {
  if (typeof MediaRecorder === "undefined") return null;
  return candidates.find((m) => MediaRecorder.isTypeSupported(m)) || null;
}

const webmMime = pickSupportedMime(WEBM_CANDIDATES);
const mp4Mime = pickSupportedMime(MP4_CANDIDATES);

const id = new URLSearchParams(location.search).get("id");

let originalBlob = null;
let objectUrl = null;
let hasAudioSource = false;
let sourceDuration = 0;
let exporting = false;

let pendingIn = null;
let pendingOut = null;

const state = { format: "webm", quality: "original", includeAudio: true, clips: [] };

// ---------- helpers ----------

function formatTime(seconds) {
  if (!Number.isFinite(seconds)) return "--:--";
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  const rem = Math.floor(s % 60);
  return `${m}:${String(rem).padStart(2, "0")}`;
}

function showEmpty() {
  playerView.classList.add("hidden");
  emptyView.classList.remove("hidden");
}

function setNote(message, isError = false) {
  if (!message) {
    exportNote.classList.add("hidden");
    exportNote.textContent = "";
    return;
  }
  exportNote.textContent = message;
  exportNote.classList.toggle("error", isError);
  exportNote.classList.remove("hidden");
}

function setProgress(fraction, label) {
  progressRow.classList.remove("hidden");
  progressFill.style.width = `${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%`;
  progressLabel.textContent = label;
}

function hideProgress() {
  progressRow.classList.add("hidden");
  progressFill.style.width = "0%";
}

// ---------- format / quality / audio controls ----------

function refreshAudioToggle() {
  const disabled = state.format === "gif" || !hasAudioSource;
  audioCheckbox.disabled = disabled;
  audioToggleLabel.classList.toggle("disabled", disabled);
  audioToggleText.textContent =
    state.format === "gif" ? "Audio isn't supported in GIFs" : "Include audio";
  if (state.format === "gif" || !hasAudioSource) {
    audioCheckbox.checked = false;
  }
}

function refreshFormatButtons() {
  formatGroup.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.format === state.format);
  });
  const mp4Btn = formatGroup.querySelector('[data-format="mp4"]');
  if (!mp4Mime) {
    mp4Btn.disabled = true;
    mp4Btn.title = "MP4 recording isn't supported by this browser.";
  }
}

function refreshQualityButtons() {
  qualityGroup.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.quality === state.quality);
  });
}

formatGroup.addEventListener("click", (e) => {
  const btn = e.target.closest(".seg-btn");
  if (!btn || btn.disabled) return;
  state.format = btn.dataset.format;
  refreshFormatButtons();
  refreshAudioToggle();
  setNote(
    state.format === "gif"
      ? "GIF export is capped at 30s of selected content. Original quality favors best colors/detail and can take a while to encode; use Compressed for a faster, smaller file."
      : ""
  );
});

qualityGroup.addEventListener("click", (e) => {
  const btn = e.target.closest(".seg-btn");
  if (!btn || btn.disabled) return;
  state.quality = btn.dataset.quality;
  refreshQualityButtons();
});

audioCheckbox.addEventListener("change", () => {
  state.includeAudio = audioCheckbox.checked;
});

// ---------- clip marking (mark in / mark out / add / remove / clear) ----------

function refreshMarkLabels() {
  markInLabel.textContent = pendingIn == null ? "--:--" : formatTime(pendingIn);
  markOutLabel.textContent = pendingOut == null ? "--:--" : formatTime(pendingOut);
  addClipBtn.disabled = !(pendingIn != null && pendingOut != null && pendingOut - pendingIn > 0.15);
}

markInBtn.addEventListener("click", () => {
  pendingIn = player.currentTime;
  refreshMarkLabels();
});

markOutBtn.addEventListener("click", () => {
  pendingOut = player.currentTime;
  refreshMarkLabels();
});

addClipBtn.addEventListener("click", () => {
  if (pendingIn == null || pendingOut == null) return;
  const start = Math.min(pendingIn, pendingOut);
  const end = Math.max(pendingIn, pendingOut);
  if (end - start <= 0.15) return;
  state.clips.push({ start, end });
  normalizeClips();
  pendingIn = null;
  pendingOut = null;
  refreshMarkLabels();
  renderClipList();
});

clipClearBtn.addEventListener("click", () => {
  state.clips = [];
  renderClipList();
});

function normalizeClips() {
  state.clips.sort((a, b) => a.start - b.start);
  const merged = [];
  for (const seg of state.clips) {
    const last = merged[merged.length - 1];
    if (last && seg.start <= last.end + 0.05) {
      last.end = Math.max(last.end, seg.end);
    } else {
      merged.push({ start: seg.start, end: seg.end });
    }
  }
  state.clips = merged;
}

function removeClip(index) {
  state.clips.splice(index, 1);
  renderClipList();
}

function renderClipList() {
  clipList.innerHTML = "";
  state.clips.forEach((seg, i) => {
    const li = document.createElement("li");
    const label = document.createElement("span");
    label.innerHTML = `<span class="clip-index">#${i + 1}</span>${formatTime(seg.start)} – ${formatTime(
      seg.end
    )} <span style="color:#6d6f7c">(${formatTime(seg.end - seg.start)})</span>`;
    const removeBtn = document.createElement("button");
    removeBtn.className = "mini-btn";
    removeBtn.textContent = "Remove";
    removeBtn.type = "button";
    removeBtn.addEventListener("click", () => removeClip(i));
    li.appendChild(label);
    li.appendChild(removeBtn);
    clipList.appendChild(li);
  });

  clipClearBtn.classList.toggle("hidden", state.clips.length === 0);

  if (state.clips.length === 0) {
    clipSummary.textContent = `Full recording will be exported (${formatTime(sourceDuration)})`;
  } else {
    const total = state.clips.reduce((sum, s) => sum + (s.end - s.start), 0);
    clipSummary.textContent = `${state.clips.length} clip${
      state.clips.length > 1 ? "s" : ""
    } selected — ${formatTime(total)} total`;
  }
}

function effectiveSegments() {
  if (state.clips.length === 0) return [{ start: 0, end: sourceDuration }];
  return state.clips;
}

// ---------- init ----------

async function init() {
  if (!id) {
    showEmpty();
    return;
  }

  const record = await getRecording(id).catch(() => null);
  if (!record || !record.blob) {
    showEmpty();
    return;
  }

  originalBlob = record.blob;
  objectUrl = URL.createObjectURL(originalBlob);
  player.src = objectUrl;

  await new Promise((resolve) => {
    if (player.readyState >= 1) resolve();
    else player.addEventListener("loadedmetadata", resolve, { once: true });
  });

  sourceDuration = player.duration;
  hasAudioSource = detectHasAudio(player, record.hasAudio);
  state.includeAudio = hasAudioSource;
  audioCheckbox.checked = hasAudioSource;

  refreshFormatButtons();
  refreshQualityButtons();
  refreshAudioToggle();
  refreshMarkLabels();
  renderClipList();
}

function detectHasAudio(videoEl, fallback) {
  try {
    const tracks = videoEl.captureStream().getAudioTracks();
    return tracks.length > 0;
  } catch (e) {
    return !!fallback;
  }
}

function timestampedName(ext, suffix = "") {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `recording-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(
    d.getHours()
  )}${pad(d.getMinutes())}${pad(d.getSeconds())}${suffix}.${ext}`;
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function createSinkVideo(src) {
  const v = document.createElement("video");
  v.src = src;
  v.muted = true; // avoid audible double playback; captureStream still taps decoded audio
  v.playsInline = true;
  v.style.position = "fixed";
  v.style.left = "-9999px";
  v.style.top = "0";
  v.style.width = "2px";
  v.style.height = "2px";
  v.style.opacity = "0.01";
  document.body.appendChild(v);
  return v;
}

function seekTo(video, t) {
  return new Promise((resolve) => {
    const onSeeked = () => {
      video.removeEventListener("seeked", onSeeked);
      resolve();
    };
    video.addEventListener("seeked", onSeeked);
    video.currentTime = Math.min(Math.max(0, t), Math.max(0, video.duration - 0.001));
  });
}

function bitrateFor(width, height, fps) {
  const bpp = 0.06;
  const bitrate = Math.round(width * height * fps * bpp);
  return Math.min(4_000_000, Math.max(300_000, bitrate));
}

// ---------- video/mp4 export (plays each selected segment into one continuous recording) ----------

async function exportVideo(format, quality, includeAudio, segments) {
  const targetMime = format === "mp4" ? mp4Mime : webmMime;
  const outputType = format === "mp4" ? "video/mp4" : "video/webm";
  const isFullRange =
    segments.length === 1 && segments[0].start <= 0.05 && segments[0].end >= sourceDuration - 0.05;

  // Fast path: no re-encode needed at all, hand back the original bytes untouched.
  if (format === "webm" && quality === "original" && includeAudio === hasAudioSource && isFullRange) {
    setProgress(1, "Ready");
    return originalBlob;
  }

  const sink = createSinkVideo(objectUrl);
  await new Promise((resolve, reject) => {
    sink.addEventListener("loadedmetadata", resolve, { once: true });
    sink.addEventListener("error", () => reject(new Error("Could not load source video.")), {
      once: true,
    });
  });

  let stream;
  let canvas = null;
  let stopDrawing = false;

  if (quality === "compressed") {
    const scale = Math.min(1, 1280 / sink.videoWidth);
    const width = Math.round(sink.videoWidth * scale);
    const height = Math.round(sink.videoHeight * scale);
    const fps = 24;

    canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");

    stream = canvas.captureStream(fps);

    if (includeAudio) {
      const audioTrack = sink.captureStream().getAudioTracks()[0];
      if (audioTrack) stream.addTrack(audioTrack);
    }

    const draw = () => {
      if (stopDrawing) return;
      ctx.drawImage(sink, 0, 0, width, height);
      requestAnimationFrame(draw);
    };
    requestAnimationFrame(draw);
  } else {
    stream = sink.captureStream();
    if (!includeAudio) {
      stream.getAudioTracks().forEach((t) => {
        stream.removeTrack(t);
        t.stop();
      });
    }
  }

  const recorderOptions = targetMime ? { mimeType: targetMime } : undefined;
  if (quality === "compressed" && recorderOptions) {
    recorderOptions.videoBitsPerSecond = bitrateFor(canvas.width, canvas.height, 24);
    if (includeAudio) recorderOptions.audioBitsPerSecond = 64000;
  }

  const chunks = [];
  const recorder = new MediaRecorder(stream, recorderOptions);
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const done = new Promise((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: outputType }));
    recorder.onerror = (e) => reject(e.error || new Error("Recording failed during export."));
  });

  const totalDuration = segments.reduce((sum, s) => sum + (s.end - s.start), 0);
  let elapsedBefore = 0;

  recorder.start();

  for (const seg of segments) {
    await seekTo(sink, seg.start);
    await sink.play();
    await new Promise((resolve) => {
      const onTime = () => {
        const clamped = Math.min(sink.currentTime, seg.end);
        setProgress((elapsedBefore + (clamped - seg.start)) / totalDuration, "Converting…");
        if (sink.currentTime >= seg.end - 0.03 || sink.ended) {
          sink.removeEventListener("timeupdate", onTime);
          sink.pause();
          resolve();
        }
      };
      sink.addEventListener("timeupdate", onTime);
    });
    elapsedBefore += seg.end - seg.start;
  }

  stopDrawing = true;
  recorder.stop();
  stream.getTracks().forEach((t) => t.stop());
  sink.remove();

  return done;
}

// ---------- GIF export (frame-sampled, capped at 30s of selected content) ----------

async function exportGif(quality, segments) {
  if (!window.GIF) throw new Error("GIF encoder failed to load.");

  const sink = createSinkVideo(objectUrl);
  await new Promise((resolve, reject) => {
    sink.addEventListener("loadedmetadata", resolve, { once: true });
    sink.addEventListener("error", () => reject(new Error("Could not load source video.")), {
      once: true,
    });
  });

  const maxWidth = quality === "compressed" ? 360 : 720;
  const fps = quality === "compressed" ? 10 : 15;
  const gifQuality = quality === "compressed" ? 10 : 1; // gif.js: 1 = best color quantization, slowest
  const maxTotalFrames = 30 * fps;

  const scale = Math.min(1, maxWidth / sink.videoWidth);
  const width = Math.round(sink.videoWidth * scale);
  const height = Math.round(sink.videoHeight * scale);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });

  const gif = new window.GIF({
    workers: 2,
    quality: gifQuality,
    width,
    height,
    workerScript: chrome.runtime.getURL("libs/gif.worker.js"),
  });

  const timestamps = [];
  for (const seg of segments) {
    for (let t = seg.start; t < seg.end; t += 1 / fps) {
      timestamps.push(t);
      if (timestamps.length >= maxTotalFrames) break;
    }
    if (timestamps.length >= maxTotalFrames) break;
  }
  if (timestamps.length === 0) timestamps.push(segments[0].start);

  const truncated =
    timestamps.length >= maxTotalFrames &&
    segments.reduce((sum, s) => sum + (s.end - s.start), 0) > 30;
  if (truncated) {
    setNote("Selected content exceeds 30s — the GIF was trimmed to the first 30 seconds of it.");
  }

  for (let i = 0; i < timestamps.length; i++) {
    await seekTo(sink, timestamps[i]);
    ctx.drawImage(sink, 0, 0, width, height);
    gif.addFrame(ctx, { copy: true, delay: 1000 / fps });
    setProgress(((i + 1) / timestamps.length) * 0.85, "Sampling frames…");
  }

  sink.remove();

  return new Promise((resolve, reject) => {
    gif.on("progress", (p) => setProgress(0.85 + p * 0.15, "Encoding GIF…"));
    gif.on("finished", (blob) => resolve(blob));
    gif.on("abort", () => reject(new Error("GIF export was aborted.")));
    gif.render();
  });
}

// ---------- download / discard ----------

downloadBtn.addEventListener("click", async () => {
  if (exporting) return;
  exporting = true;
  downloadBtn.disabled = true;
  discardBtn.disabled = true;
  setNote("");
  setProgress(0, "Preparing…");

  try {
    const segments = effectiveSegments();
    let blob;
    let filename;
    const suffix = state.quality === "compressed" ? "-compressed" : "";

    if (state.format === "gif") {
      blob = await exportGif(state.quality, segments);
      filename = timestampedName("gif", suffix);
    } else {
      blob = await exportVideo(
        state.format,
        state.quality,
        state.includeAudio && hasAudioSource,
        segments
      );
      filename = timestampedName(state.format, suffix);
    }

    triggerDownload(blob, filename);
    setProgress(1, "Done");
    setTimeout(hideProgress, 1200);
  } catch (err) {
    hideProgress();
    setNote(err.message || "Export failed.", true);
  } finally {
    exporting = false;
    downloadBtn.disabled = false;
    discardBtn.disabled = false;
  }
});

discardBtn.addEventListener("click", async () => {
  if (id) await deleteRecording(id).catch(() => {});
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  window.close();
});

window.addEventListener("beforeunload", () => {
  if (objectUrl) URL.revokeObjectURL(objectUrl);
});

init();
