// Runs inside recorder.html (a real, minimized browser tab created just for
// recording). This is where MediaRecorder / getUserMedia with
// chromeMediaSource actually run, since a service worker has no DOM/media
// APIs to do this itself. (Filename kept from an earlier offscreen-document
// version of this same logic — the code itself is host-agnostic.)

import { saveRecording } from "./idb.js";

let mediaRecorder = null;
let recordedChunks = [];
let sourceStream = null;
let micStream = null;
let audioContext = null;

// recorder.html?mode=window is the visible "record the whole browser" setup
// page; without it, this is the minimized page used for tab recording.
const params = new URLSearchParams(location.search);
const isWindowMode = params.get("mode") === "window";

chrome.runtime.onMessage.addListener((message) => {
  if (message.target !== "recorder") return;
  if (message.type === "start-recording") {
    if (isWindowMode) return; // tab recordings belong to the other page
    startRecording(message.data).catch((err) => {
      cleanup();
      chrome.runtime.sendMessage({
        type: "recording-error",
        data: { message: err.message || String(err) },
      });
    });
  } else if (message.type === "stop-recording") {
    stopRecording();
  }
});

async function startRecording({ streamId, includeMic }) {
  if (mediaRecorder) return; // already recording, ignore duplicate start

  const videoConstraint = { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: streamId } };
  const audioConstraint = { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: streamId } };

  // Requesting video AND audio together in one getUserMedia call with
  // chromeMediaSource constraints is a known trigger for a spurious
  // "AbortError: Error starting tab capture" on some Chrome versions, even
  // when the source has a perfectly good audio track. Request them as two
  // separate calls against the same streamId and merge the tracks ourselves.
  let videoOnlyStream;
  try {
    videoOnlyStream = await navigator.mediaDevices.getUserMedia({ video: videoConstraint });
  } catch (e) {
    throw new Error(`[video] ${e.name || "Error"}: ${e.message || e}`);
  }
  const videoTrack = videoOnlyStream.getVideoTracks()[0];

  let sourceAudioTrack = null;
  try {
    const audioOnlyStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint });
    sourceAudioTrack = audioOnlyStream.getAudioTracks()[0] || null;
  } catch (e) {
    console.warn(`[audio] ${e.name || "Error"}: ${e.message || e}`);
    sourceAudioTrack = null; // tab has no audio track — continue without it
  }

  sourceStream = new MediaStream([videoTrack, sourceAudioTrack].filter(Boolean));
  await recordSource({ includeMic, mode: "tab" });
}

async function startWindowRecording() {
  const { recording } = await chrome.runtime.sendMessage({ type: "get-status" });
  if (recording) throw new Error("Another recording is already in progress. Stop it first.");

  sourceStream = await navigator.mediaDevices.getDisplayMedia({
    video: { displaySurface: "window", frameRate: { ideal: 30 } },
    audio: true,
    windowAudio: "system", // offer sound for windows (ignored by older Chrome)
    monitorTypeSurfaces: "exclude",
  });
  await recordSource({ includeMic: params.get("mic") === "1", mode: "window" });
  await chrome.runtime.sendMessage({ type: "window-recording-started" });

  const win = await chrome.windows.getCurrent();
  await chrome.windows.update(win.id, { state: "minimized" });
}

// Records sourceStream, plus the mic if requested.
async function recordSource({ includeMic, mode }) {
  const videoTrack = sourceStream.getVideoTracks()[0];
  const sourceAudioTrack = sourceStream.getAudioTracks()[0] || null;

  if (includeMic) {
    try {
      micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      micStream = null; // mic denied/unavailable — continue without it
    }
  }

  let finalStream;
  if (sourceAudioTrack || micStream) {
    audioContext = new AudioContext();
    const destination = audioContext.createMediaStreamDestination();

    if (sourceAudioTrack) {
      const src = audioContext.createMediaStreamSource(new MediaStream([sourceAudioTrack]));
      src.connect(destination);
      // Route the captured tab audio back to speakers, otherwise the tab
      // goes silent for the user while it's being captured. Window capture
      // doesn't mute anything, so doing it there would cause an echo.
      if (mode === "tab") src.connect(audioContext.destination);
    }
    if (micStream) {
      audioContext.createMediaStreamSource(micStream).connect(destination);
    }

    const mixedAudioTrack = destination.stream.getAudioTracks()[0];
    finalStream = new MediaStream([videoTrack, mixedAudioTrack].filter(Boolean));
  } else {
    finalStream = new MediaStream([videoTrack]);
  }

  recordedChunks = [];
  const mimeType = "video/webm;codecs=vp9,opus";
  mediaRecorder = new MediaRecorder(
    finalStream,
    MediaRecorder.isTypeSupported(mimeType) ? { mimeType } : undefined
  );

  mediaRecorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) recordedChunks.push(e.data);
  };

  const hasAudio = finalStream.getAudioTracks().length > 0;

  mediaRecorder.onstop = async () => {
    const blob = new Blob(recordedChunks, { type: "video/webm" });
    recordedChunks = [];
    const id = crypto.randomUUID();
    try {
      await saveRecording(id, blob, { hasAudio, mode });
      chrome.runtime.sendMessage({ type: "recording-stopped", data: { id } });
    } catch (err) {
      chrome.runtime.sendMessage({
        type: "recording-error",
        data: { message: "Failed to save recording: " + err.message },
      });
    } finally {
      cleanup();
    }
  };

  // If the user stops sharing via Chrome's native "Stop sharing" bar/button.
  videoTrack.onended = () => {
    if (mediaRecorder && mediaRecorder.state !== "inactive") mediaRecorder.stop();
  };

  mediaRecorder.start();
}

function stopRecording() {
  if (mediaRecorder && mediaRecorder.state !== "inactive") {
    mediaRecorder.stop();
  } else {
    cleanup();
  }
}

function cleanup() {
  [sourceStream, micStream].forEach((s) => s && s.getTracks().forEach((t) => t.stop()));
  if (audioContext) {
    audioContext.close().catch(() => {});
    audioContext = null;
  }
  sourceStream = null;
  micStream = null;
  mediaRecorder = null;
}

if (isWindowMode) {
  const setupView = document.getElementById("setup-view");
  const activeView = document.getElementById("active-view");
  const chooseBtn = document.getElementById("choose-window-btn");
  const setupError = document.getElementById("setup-error");

  document.title = "Record Whole Browser";
  setupView.hidden = false;
  activeView.hidden = true;

  chooseBtn.addEventListener("click", async () => {
    chooseBtn.disabled = true;
    setupError.textContent = "";
    try {
      await startWindowRecording();
      setupView.hidden = true;
      activeView.hidden = false;
    } catch (err) {
      cleanup();
      // Dismissing the picker isn't an error, but an OS-level block is.
      const cancelled = err.name === "NotAllowedError" && !/system/i.test(err.message);
      if (!cancelled) setupError.textContent = `${err.name}: ${err.message}`;
    } finally {
      chooseBtn.disabled = false;
    }
  });
}
