import { getRecording, deleteRecording } from "./idb.js";

const loadingView = document.getElementById("loading-view");
const imageView = document.getElementById("image-view");
const emptyView = document.getElementById("empty-view");
const shotImg = document.getElementById("shot");
const downloadLink = document.getElementById("download-link");
const discardBtn = document.getElementById("discard-btn");

const id = new URLSearchParams(location.search).get("id");
let objectUrl = null;

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not decode a captured frame."));
    img.src = src;
  });
}

function timestampedFilename(suffix) {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `screenshot-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(
    d.getHours()
  )}${pad(d.getMinutes())}${pad(d.getSeconds())}${suffix}.png`;
}

function showEmpty() {
  loadingView.classList.add("hidden");
  emptyView.classList.remove("hidden");
}

function showImage(blob, filenameSuffix) {
  objectUrl = URL.createObjectURL(blob);
  shotImg.src = objectUrl;
  downloadLink.href = objectUrl;
  downloadLink.download = timestampedFilename(filenameSuffix);
  loadingView.classList.add("hidden");
  imageView.classList.remove("hidden");
}

async function stitchFullPage(record) {
  const { shots, viewportHeight, scrollHeight, cropX = 0, cropY = 0, cropWidth } = record;
  if (!shots || shots.length === 0) throw new Error("No captured frames to stitch.");

  const images = await Promise.all(shots.map((s) => loadImage(s.dataUrl)));
  // captureVisibleTab grabs the whole browser viewport at device-pixel
  // resolution — scale maps that back to the CSS-pixel measurements taken
  // in the page (viewportHeight/cropWidth etc.), and cropX/cropY/cropWidth
  // trim each shot down to just the scrolling element's own bounds (a no-op
  // crop when the page itself is what scrolls).
  const scale = images[0].naturalHeight / viewportHeight;
  const effectiveWidth = cropWidth || images[0].naturalWidth / scale;

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(effectiveWidth * scale);
  canvas.height = Math.round(scrollHeight * scale);
  const ctx = canvas.getContext("2d");

  images.forEach((img, i) => {
    const destY = Math.round(shots[i].scrollY * scale);
    ctx.drawImage(
      img,
      Math.round(cropX * scale),
      Math.round(cropY * scale),
      canvas.width,
      Math.round(viewportHeight * scale),
      0,
      destY,
      canvas.width,
      Math.round(viewportHeight * scale)
    );
  });

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Could not encode the stitched image."));
    }, "image/png");
  });
}

async function init() {
  if (!id) {
    showEmpty();
    return;
  }

  const record = await getRecording(id).catch(() => null);
  if (!record) {
    showEmpty();
    return;
  }

  try {
    if (record.kind === "screenshot-fullpage") {
      const blob = await stitchFullPage(record);
      showImage(blob, "-fullpage");
    } else {
      if (!record.blob) throw new Error("Screenshot data is missing.");
      showImage(record.blob, "");
    }
  } catch (err) {
    loadingView.textContent = err.message || "Could not prepare this screenshot.";
    loadingView.classList.remove("hidden");
  }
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
