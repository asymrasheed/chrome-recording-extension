// Service worker: owns recording state, drives tabCapture, keeps the
// recorder tab (where MediaRecorder actually runs) alive, updates the
// toolbar badge, and opens the preview tab when a recording ends.
//
// The actual capture is consumed in a real (minimized, unfocused) browser
// tab rather than an offscreen document. Offscreen documents are the
// documented pattern and normally work, but consuming chromeMediaSource
// captures from one has proven unreliable in testing — a real tab is the
// original, most battle-tested consumer for this API.
//
// Whole-browser recording uses getDisplayMedia() limited to windows. Entire
// screens are deliberately not offered: they were failing on hybrid-GPU
// (Optimus) laptops at the OS level, inside and outside this extension.
// getDisplayMedia() needs a click in the page that calls it, and the toolbar
// popup closes as soon as the picker opens, so recorder.html is opened
// visibly with a button, then minimizes itself once recording starts.

import { saveRecording } from "./idb.js";
import "./fake-background.js";

const RECORDER_URL = "recorder.html";
const DB_NAME = "recorder-db";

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

// Takes the window that reported in, since recorderWindowId is lost whenever
// Chrome suspends this service worker mid-recording.
async function closeRecorderTab(windowId = recorderWindowId) {
  if (windowId != null) {
    await chrome.windows.remove(windowId).catch(() => {});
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

function assertCapturableTab(tab) {
  if (!tab) throw new Error("No active tab found.");
  if (
    tab.url &&
    (tab.url.startsWith("chrome://") ||
      tab.url.startsWith("chrome-extension://") ||
      tab.url.startsWith("https://chrome.google.com/webstore"))
  ) {
    throw new Error("This page can't be captured. Switch to a regular website tab first.");
  }
}

async function startTabRecording(includeMic) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  assertCapturableTab(tab);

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
    data: { streamId, includeMic },
  });

  await setStatus({ recording: true, mode: "tab", startedAt: Date.now() });
}

async function openWindowRecorder(includeMic) {
  const { recording } = await getStatus();
  if (recording) throw new Error("A recording is already in progress.");

  // Replace any setup window left open from an earlier attempt.
  const baseUrl = chrome.runtime.getURL(RECORDER_URL) + "?mode=window";
  const contexts = await chrome.runtime.getContexts({ contextTypes: ["TAB"] });
  await Promise.all(
    contexts
      .filter((c) => c.documentUrl?.startsWith(baseUrl))
      .map((c) => chrome.windows.remove(c.windowId).catch(() => {}))
  );

  await chrome.windows.create({
    url: `${baseUrl}&mic=${includeMic ? 1 : 0}`,
    type: "popup",
    focused: true,
    width: 460,
    height: 360,
  });
}

async function stopRecording() {
  await chrome.runtime.sendMessage({ type: "stop-recording", target: "recorder" }).catch(() => {});
}

async function handleRecordingStopped(id, windowId) {
  await setStatus({ recording: false, mode: null, startedAt: null });
  await closeRecorderTab(windowId);
  if (id) {
    chrome.tabs.create({ url: chrome.runtime.getURL(`preview.html?id=${id}`) });
  }
}

async function handleRecordingError(message, windowId) {
  // The popup may not be open anymore by the time this fires, so the
  // broadcast below may have no listener. Persist the error too, so it's
  // shown the next time the popup opens instead of being lost silently.
  await chrome.storage.local.set({ lastError: message });
  await setStatus({ recording: false, mode: null, startedAt: null });
  await closeRecorderTab(windowId);
  chrome.runtime.sendMessage({ type: "recording-error", data: { message } }).catch(() => {});
}

function dataUrlToBlob(dataUrl) {
  const match = dataUrl.match(/^data:(.*?);base64,(.*)$/);
  if (!match) throw new Error("Unexpected screenshot image format.");
  const [, mime, base64] = match;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

async function captureTabScreenshot() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  assertCapturableTab(tab);

  const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
  const blob = dataUrlToBlob(dataUrl);

  const id = crypto.randomUUID();
  await saveRecording(id, blob, { kind: "screenshot-single" });
  chrome.tabs.create({ url: chrome.runtime.getURL(`screenshot.html?id=${id}`) });
}

