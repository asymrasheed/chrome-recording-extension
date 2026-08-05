# Screen & Tab Recorder

A Manifest V3 Chrome extension that records either the current tab or your
entire screen/window (with optional microphone audio), then opens the result
in a preview tab where you can trim/merge parts, choose a format and
quality, and download it.

## Load it in Chrome

1. Open `chrome://extensions`
2. Enable **Developer mode** (top-right toggle)
3. Click **Load unpacked** and select this folder
4. Pin the extension and click its icon to open the popup

## Usage

### Recording

- **Record This Tab** — captures the active tab's video + audio via
  `chrome.tabCapture`. Tab audio is routed back to your speakers while
  recording so the page doesn't go silent.
- **Record Screen / Window** — opens Chrome's native picker
  (`chrome.desktopCapture`) to choose a screen, window, or another tab.
  Check "Share audio" in that picker to include system audio.
- **Include microphone audio** — mixes your mic into the recording using the
  Web Audio API.
- Click **Stop Recording** (or use Chrome's native "Stop sharing" bar) to end
  the capture. A new tab opens with the video and the export panel below.

### Exporting (preview tab)

- **Format** — WebM, MP4, or GIF. MP4 uses Chrome's native MediaRecorder MP4
  support; if a browser doesn't support it, the MP4 button is disabled.
- **Size** — *Original quality* (native resolution, browser-default bitrate)
  or *Compressed* (downscaled to max 1280px wide, capped bitrate/fps) for a
  much smaller file.
- **Include audio** — strip or keep the audio track (disabled automatically
  for GIF, which never has audio, or if the recording has no audio track).
- **Clips to keep** — play the video, click **Mark In** / **Mark Out** at the
  playhead, then **Add clip** to select a part of the recording. Add as many
  clips as you like; overlapping/adjacent ones are merged automatically and
  all selected clips are stitched into a single continuous export in
  chronological order. Leave the list empty to export the full recording.
- **Download** re-encodes only when needed — an unmodified full-length Webm
  with the original audio setting downloads instantly; anything else (MP4,
  compressed, audio stripped, or clips selected) is produced by re-playing
  the source through `MediaRecorder`/a GIF encoder, with a progress bar.
- **Discard** deletes the recording and closes the tab.

## How it works

- `background.js` (service worker) drives `tabCapture`/`desktopCapture`,
  tracks recording state in `chrome.storage.local`, and manages the toolbar
  badge.
- `offscreen.js` does the actual `getUserMedia` + `MediaRecorder` work — a
  service worker can't run it directly, since it has no DOM/media APIs.
  It runs inside `recorder.html`, loaded in a real, minimized/unfocused
  browser window created just for the recording (an MV3 offscreen document
  was tried first, since it's the documented pattern, but consuming
  `chromeMediaSource` captures from one proved unreliable in testing — a
  real tab is the original, most battle-tested consumer for these APIs).
- Recorded video is saved as a `Blob` in IndexedDB (`idb.js`) so it can be
  handed off from the recorder window to the preview tab, since blob URLs
  don't survive across separate extension pages.
- `preview.js` reads the blob back out of IndexedDB and drives all exports:
  - **WebM/MP4**: plays the selected clip(s) through a hidden `<video>`,
    taps it with `captureStream()` (or draws it to a downscaled `<canvas>`
    for "Compressed"), and feeds that into a fresh `MediaRecorder` targeting
    the chosen format/bitrate. Multiple clips are played back-to-back into
    one continuous recording.
  - **GIF**: seeks the hidden video frame-by-frame and encodes with the
    vendored [gif.js](https://github.com/jnordberg/gif.js) (MIT licensed,
    `libs/gif.js` + `libs/gif.worker.js`), capped at 30s of selected content.

## Notes

- Chrome system pages (`chrome://…`) and the Chrome Web Store can't be
  captured — this is a Chrome platform restriction, not a bug.
- The original recording is always WebM (VP9 + Opus); other formats/sizes
  are derived from it on export, not re-captured.
- Clip cuts are frame-accurate to within a seek (~tens of ms), not sample
  accurate — fine for trimming out mistakes, not for frame-precise editing.
