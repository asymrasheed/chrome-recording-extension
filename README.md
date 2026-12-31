# All-in-One Tools

A Manifest V3 Chrome extension that records the active tab (with optional
microphone audio) or captures a screenshot of it — either just the visible
area or the full scrollable page — and opens the result in a new tab where
you can review, trim/merge (video), and download it.

It can also record the whole browser window. Entire-screen recording was
intentionally removed — see [Notes](#notes).

A **Heading Map** side panel shows the page's heading structure and landmarks.
An **On-Page SEO Checker** side panel scores the page and lists what to fix.
A **Keyword Extractor** side panel lists a page's keywords and their density.
A **Technology Checker** side panel shows what a website is built with.
A **Fake Data** side panel fills forms with made-up test data.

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
- **Record Whole Browser** — records an entire browser window, including the
  tab strip and address bar, and keeps going as you switch tabs. A small
  window opens; click **Choose Browser Window** and pick your Chrome window.
  Sound depends on the audio option in Chrome's picker (needs a recent Chrome).
- **Include microphone audio** — mixes your mic into the recording using the
  Web Audio API.
- Click **Stop Recording** (or use Chrome's native "Stop sharing" bar) to end
  the capture. A new tab opens with the video and the export panel below.

### Screenshots

- **Screenshot Visible Area** — captures exactly what's on screen via
  `chrome.tabs.captureVisibleTab()`, opens instantly in a preview tab.
- **Screenshot Full Page** — scrolls through the page once to load lazy
  content, then captures it screen by screen and stitches one tall PNG. Stay
  on the tab until it finishes. Fixed headers and buttons appear only once.
  Extremely long pages are scaled down to fit Chrome's image size limit, and
  endless feeds stop after 150 screens.
- Both open in a preview tab with **Download PNG** and **Discard** buttons.

### Side panels

- Opening a panel opens it in every browser window, and it stays open for all
  tabs, new ones included. A window opened later needs it opened again.
- To read each tab without clicking the extension icon there first, the panel
  offers **Allow on all websites**. It's optional and can be withdrawn in
  `chrome://extensions`. Without it, only tabs where you clicked the icon work.
- While the SEO Checker is open, every page you switch to is checked and its
  score saved on this computer (the 200 most recent pages).

### Heading Map

Opens a side panel that follows you from tab to tab (see
[Side panels](#side-panels)).

- **Headings** — H1–H6 and `role="heading"`, indented by level. Flags a
  missing H1, a first heading that isn't an H1, skipped levels and empty
  headings.
- **Landmarks** — main, navigation, banner and so on. Flags a missing main,
  wrongly nested or duplicated landmarks, and repeats without distinct labels.
- Click an item to scroll to it and highlight it. Search, limit by level, show
  hidden items, or copy the list as text.
- Updates itself as the page changes.
- Content inside iframes isn't included.

### On-Page SEO Checker

Opens a side panel with a 0–100 score and a checklist for the current tab (see
[Side panels](#side-panels)).

- **Checks** — title, description, URL, HTTP status, robots rules, canonical
  (and whether its target works), HTML size, sitemap, hreflang, headings,
  content, readability (English), images, links, structured data fields,
  social tags, performance, security and analytics.
- **JavaScript** — compares the original HTML with the finished page, and with
  what a signed-out visitor gets.
- **Google's spam policies** — hidden text, keyword stuffing, and affiliate or
  comment links without the right `rel`.
- **Trust and page experience** — author, about/contact/privacy/terms links,
  pop-ups that cover the page, ads on the first screen, and Google's own
  questions about helpful content.
- **Site setup** (on request) — whether missing pages answer 404, and whether
  this page is in the sitemap with believable dates.
- **Duplicates** — the same title or description on other pages of the site you
  checked before.
- **AI search** — whether Google's AI answers can use the page, and which AI
  crawlers robots.txt blocks.
- Rules follow Google's documentation as of December 2026. Common conventions
  Google doesn't back (text lengths, word counts, heading order or number)
  weigh little or nothing and are labelled as such.
- **Previews** — Google and social previews, with a place to try other titles.
- **Highlight links** — outlines internal, external and nofollow links.
- **Tables** — every image, link and loaded file, sortable by column.
- **Check links / Measure sizes** — run on request, only for the site being
  viewed and without cookies. Addresses that look like actions (log out,
  delete…) are never visited. Other sites show as not checked.
- **Snapshots** — keeps up to 30 results per page and what changed.
- **Target keyword** — checks where the phrase is used. It doesn't change the
  score, so scores stay comparable.
- **Score** — a weighted average: passed checks count in full, "to improve"
  ones count half. A page that can't be indexed is capped at 40. Speed
  timings, security headers and anything that couldn't be checked don't count.
- Click an image, link or heading in the list to find it on the page.
- Copy the report, download it as PDF, Markdown or JSON, or copy a prompt that asks
  an AI assistant to fix the problems.
- The keyword, title, description and snapshots are remembered per page in
  `chrome.storage.local` (not in Incognito); **Clear all recordings & data**
  removes them.
- Every check requests the page itself, its
  canonical address, `/robots.txt`, `/sitemap.xml` and `/llms.txt` from the
  site being checked. Nothing is sent anywhere else, apart from loading
  the page's own share image for the preview.
- The score is a guide based on common practice, not a Google metric.
  Iframes aren't included.

### Keyword Extractor

Opens a side panel with the words and phrases (1 to 4 words) of the current tab.

- **Main topics** — ranked with YAKE, a published method that needs only the
  page itself, plus where each phrase appears.
- **All keywords** — times, density, how early, and where: title, description,
  headings, address, first 100 words, alt text, link text, bold.
- **My keywords** — checks your own list, remembered per website.
- **Compare** — with a page open in another tab: what only it covers, what only
  yours covers, and what both do.
- **Also** — questions, names and brands, keywords the site lists itself, and
  link text.
- Reads the main content, the whole page or the selected text. Common words are
  filtered in 16 languages; Chinese and Japanese are split into words.
- Click a keyword to mark it on the page. The page itself isn't changed.
- Copy the list or an AI prompt, or download PDF, CSV or JSON.
- Google has no ideal keyword density, so the tool doesn't grade it. Search
  volume isn't shown, as it needs a paid data service.
- Everything is worked out on this computer. Frames aren't included.

### Technology Checker

Opens a side panel that lists the technologies a website uses, by category,
with versions where the site reveals them and how each one was found.

- Looks at loaded files, meta tags, page elements and styles, page variables,
  cookie names (never values) and the site's response headers.
- **Copy** the list, or download it as **CSV**. Each row has the page address,
  so files from different sites can be combined and compared.
- The rules in `tech-rules.js` were written for this extension and cover common
  technologies. Add an entry there to recognise another one.
- Everything is checked in the browser. The only request goes to the site
  itself, to read its headers.

### Fake Data

Fills forms with made-up but believable data. It never submits a form.

- **Ways to fill:** the side panel, right-click → **Fake Data** (one field, a
  chosen kind of data, the form, the page or selected fields), shortcuts
  (Alt+Shift+F page, Alt+Shift+D field, Alt+Shift+U undo), and optionally
  Alt+double-click or automatically when a page of a chosen website opens.
- **One consistent person per fill:** the email matches the name, and the city,
  state and postal code belong together. 13 countries.
- Respects each field's length, range, step, pattern and choices. Handles
  custom drop-downs, date and file fields, text editors, frames and lists that
  load after an earlier answer.
- Skips captchas, one-time codes, search boxes, hidden and locked fields, and
  editors that already contain text.
- **Undo** puts back what was there before. Custom drop-downs can't be undone.
- Choose the data for any field (remembered per website), add rules for all
  websites, or use the rows of your own CSV file.
- **Tricky values** in the right-click menu help find bugs: long text, emoji,
  HTML, invalid emails, very large numbers.
- Emails use `example.com`, which nobody can receive, unless you change it.
  Card numbers are payment providers' published test numbers.
- Settings, rules, CSV data and the last person are kept on this computer.
- Code: `fake-people.js` (names and places), `fake-values.js` (values),
  `fake-plan.js` (what each field is), `fake-page.js` (runs in the page).

### Exporting a recording (preview tab)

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
- **Download** re-encodes only when needed — an unmodified full-length WebM
  with the original audio setting downloads instantly; anything else (MP4,
  compressed, audio stripped, or clips selected) is produced by re-playing
  the source through `MediaRecorder`/a GIF encoder, with a progress bar.
- **Discard** deletes the recording and closes the tab.

### Clearing data

- **Clear all recordings & data** (popup footer) wipes everything the
  extension has stored: `chrome.storage.local` state and the IndexedDB
  database holding recordings/screenshots. Blocked while a recording is in
  progress. These are the only persistent storage the extension uses — nothing
  else is written to disk until you explicitly click Download.

## How it works

- `background.js` (service worker) drives `tabCapture` and the screenshot
  APIs, tracks recording state in `chrome.storage.local`, and manages the
  toolbar badge.
- `offscreen.js` does the actual `getUserMedia` + `MediaRecorder` work — a
  service worker can't run it directly, since it has no DOM/media APIs.
  It runs inside `recorder.html`, loaded in a real, minimized/unfocused
  browser window created just for the recording (an MV3 offscreen document
  was tried first, since it's the documented pattern, but consuming
  `chromeMediaSource` captures from one proved unreliable in testing — a
  real tab is the original, most battle-tested consumer for this API).
- Recorded video/screenshots are saved as a `Blob` (or, for full-page
  screenshots, raw per-slice PNG data) in IndexedDB (`idb.js`) so they can be
  handed off from the recorder window / service worker to a preview tab,
  since blob URLs don't survive across separate extension pages.
- `preview.js` reads the video blob back out of IndexedDB and drives all
  exports:
  - **WebM/MP4**: plays the selected clip(s) through a hidden `<video>`,
    taps it with `captureStream()` (or draws it to a downscaled `<canvas>`
    for "Compressed"), and feeds that into a fresh `MediaRecorder` targeting
    the chosen format/bitrate. Multiple clips are played back-to-back into
    one continuous recording.
  - **GIF**: seeks the hidden video frame-by-frame and encodes with the
    vendored [gif.js](https://github.com/jnordberg/gif.js) (MIT licensed,
    `libs/gif.js` + `libs/gif.worker.js`), capped at 30s of selected content.
- `screenshot.js` shows a single captured PNG directly, or for full-page
  captures, loads each slice and draws it onto one `<canvas>` at its
  recorded scroll offset before exporting the result as one PNG.

## Notes

- Chrome system pages (`chrome://…`) and the Chrome Web Store can't be
  captured — this is a Chrome platform restriction, not a bug.
- **Whole-browser recording uses window capture only** (`getDisplayMedia()`),
  never the entire screen. It still depends on the OS, so it may fail on
  machines with the capture problem described next; tab recording won't.
- **Entire-screen recording was removed.** It used `chrome.desktopCapture`,
  which routes through Windows' OS-level Desktop Duplication API — a known
  trouble spot on hybrid-GPU (Optimus) laptops. In testing, screen capture
  failed identically across three different implementation strategies, and
  crucially, plain `getDisplayMedia()` on ordinary web pages (no extension
  involved) also failed on the same machine — confirming it wasn't a bug in
  this extension's code, but an OS/driver-level block outside its control.
  Tab recording and both screenshot modes stay entirely inside Chrome's own
  renderer and never touch that API, so they're unaffected.
- The original recording is always WebM (VP9 + Opus); other formats/sizes
  are derived from it on export, not re-captured.
- Clip cuts are frame-accurate to within a seek (~tens of ms), not sample
  accurate — fine for trimming out mistakes, not for frame-precise editing.