// Injected into the page. Draws a drag-to-select overlay and resolves with
// the chosen rectangle (in CSS pixels, plus devicePixelRatio) once the user
// confirms, or null if they cancel. Must be fully self-contained — it runs
// in the page's isolated world, not sharing scope with background.js.
function regionSelectorInjected() {
  return new Promise((resolve) => {
    const dpr = window.devicePixelRatio || 1;

    const overlay = document.createElement("div");
    overlay.style.cssText =
      "position:fixed;inset:0;z-index:2147483647;cursor:crosshair;background:transparent;";

    const box = document.createElement("div");
    box.style.cssText =
      "position:fixed;display:none;z-index:2147483647;border:2px solid #5a67ff;" +
      "box-shadow:0 0 0 9999px rgba(0,0,0,0.45);pointer-events:none;";

    const hint = document.createElement("div");
    hint.textContent = "Drag to select an area — Esc to cancel";
    hint.style.cssText =
      "position:fixed;top:14px;left:50%;transform:translateX(-50%);background:#16171d;" +
      "color:#f0f0f5;padding:8px 16px;border-radius:8px;font:600 13px -apple-system,Segoe UI,Roboto,Arial,sans-serif;" +
      "z-index:2147483647;box-shadow:0 4px 18px rgba(0,0,0,0.45);pointer-events:none;";

    const controls = document.createElement("div");
    controls.style.cssText =
      "position:fixed;display:none;gap:8px;z-index:2147483647;font:600 12px -apple-system,Segoe UI,Roboto,Arial,sans-serif;";

    const captureBtn = document.createElement("button");
    captureBtn.type = "button";
    captureBtn.textContent = "Capture";
    captureBtn.style.cssText =
      "padding:7px 14px;border:none;border-radius:7px;background:#5a67ff;color:#fff;cursor:pointer;";

    const retryBtn = document.createElement("button");
    retryBtn.type = "button";
    retryBtn.textContent = "Retry";
    retryBtn.style.cssText =
      "padding:7px 14px;border:1px solid #454858;border-radius:7px;background:#232530;color:#e8e9ee;cursor:pointer;";

    controls.append(captureBtn, retryBtn);
    document.documentElement.append(overlay, box, hint, controls);

    let startX = 0;
    let startY = 0;
    let rect = null;
    let dragging = false;

    const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

    function updateBox(curX, curY) {
      const x = Math.min(startX, curX);
      const y = Math.min(startY, curY);
      box.style.left = x + "px";
      box.style.top = y + "px";
      box.style.width = Math.abs(curX - startX) + "px";
      box.style.height = Math.abs(curY - startY) + "px";
    }

    function cleanup() {
      overlay.remove();
      box.remove();
      hint.remove();
      controls.remove();
      document.removeEventListener("keydown", onKeyDown, true);
    }

    function finish(value) {
      cleanup();
      resolve(value);
    }

    function onKeyDown(e) {
      if (e.key === "Escape") {
        e.preventDefault();
        finish(null);
      }
    }
    document.addEventListener("keydown", onKeyDown, true);

    overlay.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      controls.style.display = "none";
      box.style.display = "block";
      updateBox(e.clientX, e.clientY);
      e.preventDefault();
    });

    overlay.addEventListener("mousemove", (e) => {
      if (dragging) updateBox(e.clientX, e.clientY);
    });

    window.addEventListener("mouseup", (e) => {
      if (!dragging) return;
      dragging = false;
      const x = clamp(Math.min(startX, e.clientX), 0, window.innerWidth);
      const y = clamp(Math.min(startY, e.clientY), 0, window.innerHeight);
      const w = clamp(Math.abs(e.clientX - startX), 0, window.innerWidth - x);
      const h = clamp(Math.abs(e.clientY - startY), 0, window.innerHeight - y);
      if (w < 6 || h < 6) {
        box.style.display = "none";
        rect = null;
        return;
      }
      rect = { x, y, width: w, height: h };
      controls.style.left = clamp(x + w - 150, 4, window.innerWidth - 154) + "px";
      controls.style.top = clamp(y + h + 10, 4, window.innerHeight - 44) + "px";
      controls.style.display = "flex";
    });

    captureBtn.addEventListener("click", () => {
      if (rect) finish({ ...rect, dpr });
    });
    retryBtn.addEventListener("click", () => {
      box.style.display = "none";
      controls.style.display = "none";
      rect = null;
    });
  });
}

async function captureAreaScreenshot() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  assertCapturableTab(tab);

  const [{ result: selection }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: regionSelectorInjected,
  });

  if (!selection) return { cancelled: true };

  const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
  const bitmap = await createImageBitmap(dataUrlToBlob(dataUrl));

  const dpr = selection.dpr || 1;
  const sx = Math.round(selection.x * dpr);
  const sy = Math.round(selection.y * dpr);
  const sw = Math.round(selection.width * dpr);
  const sh = Math.round(selection.height * dpr);

  const canvas = new OffscreenCanvas(sw, sh);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, sw, sh);
  const croppedBlob = await canvas.convertToBlob({ type: "image/png" });

  const id = crypto.randomUUID();
  await saveRecording(id, croppedBlob, { kind: "screenshot-single" });
  chrome.tabs.create({ url: chrome.runtime.getURL(`screenshot.html?id=${id}`) });
  return { cancelled: false };
}

