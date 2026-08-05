import { getRecording, deleteRecording } from "./idb.js";

const playerView = document.getElementById("player-view");
const emptyView = document.getElementById("empty-view");
const player = document.getElementById("player");
const downloadLink = document.getElementById("download-link");
const discardBtn = document.getElementById("discard-btn");

const id = new URLSearchParams(location.search).get("id");
let objectUrl = null;

function timestampedFilename() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const name = `recording-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(
    d.getHours()
  )}${pad(d.getMinutes())}${pad(d.getSeconds())}.webm`;
  return name;
}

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

  objectUrl = URL.createObjectURL(record.blob);
  player.src = objectUrl;
  downloadLink.href = objectUrl;
  downloadLink.download = timestampedFilename();
}

function showEmpty() {
  playerView.classList.add("hidden");
  emptyView.classList.remove("hidden");
}

discardBtn.addEventListener("click", async () => {
  if (id) await deleteRecording(id).catch(() => {});
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  window.close();
});

window.addEventListener("beforeunload", () => {
  if (objectUrl) URL.revokeObjectURL(objectUrl);
});

init();
