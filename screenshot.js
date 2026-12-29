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

// Chrome silently produces an empty canvas beyond these limits.
const MAX_CANVAS_SIDE = 65535;
const MAX_CANVAS_AREA = 16384 * 16384;

async function stitchFullPage({ shots, layout }) {
  if (!shots || shots.length === 0 || !layout) throw new Error("No captured frames to stitch.");

  const { isDocScroller, windowWidth, windowHeight, view, contentHeight } = layout;
  const firstImg = await loadImage(shots[0].dataUrl);
  const srcScale = firstImg.naturalHeight / windowHeight; // CSS px -> captured px

  // For an inner scroller, keep whatever sits above, beside and below it.
  const viewBottom = view.top + view.height;
  const footerHeight = isDocScroller ? 0 : Math.max(0, windowHeight - viewBottom);
  const cssWidth = isDocScroller ? view.width : windowWidth;
  const cssHeight = view.top + contentHeight + footerHeight;

  // Very long pages are scaled down just enough to fit.
  const fullWidth = cssWidth * srcScale;
  const fullHeight = cssHeight * srcScale;
  const shrink = Math.min(
    1,
    MAX_CANVAS_SIDE / fullHeight,
    Math.sqrt(MAX_CANVAS_AREA / (fullWidth * fullHeight))
  );
  const scale = srcScale * shrink;

  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(cssWidth * scale);
  canvas.height = Math.floor(cssHeight * scale);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Copies a CSS-pixel rectangle of a frame to a CSS-pixel spot on the canvas.
  // Edges are rounded rather than sizes, so neighbouring slices always meet.
  const draw = (img, sx, sy, w, h, dx, dy, dw = w, dh = h) => {
    if (w <= 0 || h <= 0 || dw <= 0 || dh <= 0) return;
    const x0 = Math.round(dx * scale);
    const y0 = Math.round(dy * scale);
    const x1 = Math.round((dx + dw) * scale);
    const y1 = Math.round((dy + dh) * scale);
    ctx.drawImage(img, sx * srcScale, sy * srcScale, w * srcScale, h * srcScale, x0, y0, x1 - x0, y1 - y0);
  };

  if (!isDocScroller) {
    draw(firstImg, 0, 0, windowWidth, viewBottom, 0, 0);
    // Sidebars are only one screen tall: continue their background colour.
    const extra = contentHeight - view.height;
    const right = view.left + view.width;
    draw(firstImg, 1, viewBottom - 2, 1, 1, 0, viewBottom, view.left, extra);
    draw(firstImg, windowWidth - 2, viewBottom - 2, 1, 1, right, viewBottom, windowWidth - right, extra);
    draw(firstImg, 0, viewBottom, windowWidth, footerHeight, 0, view.top + contentHeight);
  }

  // One frame at a time, so long pages don't hold every decoded image at once.
  // Each goes where it was scrolled to; overlaps just repaint the same pixels.
  // Going backwards lets earlier frames win, keeping the first one intact.
  for (let i = shots.length - 1; i >= 0; i--) {
    const img = i === 0 ? firstImg : await loadImage(shots[i].dataUrl);
    const height = Math.min(view.height, contentHeight - shots[i].scrollTop);
    draw(img, view.left, view.top, view.width, height, view.left, view.top + shots[i].scrollTop);
  }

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