// --- Full-page screenshot -------------------------------------------------
// The functions down to restoreFullPage() are injected into the page, so each
// must be self-contained. They find "the scroller" again through a data
// attribute, since DOM nodes can't be passed between executeScript calls.

// Applied while capturing. Sticky elements go back to their natural place in
// the page; fixed ones are hidden once the first frame has shown them.
const FULLPAGE_CSS = `
  * { scroll-behavior: auto !important; scroll-snap-type: none !important; }
  [data-ext-fullpage-pin="sticky"] { position: relative !important; inset: auto !important; }
  [data-ext-fullpage-pin="fixed"], [data-ext-fullpage-pin="fixed"] * {
    visibility: hidden !important; transition: none !important; animation: none !important;
  }
`;

// Most pages scroll via the document, but app-style layouts scroll an inner
// container instead. Picks the right one, then scrolls through it once so
// lazy-loaded content exists (and has its final height) before capturing.
async function prepareFullPage() {
  const docScroller = document.scrollingElement || document.documentElement;
  const originalDocScrollTop = docScroller.scrollTop;
  const docOverflow = docScroller.scrollHeight - docScroller.clientHeight;
  let scroller = docScroller;

  if (docOverflow < window.innerHeight * 0.25) {
    let bestScore = 0;
    for (const el of document.body ? document.body.querySelectorAll("*") : []) {
      const overflow = el.scrollHeight - el.clientHeight;
      if (overflow <= Math.max(40, docOverflow) || el.clientHeight <= window.innerHeight * 0.4) continue;
      if (!/auto|scroll|overlay/.test(getComputedStyle(el).overflowY)) continue;
      const score = overflow * el.clientWidth;
      if (score > bestScore) {
        bestScore = score;
        scroller = el;
      }
    }
  }
  scroller.setAttribute("data-ext-fullpage-scroller", "1");
  const originalScrollTop = scroller.scrollTop;

  const deadline = Date.now() + 10000; // don't chase endless feeds forever
  for (let y = 0; y < scroller.scrollHeight && Date.now() < deadline; y += scroller.clientHeight || 500) {
    scroller.scrollTop = y;
    await new Promise((r) => setTimeout(r, 120));
  }
  docScroller.scrollTop = 0;
  scroller.scrollTop = 0;

  return { originalScrollTop, originalDocScrollTop };
}

// Marks sticky or fixed elements so FULLPAGE_CSS applies to them. Repeated
// for every frame because many headers only become fixed after scrolling.
function pinFullPageElements(kind) {
  const scroller = document.querySelector("[data-ext-fullpage-scroller]");
  for (const el of document.body ? document.body.querySelectorAll("*") : []) {
    if (el.hasAttribute("data-ext-fullpage-pin")) continue;
    if (getComputedStyle(el).position !== kind) continue;
    // Hiding a fixed app shell would hide the very content being captured.
    if (kind === "fixed" && scroller && el.contains(scroller)) continue;
    el.setAttribute("data-ext-fullpage-pin", kind);
  }
}

function scrollFullPageTo(y) {
  const scroller = document.querySelector("[data-ext-fullpage-scroller]");
  if (!scroller) throw new Error("The page changed while it was being captured. Please try again.");
  scroller.scrollTop = y;
}

// Waits briefly for on-screen images, then reports where things really are.
async function measureFullPage() {
  const deadline = Date.now() + 2000;
  const imagePending = () =>
    [...document.images].some((img) => {
      if (img.complete) return false;
      const r = img.getBoundingClientRect();
      return r.width > 0 && r.bottom > 0 && r.top < window.innerHeight;
    });
  while (imagePending() && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 100));
  }

  const scroller = document.querySelector("[data-ext-fullpage-scroller]");
  if (!scroller) throw new Error("The page changed while it was being captured. Please try again.");
  const isDocScroller = scroller === (document.scrollingElement || document.documentElement);
  const r = scroller.getBoundingClientRect();
  const top = isDocScroller ? 0 : Math.max(0, r.top + scroller.clientTop);
  const left = isDocScroller ? 0 : Math.max(0, r.left + scroller.clientLeft);
  return {
    isDocScroller,
    scrollTop: scroller.scrollTop,
    scrollHeight: scroller.scrollHeight,
    windowWidth: window.innerWidth,
    windowHeight: window.innerHeight,
    // The on-screen part of the scroller, excluding its scrollbars.
    view: {
      top,
      left,
      width: Math.min(scroller.clientWidth, window.innerWidth - left),
      height: Math.min(scroller.clientHeight, window.innerHeight - top),
    },
  };
}

