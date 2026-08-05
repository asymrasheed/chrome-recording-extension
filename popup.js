const idleView = document.getElementById("idle-view");
const recordingView = document.getElementById("recording-view");
const micCheckbox = document.getElementById("mic-checkbox");
const recordTabBtn = document.getElementById("record-tab-btn");
const recordScreenBtn = document.getElementById("record-screen-btn");
const stopBtn = document.getElementById("stop-btn");
const errorMsg = document.getElementById("error-msg");
const modeLabel = document.getElementById("mode-label");
const timerEl = document.getElementById("timer");
const footerHint = document.getElementById("footer-hint");

let tickInterval = null;

function showError(message) {
  errorMsg.textContent = message;
  errorMsg.classList.remove("hidden");
}

function clearError() {
  errorMsg.classList.add("hidden");
  errorMsg.textContent = "";
}

function setButtonsDisabled(disabled) {
  recordTabBtn.disabled = disabled;
  recordScreenBtn.disabled = disabled;
}

function formatTime(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSeconds / 60)
    .toString()
    .padStart(2, "0");
  const s = (totalSeconds % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

function renderRecording(status) {
  idleView.classList.add("hidden");
  recordingView.classList.remove("hidden");
  modeLabel.textContent = status.mode === "tab" ? "this tab" : "screen/window";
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
  recordingView.classList.add("hidden");
  idleView.classList.remove("hidden");
  footerHint.textContent = "Choose a mode to start recording.";
  setButtonsDisabled(false);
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
  setButtonsDisabled(true);
  const res = await chrome.runtime.sendMessage({
    type: "start-tab-recording",
    includeMic: micCheckbox.checked,
  });
  if (!res.ok) {
    showError(res.error || "Could not start recording.");
    setButtonsDisabled(false);
    return;
  }
  refreshStatus();
});

recordScreenBtn.addEventListener("click", async () => {
  clearError();
  setButtonsDisabled(true);
  const res = await chrome.runtime.sendMessage({
    type: "start-screen-recording",
    includeMic: micCheckbox.checked,
  });
  if (!res.ok) {
    showError(res.error || "Could not start recording.");
    setButtonsDisabled(false);
    return;
  }
  refreshStatus();
});

stopBtn.addEventListener("click", async () => {
  stopBtn.disabled = true;
  footerHint.textContent = "Stopping and saving recording…";
  await chrome.runtime.sendMessage({ type: "stop-recording" });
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
