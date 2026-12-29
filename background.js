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

// Finds the element that actually scrolls the page's content. Most pages
// scroll via the document itself, but plenty of modern layouts (fixed-shell
// apps, dashboards) scroll an inner container instead — window.scrollTo()
// silently does nothing on those, which looked like "it's not scrolling at
// all". Tags whichever element it picks with a data attribute so later
// injected calls can re-find the *same* element (DOM nodes can't be passed
// between separate executeScript calls).
function findFullPageScroller() {
  const marker = "data-ext-fullpage-scroller";
  const docScroller = document.scrollingElement || document.documentElement;
  let scroller = docScroller;
  if (docScroller.scrollHeight - docScroller.clientHeight <= 10) {
    let best = null;
    let bestScore = 0;
    const candidates = document.body ? document.body.querySelectorAll("*") : [];
    for (const el of candidates) {
      const overflow = el.scrollHeight - el.clientHeight;
      if (overflow > 40 && el.clientHeight > window.innerHeight * 0.4) {
        const score = overflow * el.clientWidth;
        if (score > bestScore) {
          bestScore = score;
          best = el;
        }
      }
    }
    if (best) scroller = best;
  }
  scroller.setAttribute(marker, "1");
  const r = scroller.getBoundingClientRect();
  return {
    scrollHeight: scroller.scrollHeight,
    viewportHeight: scroller.clientHeight,
    windowInnerHeight: window.innerHeight,
    originalScrollTop: scroller.scrollTop,
    isDocScroller: scroller === docScroller,
    // Where the scroller sits within the browser viewport. Only used when
    // it's an inner container (not the page itself) — see captureFullPageScreenshot.
    rect: { x: Math.max(0, r.left), y: Math.max(0, r.top), width: scroller.clientWidth },
  };
}

function scrollFullPageScrollerTo(y) {
  const scroller = document.querySelector("[data-ext-fullpage-scroller]") || document.scrollingElement;
  if (!scroller) return -1;
  if (scroller.scrollTo) scroller.scrollTo({ top: y, left: 0, behavior: "instant" });
  else scroller.scrollTop = y;
  return scroller.scrollTop;
}

function releaseFullPageScroller(y) {
  const scroller = document.querySelector("[data-ext-fullpage-scroller]") || document.scrollingElement;
  if (scroller) {
    if (scroller.scrollTo) scroller.scrollTo({ top: y, left: 0, behavior: "instant" });
    else scroller.scrollTop = y;
    scroller.removeAttribute("data-ext-fullpage-scroller");
  }
}

// Sticky/fixed elements (sticky sub-headers, floating CTA buttons, etc.)
// stay pinned at the same on-screen spot no matter how far the page is
// scrolled — captured naively, they'd show up again in every single slice.
// The first frame is allowed to show them normally (that's their one
// legitimate appearance); this hides them before any later frame is
// captured, so they don't repeat.
function freezeStickyAndFixed() {
  const marker = "data-ext-frozen-sticky";
  const elements = document.body ? document.body.querySelectorAll("*") : [];
  for (const el of elements) {
    const cs = getComputedStyle(el);
    if (cs.position === "fixed" || cs.position === "sticky") {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      el.setAttribute(marker, el.style.visibility || " "); // \0 marks "had no inline value"
      el.style.setProperty("visibility", "hidden", "important");
    }
  }
}

function unfreezeStickyAndFixed() {
  const marker = "data-ext-frozen-sticky";
  document.querySelectorAll(`[${marker}]`).forEach((el) => {
    const original = el.getAttribute(marker);
    if (original && original !== " ") el.style.setProperty("visibility", original);
    else el.style.removeProperty("visibility");
    el.removeAttribute(marker);
  });
}

async function captureFullPageScreenshot() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  assertCapturableTab(tab);

  const [{ result: metrics }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: findFullPageScroller,
  });

  const { scrollHeight, viewportHeight, windowInnerHeight, originalScrollTop, isDocScroller, rect } = metrics;
  const steps = Math.max(1, Math.ceil(scrollHeight / viewportHeight));
  const shots = [];

  // chrome.tabs.captureVisibleTab() is rate-limited to roughly a couple of
  // calls per second — anything faster can silently return a stale/repeated
  // frame instead of erroring, which also looked like "it's not scrolling".
  const CAPTURE_INTERVAL_MS = 550;
  let prevY = 0;

  try {
    for (let i = 0; i < steps; i++) {
      const targetY = Math.min(i * viewportHeight, Math.max(0, scrollHeight - viewportHeight));

      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: scrollFullPageScrollerTo,
        args: [targetY],
      });

      await new Promise((r) => setTimeout(r, CAPTURE_INTERVAL_MS));
      const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });

      if (isDocScroller) {
        // Whole-page scroll — the captured frame *is* the scrolled viewport.
        shots.push({ dataUrl, sliceHeight: viewportHeight });
      } else if (i === 0) {
        // First frame of an inner-container page legitimately shows the
        // full shell (header/sidebar) once — its height is the *whole*
        // browser viewport, not just the scrolling container's height.
        shots.push({ dataUrl, sliceHeight: windowInnerHeight });
      } else {
        // Later frames of an inner-container page only reveal new content
        // *within that container* — crop out everything else (the fixed
        // header/sidebar shell around it) so it isn't repeated in every
        // slice. Only the bottom `delta` px are new; the rest of this frame
        // duplicates what the previous slice already captured.
        const delta = Math.max(1, Math.min(targetY - prevY, viewportHeight));
        shots.push({
          dataUrl,
          sliceHeight: delta,
          cropRect: { x: rect.x, y: rect.y + (viewportHeight - delta), width: rect.width },
        });
      }

      if (i === 0 && steps > 1) {
        // The first frame is done being captured — hide sticky/fixed
        // elements before scrolling any further so they don't reappear in
        // every subsequent slice.
        await chrome.scripting
          .executeScript({ target: { tabId: tab.id }, func: freezeStickyAndFixed })
          .catch(() => {});
      }
      prevY = targetY;
    }
  } finally {
    await chrome.scripting
      .executeScript({ target: { tabId: tab.id }, func: unfreezeStickyAndFixed })
      .catch(() => {});
    await chrome.scripting
      .executeScript({
        target: { tabId: tab.id },
        func: releaseFullPageScroller,
        args: [originalScrollTop || 0],
      })
      .catch(() => {});
  }

  const id = crypto.randomUUID();
  await saveRecording(id, null, {
    kind: "screenshot-fullpage",
    shots,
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