function restoreFullPage(originalScrollTop, originalDocScrollTop) {
  document
    .querySelectorAll("[data-ext-fullpage-pin]")
    .forEach((el) => el.removeAttribute("data-ext-fullpage-pin"));
  const scroller = document.querySelector("[data-ext-fullpage-scroller]");
  const docScroller = document.scrollingElement || document.documentElement;
  docScroller.scrollTo({ top: originalDocScrollTop, behavior: "instant" });
  if (scroller) {
    scroller.scrollTo({ top: originalScrollTop, behavior: "instant" });
    scroller.removeAttribute("data-ext-fullpage-scroller");
  }
}

async function captureFullPageScreenshot() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  assertCapturableTab(tab);

  const target = { tabId: tab.id };
  const run = async (func, ...args) => {
    const [{ result }] = await chrome.scripting.executeScript({ target, func, args });
    return result;
  };

  // captureVisibleTab() allows about two calls per second. This also gives
  // the page time to repaint after each scroll.
  const CAPTURE_INTERVAL_MS = 550;
  const MAX_FRAMES = 150;
  const shots = [];
  let original = { originalScrollTop: 0, originalDocScrollTop: 0 };
  let first = null;
  let contentHeight = 0;

  try {
    await chrome.scripting.insertCSS({ target, css: FULLPAGE_CSS });
    original = await run(prepareFullPage);
    await run(pinFullPageElements, "sticky");

    let targetY = 0;
    while (shots.length < MAX_FRAMES) {
      await run(scrollFullPageTo, targetY);
      await new Promise((r) => setTimeout(r, CAPTURE_INTERVAL_MS));
      if (shots.length > 0) {
        await run(pinFullPageElements, "fixed");
        await new Promise((r) => setTimeout(r, 60));
      }
      const m = await run(measureFullPage);
      if (!first) first = m;

      // No further progress: the previous frame was already the last one.
      const last = shots[shots.length - 1];
      if (last && m.scrollTop <= last.scrollTop) break;

      // captureVisibleTab() grabs whichever tab is in front.
      if (!(await chrome.tabs.get(tab.id)).active) {
        throw new Error("Capture stopped because you switched tabs. Stay on the page until it finishes.");
      }
      const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
      shots.push({ dataUrl, scrollTop: m.scrollTop });

      const bottom = m.scrollTop + first.view.height;
      contentHeight = Math.min(bottom, m.scrollHeight);
      if (bottom >= m.scrollHeight - 1) break;
      targetY = bottom;
    }
  } finally {
    await run(restoreFullPage, original.originalScrollTop, original.originalDocScrollTop).catch(() => {});
    await chrome.scripting.removeCSS({ target, css: FULLPAGE_CSS }).catch(() => {});
  }

  const id = crypto.randomUUID();
  await saveRecording(id, null, {
    kind: "screenshot-fullpage",
    shots,
    layout: {
      isDocScroller: first.isDocScroller,
      windowWidth: first.windowWidth,
      windowHeight: first.windowHeight,
      view: first.view,
      contentHeight,
    },
  });
  chrome.tabs.create({ url: chrome.runtime.getURL(`screenshot.html?id=${id}`) });
}

async function clearAllData() {
  const status = await getStatus();
  if (status.recording) {
    throw new Error("Stop the current recording before clearing data.");
  }
  await chrome.storage.local.clear();
  updateBadge(false);
  await new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve(); // a page still has a saved recording open; it'll finish once that closes
  });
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
      case "start-window-recording":
        try {
          await openWindowRecorder(message.includeMic);
          sendResponse({ ok: true });
        } catch (err) {
          sendResponse({ ok: false, error: err.message });
        }
        break;
      case "window-recording-started":
        await setStatus({ recording: true, mode: "window", startedAt: Date.now() });
        sendResponse({ ok: true });
        break;
      case "stop-recording":
        await stopRecording();
        sendResponse({ ok: true });
        break;
      case "capture-tab-screenshot":
        try {
          await captureTabScreenshot();
          sendResponse({ ok: true });
        } catch (err) {
          sendResponse({ ok: false, error: err.message });
        }
        break;
      case "capture-fullpage-screenshot":
        try {
          await captureFullPageScreenshot();
          sendResponse({ ok: true });
        } catch (err) {
          sendResponse({ ok: false, error: err.message });
        }
        break;
      case "capture-area-screenshot":
        try {
          const result = await captureAreaScreenshot();
          sendResponse({ ok: true, cancelled: result.cancelled });
        } catch (err) {
          sendResponse({ ok: false, error: err.message });
        }
        break;
      case "get-status":
        sendResponse(await getStatus());
        break;
      case "clear-all-data":
        try {
          await clearAllData();
          sendResponse({ ok: true });
        } catch (err) {
          sendResponse({ ok: false, error: err.message });
        }
        break;
      case "recording-stopped":
        await handleRecordingStopped(message.data?.id, sender.tab?.windowId);
        break;
      case "recording-error":
        await handleRecordingError(message.data?.message || "Recording failed.", sender.tab?.windowId);
        break;
      default:
        break;
    }
  })();
  return true;
});
