// Service worker: owns recording state, drives tabCapture/desktopCapture,
// keeps the recorder tab (where MediaRecorder actually runs) alive, updates
// the toolbar badge, and opens the preview tab when a recording ends.
//
// The actual capture is consumed in a real (minimized, unfocused) browser
// tab rather than an offscreen document. Offscreen documents are the
// documented pattern and normally work, but consuming chromeMediaSource
// captures from one has proven unreliable in testing (AbortError: "Error
// starting tab capture" for both tab and desktop capture) — a real tab is
// the original, most battle-tested consumer for these APIs.

const RECORDER_URL = "recorder.html";

let recorderWindowId = null;
let recorderTabId = null;
let creatingRecorderTab = null;

async function ensureRecorderTab() {
  if (recorderTabId) {
    try {
      await chrome.tabs.get(recorderTabId);
      return recorderTabId;
    } catch (e) {
      recorderWindowId = null;
      recorderTabId = null;
    }
  }
  if (creatingRecorderTab) return creatingRecorderTab;

  creatingRecorderTab = (async () => {
    const win = await chrome.windows.create({
      url: chrome.runtime.getURL(RECORDER_URL),
      focused: false,
      type: "popup",
      state: "minimized",
    });
    recorderWindowId = win.id;
    recorderTabId = win.tabs[0].id;
    return recorderTabId;
  })();

  try {
    return await creatingRecorderTab;
  } finally {
    creatingRecorderTab = null;
  }
}

async function closeRecorderTab() {
  if (recorderWindowId != null) {
    await chrome.windows.remove(recorderWindowId).catch(() => {});
  }
  recorderWindowId = null;
  recorderTabId = null;
}

function updateBadge(recording) {
  if (recording) {
    chrome.action.setBadgeText({ text: "REC" });
    chrome.action.setBadgeBackgroundColor({ color: "#e53e3e" });
  } else {
    chrome.action.setBadgeText({ text: "" });
  }
}

async function broadcastStatus() {
  const status = await getStatus();
  chrome.runtime.sendMessage({ type: "status-update", data: status }).catch(() => {});
}

async function getStatus() {
  const { recording, mode, startedAt, lastError } = await chrome.storage.local.get([
    "recording",
    "mode",
    "startedAt",
    "lastError",
  ]);
  return {
    recording: !!recording,
    mode: mode || null,
    startedAt: startedAt || null,
    lastError: lastError || null,
  };
}

async function setStatus(partial) {
  if (partial.recording) partial.lastError = null;
  await chrome.storage.local.set(partial);
  updateBadge(!!partial.recording);
  await broadcastStatus();
}

async function startTabRecording(includeMic) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) throw new Error("No active tab found.");
  if (
    tab.url &&
    (tab.url.startsWith("chrome://") ||
      tab.url.startsWith("chrome-extension://") ||
      tab.url.startsWith("https://chrome.google.com/webstore"))
  ) {
    throw new Error("This page can't be recorded. Switch to a regular website tab first.");
  }

  // Stream IDs are short-lived and single-use — get the recorder tab (which
  // actually calls getUserMedia with it) ready *before* requesting one, so
  // there's minimal delay between issuing it and consuming it, and we can
  // pass its tab ID as the explicit consumer.
  const consumerTabId = await ensureRecorderTab();

  const streamId = await new Promise((resolve, reject) => {
    chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id, consumerTabId }, (id) => {
      if (chrome.runtime.lastError || !id) {
        reject(new Error(chrome.runtime.lastError?.message || "Could not capture this tab."));
      } else {
        resolve(id);
      }
    });
  });

  await chrome.runtime.sendMessage({
    type: "start-recording",
    target: "recorder",
    data: { streamId, mode: "tab", includeMic },
  });

  await setStatus({ recording: true, mode: "tab", startedAt: Date.now() });
}

async function startScreenRecording(includeMic) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  // See comment in startTabRecording — get the recorder tab ready before the
  // streamId exists so it can consume it immediately.
  await ensureRecorderTab();

  const { streamId, canRequestAudioTrack } = await new Promise((resolve, reject) => {
    const args = ["screen", "window", "tab"];
    const onPicked = (id, options) => {
      const lastError = chrome.runtime.lastError;
      if (lastError) {
        reject(new Error(lastError.message || "Screen capture failed to start."));
      } else if (!id) {
        reject(new Error("Screen selection was cancelled."));
      } else {
        resolve({ streamId: id, canRequestAudioTrack: !!options?.canRequestAudioTrack });
      }
    };
    if (tab) {
      chrome.desktopCapture.chooseDesktopMedia(args, tab, onPicked);
    } else {
      chrome.desktopCapture.chooseDesktopMedia(args, onPicked);
    }
  });

  await chrome.runtime.sendMessage({
    type: "start-recording",
    target: "recorder",
    data: { streamId, mode: "desktop", includeMic, canRequestAudioTrack },
  });

  await setStatus({ recording: true, mode: "desktop", startedAt: Date.now() });
}

async function stopRecording() {
  await chrome.runtime.sendMessage({ type: "stop-recording", target: "recorder" }).catch(() => {});
}

async function handleRecordingStopped(id) {
  await setStatus({ recording: false, mode: null, startedAt: null });
  await closeRecorderTab();
  if (id) {
    chrome.tabs.create({ url: chrome.runtime.getURL(`preview.html?id=${id}`) });
  }
}

async function handleRecordingError(message) {
  // The popup often isn't open anymore by the time this fires (a native
  // screen/window picker can steal focus and auto-close the popup), so the
  // broadcast below may have no listener. Persist the error too, so it's
  // shown the next time the popup opens instead of being lost silently.
  await chrome.storage.local.set({ lastError: message });
  await setStatus({ recording: false, mode: null, startedAt: null });
  await closeRecorderTab();
  chrome.runtime.sendMessage({ type: "recording-error", data: { message } }).catch(() => {});
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    switch (message.type) {
      case "start-tab-recording":
        try {
          await startTabRecording(message.includeMic);
          sendResponse({ ok: true });
        } catch (err) {
          sendResponse({ ok: false, error: err.message });
        }
        break;
      case "start-screen-recording":
        try {
          await startScreenRecording(message.includeMic);
          sendResponse({ ok: true });
        } catch (err) {
          sendResponse({ ok: false, error: err.message });
        }
        break;
      case "stop-recording":
        await stopRecording();
        sendResponse({ ok: true });
        break;
      case "get-status":
        sendResponse(await getStatus());
        break;
      case "recording-stopped":
        await handleRecordingStopped(message.data?.id);
        break;
      case "recording-error":
        await handleRecordingError(message.data?.message || "Recording failed.");
        break;
      default:
        break;
    }
  })();
  return true;
});
