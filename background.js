// Service worker: owns recording state, drives tabCapture/desktopCapture,
// keeps the offscreen document (where MediaRecorder actually runs) alive,
// updates the toolbar badge, and opens the preview tab when a recording ends.

const OFFSCREEN_URL = "offscreen.html";

let creatingOffscreenDocument = null;

async function hasOffscreenDocument() {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
  });
  return contexts.length > 0;
}

async function setupOffscreenDocument() {
  if (await hasOffscreenDocument()) return;
  if (creatingOffscreenDocument) {
    await creatingOffscreenDocument;
    return;
  }
  creatingOffscreenDocument = chrome.offscreen.createDocument({
    url: OFFSCREEN_URL,
    reasons: ["USER_MEDIA"],
    justification:
      "Capture tab/screen video+audio via getUserMedia and encode it with MediaRecorder.",
  });
  try {
    await creatingOffscreenDocument;
  } finally {
    creatingOffscreenDocument = null;
  }
}

async function closeOffscreenDocument() {
  if (await hasOffscreenDocument()) {
    await chrome.offscreen.closeDocument().catch(() => {});
  }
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

  // Stream IDs are short-lived and single-use — get the offscreen document
  // (which actually calls getUserMedia with it) ready *before* requesting
  // one, so there's minimal delay between issuing it and consuming it.
  await setupOffscreenDocument();

  const streamId = await new Promise((resolve, reject) => {
    chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id }, (id) => {
      if (chrome.runtime.lastError || !id) {
        reject(new Error(chrome.runtime.lastError?.message || "Could not capture this tab."));
      } else {
        resolve(id);
      }
    });
  });

  await chrome.runtime.sendMessage({
    type: "start-recording",
    target: "offscreen",
    data: { streamId, mode: "tab", includeMic },
  });

  await setStatus({ recording: true, mode: "tab", startedAt: Date.now() });
}

async function startScreenRecording(includeMic) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  // See comment in startTabRecording — get the offscreen document ready
  // before the streamId exists so it can consume it immediately.
  await setupOffscreenDocument();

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
    target: "offscreen",
    data: { streamId, mode: "desktop", includeMic, canRequestAudioTrack },
  });

  await setStatus({ recording: true, mode: "desktop", startedAt: Date.now() });
}

async function stopRecording() {
  await chrome.runtime.sendMessage({ type: "stop-recording", target: "offscreen" }).catch(() => {});
}

async function handleRecordingStopped(id) {
  await setStatus({ recording: false, mode: null, startedAt: null });
  await closeOffscreenDocument();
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
  await closeOffscreenDocument();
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
