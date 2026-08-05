import { getRecording, deleteRecording } from "./idb.js";

const loadingView = document.getElementById("loading-view");
const imageView = document.getElementById("image-view");
const emptyView = document.getElementById("empty-view");
const shotImg = document.getElementById("shot");
const downloadLink = document.getElementById("download-link");
const copyBtn = document.getElementById("copy-btn");
const discardBtn = document.getElementById("discard-btn");

const id = new URLSearchParams(location.search).get("id");
let objectUrl = null;
let currentBlob = null;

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
  currentBlob = blob;
  objectUrl = URL.createObjectURL(blob);
  shotImg.src = objectUrl;
  downloadLink.href = objectUrl;
  downloadLink.download = timestampedFilename(filenameSuffix);
  loadingView.classList.add("hidden");
  imageView.classList.remove("hidden");
}

async function stitchFullPage(record) {
  const { shots } = record;
  if (!shots || shots.length === 0) throw new Error("No captured frames to stitch.");

  const images = await Promise.all(shots.map((s) => loadImage(s.dataUrl)));
  // captureVisibleTab grabs the whole browser viewport at device-pixel
  // resolution — scale maps that back to CSS pixels. The first shot is
  // always a "full" (uncropped) frame, so its own sliceHeight is exactly
  // the CSS height it represents.
  const scale = images[0].naturalHeight / shots[0].sliceHeight;
  const canvasWidth = images[0].naturalWidth;
  const totalHeightCss = shots.reduce((sum, s) => sum + s.sliceHeight, 0);

  const canvas = document.createElement("canvas");
  canvas.width = canvasWidth;
  canvas.height = Math.round(totalHeightCss * scale);
  const ctx = canvas.getContext("2d");
  // Cropped slices don't span the full canvas width (they exclude a fixed
  // sidebar/header that isn't re-captured for them) — fill white first so
  // that gap reads as page background instead of transparent-showing-through.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  let destY = 0;
  images.forEach((img, i) => {
    const shot = shots[i];
    const sliceHeightPx = Math.round(shot.sliceHeight * scale);

    if (!shot.cropRect) {
      // Full frame (whole page scroll, or the first frame of an
      // inner-container page) — draw it untouched.
      ctx.drawImage(img, 0, destY, canvasWidth, sliceHeightPx);
    } else {
      // A later slice of an inner-container page — draw only the part that
      // shows the scrolling container itself, at its real horizontal
      // position (it doesn't start at the left edge — that's the sidebar),
      // clamped to the source image's actual bounds so an out-of-range rect
      // can't leave part of the destination unfilled (looked like black bands).
      const destX = Math.max(0, Math.round(shot.cropRect.x * scale));
      const sx = destX;
      const sy = Math.max(0, Math.round(shot.cropRect.y * scale));
      const sw = Math.min(Math.round(shot.cropRect.width * scale), img.naturalWidth - sx, canvasWidth - destX);
      const sh = Math.min(sliceHeightPx, img.naturalHeight - sy);
      ctx.drawImage(img, sx, sy, sw, sh, destX, destY, sw, sh);
    }

    destY += sliceHeightPx;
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

copyBtn.addEventListener("click", async () => {
  if (!currentBlob) return;
  const originalText = copyBtn.textContent;
  try {
    await navigator.clipboard.write([new ClipboardItem({ [currentBlob.type]: currentBlob })]);
    copyBtn.textContent = "Copied!";
  } catch (err) {
    copyBtn.textContent = "Copy failed";
  } finally {
    setTimeout(() => {
      copyBtn.textContent = originalText;
    }, 1600);
  }
});

discardBtn.addEventListener("click", async () => {
  if (id) await deleteRecording(id).catch(() => {});
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  window.close();
});

window.addEventListener("beforeunload", () => {
  if (objectUrl) URL.revokeObjectURL(objectUrl);
});

init();
