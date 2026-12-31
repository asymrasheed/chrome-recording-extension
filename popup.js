const views = {
  menu: document.getElementById("menu-view"),
  recordingMenu: document.getElementById("recording-menu-view"),
  screenshotMenu: document.getElementById("screenshot-menu-view"),
  recordingActive: document.getElementById("recording-active-view"),
};

const openRecordingBtn = document.getElementById("open-recording-btn");
const openScreenshotBtn = document.getElementById("open-screenshot-btn");
const openHeadingsBtn = document.getElementById("open-headings-btn");
const openSeoBtn = document.getElementById("open-seo-btn");
const openTechBtn = document.getElementById("open-tech-btn");
const openFakeBtn = document.getElementById("open-fake-btn");
const openKeywordsBtn = document.getElementById("open-keywords-btn");
const backBtns = document.querySelectorAll("[data-back]");

const micCheckbox = document.getElementById("mic-checkbox");
const recordTabBtn = document.getElementById("record-tab-btn");
const recordWindowBtn = document.getElementById("record-window-btn");
const screenshotTabBtn = document.getElementById("screenshot-tab-btn");
const screenshotAreaBtn = document.getElementById("screenshot-area-btn");
const screenshotFullPageBtn = document.getElementById("screenshot-fullpage-btn");
const stopBtn = document.getElementById("stop-btn");
const errorMsg = document.getElementById("error-msg");
const modeLabel = document.getElementById("mode-label");
const timerEl = document.getElementById("timer");
const footerHint = document.getElementById("footer-hint");
const clearDataBtn = document.getElementById("clear-data-btn");

let tickInterval = null;
let currentMenu = "menu"; // which non-recording view to show: 'menu' | 'recordingMenu' | 'screenshotMenu'
let isRecording = false;

function showError(message) {
  errorMsg.textContent = message;
  errorMsg.classList.remove("hidden");
}

function clearError() {
  errorMsg.classList.add("hidden");
  errorMsg.textContent = "";
}

function setActionButtonsDisabled(disabled) {
  recordTabBtn.disabled = disabled;
  recordWindowBtn.disabled = disabled;
  screenshotTabBtn.disabled = disabled;
  screenshotAreaBtn.disabled = disabled;
  screenshotFullPageBtn.disabled = disabled;
}

