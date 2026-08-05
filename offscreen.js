// Runs inside the offscreen document. This is the only context in an MV3
// extension where MediaRecorder / getUserMedia with chromeMediaSource work,
// since it provides the DOM/media APIs a service worker lacks.

import { saveRecording } from "./idb.js";

let mediaRecorder = null;
let recordedChunks = [];
let sourceStream = null;
let micStream = null;
let audioContext = null;

chrome.runtime.onMessage.addListener((message) => {
  if (message.target !== "offscreen") return;
  if (message.type === "start-recording") {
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

async function startRecording({ streamId, mode, includeMic, canRequestAudioTrack }) {
  if (mediaRecorder) return; // already recording, ignore duplicate start

  const chromeMediaSource = mode === "tab" ? "tab" : "desktop";
  const videoConstraint = { mandatory: { chromeMediaSource, chromeMediaSourceId: streamId } };
  const audioConstraint = { mandatory: { chromeMediaSource, chromeMediaSourceId: streamId } };

  // For desktop capture, Chrome's picker tells us up front (canRequestAudioTrack)
  // whether the chosen screen/window/tab can provide audio at all — e.g. most
  // "Window" and many "Entire Screen" picks cannot. Skip straight to
  // video-only in that case: a doomed combined audio+video request can burn
  // the one-time-use streamId on some Chrome versions even though it fails,
  // leaving the subsequent video-only retry with nothing to attach to.
  const shouldTryAudio = mode === "tab" || canRequestAudioTrack !== false;

  if (shouldTryAudio) {
    try {
      sourceStream = await navigator.mediaDevices.getUserMedia({
        video: videoConstraint,
        audio: audioConstraint,
      });
    } catch (e) {
      // Source may not actually expose an audio track — fall back to video-only.
      sourceStream = await navigator.mediaDevices.getUserMedia({ video: videoConstraint });
    }
  } else {
    sourceStream = await navigator.mediaDevices.getUserMedia({ video: videoConstraint });
  }

  if (includeMic) {
    try {
      micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      micStream = null; // mic denied/unavailable — continue without it
    }
  }

  const videoTrack = sourceStream.getVideoTracks()[0];
  const sourceAudioTrack = sourceStream.getAudioTracks()[0];

  let finalStream;
  if (sourceAudioTrack || micStream) {
    audioContext = new AudioContext();
    const destination = audioContext.createMediaStreamDestination();

    if (sourceAudioTrack) {
      const src = audioContext.createMediaStreamSource(new MediaStream([sourceAudioTrack]));
      src.connect(destination);
      if (mode === "tab") {
        // Route the captured tab audio back to speakers, otherwise the tab
        // goes silent for the user while it's being captured.
        src.connect(audioContext.destination);
      }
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
