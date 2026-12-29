// Side panel for the Heading Map tool. It belongs to one tab (?tabId=…).

import { scanPage, goToItem, analyzeHeadings, analyzeLandmarks } from "./headings-scan.js";

const RESCAN_INTERVAL_MS = 3000; // picks up content that loads or changes later

const tabId = Number(new URLSearchParams(location.search).get("tabId"));
const $ = (id) => document.getElementById(id);

let view = "headings"; // or "landmarks"
let maxLevel = 6;
let lastScan = null; // JSON of the last result, to skip pointless re-renders
let data = null;
let scanning = false;

async function runInPage(func, ...args) {
  const [{ result }] = await chrome.scripting.executeScript({ target: { tabId }, func, args });
  return result;
}

async function scan() {
  if (scanning) return;
  scanning = true;
  try {
    const result = await runInPage(scanPage);
    const json = JSON.stringify(result);
    if (json === lastScan) return;
    lastScan = json;
    data = {
      title: result.title,
      headings: analyzeHeadings(result.headings),
      landmarks: analyzeLandmarks(result.landmarks),
    };
    $("message").textContent = "";
    render();
  } catch (err) {
    lastScan = null;
    data = null;
    render();
    $("message").textContent =
      "This page can't be read. If you moved to another site, click the extension icon and open " +
      "Heading Map again. Chrome's own pages and the Web Store are always blocked.";
  } finally {
    scanning = false;
  }
}

const badgeOf = (item) => (view === "headings" ? `H${item.level}` : item.role);
const depthOf = (item) => (view === "headings" ? item.level - 1 : item.depth);

function visibleItems() {
  if (!data) return [];
  const query = $("search").value.trim().toLowerCase();
  return data[view].items.filter(
    (item) =>
      ($("show-hidden").checked || !item.hidden) &&
      (view !== "headings" || maxLevel === 6 || item.level <= maxLevel) &&
      (!query || `${badgeOf(item)} ${item.text}`.toLowerCase().includes(query))
  );
}

function make(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

function renderItem(item) {
  const button = make("button", "item");
  button.type = "button";
  button.classList.toggle("is-hidden", item.hidden);
  button.classList.toggle("has-problem", item.problems.length > 0);
  button.style.paddingLeft = `${8 + Math.min(depthOf(item), 8) * 14}px`;

  const text = make("span", "item-text", item.text || (view === "headings" ? "(empty)" : ""));
  if (item.hidden) text.append(" (hidden)");
  item.problems.forEach((p) => text.append(make("span", "problem", p)));
  button.append(make("span", "badge", badgeOf(item)), text);
  button.addEventListener("click", () => select(item));

  const li = make("li");
  li.append(button);
  return li;
}

function renderLevels() {
  $("levels").style.display = view === "headings" ? "" : "none";
  const headings = data ? data.headings.items.filter((h) => !h.hidden) : [];
  [...$("levels").children].forEach((button, i) => {
    const level = i + 1;
    button.textContent = `H${level} · ${headings.filter((h) => h.level === level).length}`;
    button.setAttribute("aria-pressed", String(level <= maxLevel));
  });
}

function render() {
  $("page-title").textContent = data?.title || "";
  $("headings-tab").setAttribute("aria-pressed", String(view === "headings"));
  $("landmarks-tab").setAttribute("aria-pressed", String(view === "landmarks"));
  renderLevels();

  const items = visibleItems();
  $("problems").replaceChildren(...(data ? data[view].page.map((p) => make("li", "", p)) : []));
  $("tree").replaceChildren(...items.map(renderItem));
  if (data) {
    $("message").textContent = items.length === 0 && data[view].items.length > 0 ? "Nothing matches the current filters." : "";
  }
}

async function select(item) {
  const result = await runInPage(goToItem, item.index).catch(() => "gone");
  if (result === "gone") {
    lastScan = null;
    await scan();
  } else {
    $("message").textContent = result === "hidden" ? "That item is hidden, so there's nothing to scroll to." : "";
  }
}

for (let level = 1; level <= 6; level++) {
  const button = make("button");
  button.type = "button";
  button.title = `Show headings down to H${level}`;
  button.addEventListener("click", () => {
    maxLevel = level;
    render();
  });
  $("levels").append(button);
}

$("headings-tab").addEventListener("click", () => {
  view = "headings";
  render();
});
$("landmarks-tab").addEventListener("click", () => {
  view = "landmarks";
  render();
});
$("search").addEventListener("input", render);
$("show-hidden").addEventListener("change", render);
$("refresh-btn").addEventListener("click", () => {
  lastScan = null;
  scan();
});

$("copy-btn").addEventListener("click", async () => {
  const text = visibleItems()
    .map((item) => `${"  ".repeat(depthOf(item))}${badgeOf(item)} ${item.text || (view === "headings" ? "(empty)" : "")}`.trimEnd())
    .join("\n");
  try {
    await navigator.clipboard.writeText(text);
    $("copy-btn").textContent = "Copied!";
  } catch (err) {
    $("copy-btn").textContent = "Failed";
  }
  setTimeout(() => ($("copy-btn").textContent = "Copy"), 1600);
});

chrome.tabs.onUpdated.addListener((id, change) => {
  if (id === tabId && change.status === "complete") scan();
});
setInterval(() => {
  if (!document.hidden) scan();
}, RESCAN_INTERVAL_MS);

render();
scan();
