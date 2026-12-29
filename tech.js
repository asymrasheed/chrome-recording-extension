// Side panel for the Technology Checker. Follows the active tab.

import { RULES } from "./tech-rules.js";
import { WANTED, collectTech, readPageVariables, readHeaders, detectTech } from "./tech-scan.js";
import { followActiveTab, offerAccess, unreadableMessage } from "./panel-tab.js";
import { copyText, saveFile, csvBlob } from "./panel-export.js";

const RESCAN_INTERVAL_MS = 5000; // many tools load well after the page itself

const $ = (id) => document.getElementById(id);

let tabId = null; // the tab being shown
let data = null; // { url, title, items, headersRead }
let lastResult = null; // JSON of data, to skip pointless re-renders
let scanning = false;
let headerCache = { key: null, headers: null }; // headers don't change between rescans

async function runInTab(id, func, arg, world = "ISOLATED") {
  const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: id }, func, args: [arg], world });
  return result;
}

async function headersOf(id, url) {
  const key = `${id} ${url.split("#")[0]}`;
  if (headerCache.key !== key) headerCache = { key, headers: await runInTab(id, readHeaders, WANTED.headers) };
  return headerCache.headers;
}

async function scan() {
  if (scanning || tabId === null) return;
  scanning = true;
  const id = tabId;
  if (!data) $("message").textContent = "Checking the page…";
  try {
    const page = await runInTab(id, collectTech, WANTED);
    const [variables, headers] = await Promise.all([
      runInTab(id, readPageVariables, WANTED.variables, "MAIN"),
      headersOf(id, page.url),
    ]);
    if (id !== tabId) return;
    const result = {
      url: page.url,
      title: page.title,
      items: detectTech({ page, variables: variables || {}, headers }),
      headersRead: headers !== null,
    };
    const json = JSON.stringify(result);
    if (json === lastResult) return;
    lastResult = json;
    data = result;
    render();
  } catch (err) {
    const message = await unreadableMessage();
    if (id !== tabId) return;
    clear();
    $("message").textContent = message;
  } finally {
    scanning = false;
    if (id !== tabId) scan(); // the tab changed meanwhile
  }
}

function clear() {
  data = null;
  lastResult = null;
  render();
}

function make(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

function renderItem(item) {
  const link = make("a", "", item.name);
  link.href = `https://${item.site}`;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  const heading = make("p");
  heading.append(link);
  if (item.version) heading.append(make("span", "version", item.version));

  const body = make("div");
  body.append(heading, make("p", "evidence", item.evidence.join(" · ")));
  const initial = make("span", "initial", item.name[0].toUpperCase());
  initial.setAttribute("aria-hidden", "true");
  const row = make("div", "tech");
  row.append(initial, body);
  return row;
}

function render() {
  const items = data?.items || [];
  $("page-title").textContent = data?.title || data?.url || "";
  $("copy-btn").disabled = $("csv-btn").disabled = items.length === 0;
  $("note").hidden = !data;
  const nodes = [];
  let category = null;
  for (const item of items) {
    if (item.category !== category) nodes.push(make("h2", "", (category = item.category)));
    nodes.push(renderItem(item));
  }
  $("results").replaceChildren(...nodes);
  if (!data) return;
  const count = items.length ? `${items.length} ${items.length === 1 ? "technology" : "technologies"} found.` : "None of the known technologies were found.";
  $("message").textContent = data.headersRead ? count : `${count} The server's response couldn't be read, so hosting and server details may be missing.`;
}

$("rule-count").textContent = Math.floor(RULES.length / 10) * 10;
$("refresh-btn").addEventListener("click", () => {
  headerCache = { key: null, headers: null };
  clear();
  scan();
});
$("copy-btn").addEventListener("click", () => {
  const lines = data.items.map((i) => `${i.category}: ${i.name}${i.version ? ` ${i.version}` : ""}`);
  copyText($("copy-btn"), `${data.url}\n${lines.join("\n")}\n`);
});
// The address is in every row, so files from several sites can be combined.
$("csv-btn").addEventListener("click", () => {
  const rows = data.items.map((i) => [data.url, i.category, i.name, i.version, i.evidence.join("; ")]);
  const name = new URL(data.url).hostname || "page";
  saveFile(csvBlob([["Page", "Category", "Technology", "Version", "How it was found"], ...rows]), `technologies-${name}.csv`);
});

chrome.tabs.onUpdated.addListener((id, change) => {
  if (id !== tabId || change.status !== "complete") return;
  headerCache = { key: null, headers: null };
  scan();
});
setInterval(() => {
  if (!document.hidden) scan();
}, RESCAN_INTERVAL_MS);

offerAccess(scan);
followActiveTab((id) => {
  tabId = id;
  clear();
  $("message").textContent = "";
  scan();
});