function formatTime(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSeconds / 60)
    .toString()
    .padStart(2, "0");
  const s = (totalSeconds % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

function renderView() {
  Object.values(views).forEach((v) => v.classList.add("hidden"));
  if (isRecording) {
    views.recordingActive.classList.remove("hidden");
  } else {
    views[currentMenu].classList.remove("hidden");
  }
}

function goTo(menuName) {
  currentMenu = menuName;
  clearError();
  renderView();
  footerHint.textContent =
    menuName === "menu" ? "Choose a tool to get started." : "Choose an action below.";
}

openRecordingBtn.addEventListener("click", () => goTo("recordingMenu"));
openScreenshotBtn.addEventListener("click", () => goTo("screenshotMenu"));

// Looked up in advance: sidePanel.open() must run directly in the click, before
// anything is awaited, or Chrome no longer treats it as a user action.
let currentWindowId = null;
let otherWindowIds = [];
chrome.windows.getCurrent().then(async ({ id }) => {
  currentWindowId = id;
  const windows = await chrome.windows.getAll({ windowTypes: ["normal"] });
  otherWindowIds = windows.map((w) => w.id).filter((other) => other !== id);
});

// Opens the panel for every tab, in every open window.
async function openSidePanel(page) {
  clearError();
  if (currentWindowId === null) {
    showError("No browser window found.");
    return;
  }
  try {
    const configured = chrome.sidePanel.setOptions({ path: page, enabled: true });
    const opened = chrome.sidePanel.open({ windowId: currentWindowId });
    const others = otherWindowIds.map((windowId) => chrome.sidePanel.open({ windowId }));
    await Promise.all([configured, opened, Promise.allSettled(others)]);
    window.close();
  } catch (err) {
    showError(err.message || "Could not open the side panel.");
  }
}

openHeadingsBtn.addEventListener("click", () => openSidePanel("headings.html"));
openSeoBtn.addEventListener("click", () => openSidePanel("seo.html"));
openTechBtn.addEventListener("click", () => openSidePanel("tech.html"));
openFakeBtn.addEventListener("click", () => openSidePanel("fake.html"));
openKeywordsBtn.addEventListener("click", () => openSidePanel("keywords.html"));

backBtns.forEach((btn) => btn.addEventListener("click", () => goTo("menu")));

function renderRecording(status) {
  isRecording = true;
  stopBtn.disabled = false;
  renderView();
  modeLabel.textContent = status.mode === "window" ? "whole browser" : "this tab";
  footerHint.textContent = "Click Stop when you're done — the recording opens in a new tab.";

  if (tickInterval) clearInterval(tickInterval);
  const tick = () => {
    timerEl.textContent = formatTime(Date.now() - (status.startedAt || Date.now()));
  };
  tick();
  tickInterval = setInterval(tick, 500);
}

function renderIdle() {
  if (tickInterval) {
    clearInterval(tickInterval);
    tickInterval = null;
  }
  isRecording = false;
  setActionButtonsDisabled(false);
  goTo("menu");
}

function render(status) {
  if (status.recording) {
    renderRecording(status);
  } else {
    renderIdle();
  }
}

async function refreshStatus() {
  const status = await chrome.runtime.sendMessage({ type: "get-status" });
  render(status);
  if (status.lastError && !status.recording) {
    showError(status.lastError);
    chrome.storage.local.remove("lastError");
  }
}

recordTabBtn.addEventListener("click", async () => {
  clearError();
  setActionButtonsDisabled(true);
  const res = await chrome.runtime.sendMessage({
    type: "start-tab-recording",
    includeMic: micCheckbox.checked,
  });
  if (!res.ok) {
    showError(res.error || "Could not start recording.");
    setActionButtonsDisabled(false);
    return;
  }
  refreshStatus();
});

recordWindowBtn.addEventListener("click", async () => {
  clearError();
  setActionButtonsDisabled(true);
  const res = await chrome.runtime.sendMessage({
    type: "start-window-recording",
    includeMic: micCheckbox.checked,
  });
  setActionButtonsDisabled(false);
  if (!res.ok) showError(res.error || "Could not start recording.");
});

screenshotTabBtn.addEventListener("click", async () => {
  clearError();
  setActionButtonsDisabled(true);
  footerHint.textContent = "Capturing screenshot…";
  const res = await chrome.runtime.sendMessage({ type: "capture-tab-screenshot" });
  setActionButtonsDisabled(false);
  footerHint.textContent = "Choose an action below.";
  if (!res.ok) {
    showError(res.error || "Could not capture screenshot.");
  }
});

screenshotAreaBtn.addEventListener("click", async () => {
  clearError();
  setActionButtonsDisabled(true);
  footerHint.textContent = "Drag to select an area on the page…";
  const res = await chrome.runtime.sendMessage({ type: "capture-area-screenshot" });
  setActionButtonsDisabled(false);
  footerHint.textContent = "Choose an action below.";
  if (!res.ok) {
    showError(res.error || "Could not capture the selected area.");
  }
});

screenshotFullPageBtn.addEventListener("click", async () => {
  clearError();
  setActionButtonsDisabled(true);
  footerHint.textContent = "Capturing full page — scrolling through content…";
  const res = await chrome.runtime.sendMessage({ type: "capture-fullpage-screenshot" });
  setActionButtonsDisabled(false);
  footerHint.textContent = "Choose an action below.";
  if (!res.ok) {
    showError(res.error || "Could not capture full-page screenshot.");
  }
});

stopBtn.addEventListener("click", async () => {
  stopBtn.disabled = true;
  footerHint.textContent = "Stopping and saving recording…";
  await chrome.runtime.sendMessage({ type: "stop-recording" });
});

clearDataBtn.addEventListener("click", async () => {
  if (!confirm("Delete all saved recordings/screenshots and reset the extension?")) return;
  clearDataBtn.disabled = true;
  const res = await chrome.runtime.sendMessage({ type: "clear-all-data" });
  clearDataBtn.disabled = false;
  if (!res.ok) {
    showError(res.error || "Could not clear data.");
  } else {
    footerHint.textContent = "All recordings and data cleared.";
    setTimeout(() => {
      footerHint.textContent = currentMenu === "menu" ? "Choose a tool to get started." : "Choose an action below.";
    }, 2500);
  }
});

chrome.runtime.onMessage.addListener((message) => {
  if (message.type === "status-update") {
    render(message.data);
  } else if (message.type === "recording-error") {
    renderIdle();
    showError(message.data.message);
  }
});

refreshStatus();
