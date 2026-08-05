# Screen & Tab Recorder

A Manifest V3 Chrome extension that records either the current tab or your
entire screen/window (with optional microphone audio), then opens the result
in a preview tab with a download button.

## Load it in Chrome

1. Open `chrome://extensions`
2. Enable **Developer mode** (top-right toggle)
3. Click **Load unpacked** and select this folder
4. Pin the extension and click its icon to open the popup

## Usage

- **Record This Tab** — captures the active tab's video + audio via
  `chrome.tabCapture`. Tab audio is routed back to your speakers while
  recording so the page doesn't go silent.
- **Record Screen / Window** — opens Chrome's native picker
  (`chrome.desktopCapture`) to choose a screen, window, or another tab.
  Check "Share audio" in that picker to include system audio.
- **Include microphone audio** — mixes your mic into the recording using the
  Web Audio API.
- Click **Stop Recording** (or use Chrome's native "Stop sharing" bar) to end
  the capture. A new tab opens with the video, a **Download .webm** button,
  and a **Discard** button.

## How it works

- `background.js` (service worker) drives `tabCapture`/`desktopCapture`,
  tracks recording state in `chrome.storage.local`, and manages the toolbar
  badge.
- `offscreen.js` runs in an MV3 offscreen document — the only context with
  the DOM/media APIs needed for `getUserMedia` + `MediaRecorder`.
- Recorded video is saved as a `Blob` in IndexedDB (`idb.js`) so it can be
  handed off from the offscreen document to the preview tab, since blob URLs
  don't survive across separate extension pages.
- `preview.html`/`preview.js` reads the blob back out of IndexedDB, plays it,
  and exposes it for download.

## Notes

- Chrome system pages (`chrome://…`) and the Chrome Web Store can't be
  captured — this is a Chrome platform restriction, not a bug.
- Recordings are saved as WebM (VP9 + Opus).
