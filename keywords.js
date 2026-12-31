// Side panel for the Keyword Extractor. Follows the active tab.

import { collectKeywords, highlightKeyword, stepKeyword } from "./keywords-scan.js";
import { analyzeKeywords, compareKeywords, toKeywordPrompt, PLACES, MAX_LENGTH } from "./keywords-analyze.js";
import { hasCommonWords } from "./keywords-words.js";
import { createKeywordPdf } from "./keywords-pdf.js";
import { followActiveTab, offerAccess, unreadableMessage } from "./panel-tab.js";
import { copyText, saveFile, csvBlob } from "./panel-export.js";

const MAX_ROWS = 300;
const MAX_TARGETS = 50;
const MAX_SITES = 200; // websites whose keyword lists are remembered
const $ = (id) => document.getElementById(id);

let tabId = null; // the tab being shown
let page = null; // what collectKeywords() returned
let detected = ""; // language of the text, if Chrome is sure
let report = null;
let targets = [];
let compared = null; // { id, url, page, detected, rows }
let scanning = false;
let settings = { scope: "main", keepCommon: false, mergeForms: true, includeHidden: false, ignore: "", targets: {} };
let shownLength = 0; // 0 is all lengths
let shownGroup = "there";
const sorting = new Map(); // table id -> { column, down }

const placeName = (id) => PLACES.find(([p]) => p === id)[2];
const percent = (n) => `${n.toFixed(n < 0.1 ? 2 : 1)}%`;
const times = (n) => (n === 1 ? "once" : `${n} times`);

async function runInTab(id, func, ...args) {
  const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: id }, func, args });
  return result;
}

function make(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function button(text, onClick, className = "small-btn") {
  const el = make("button", className, text);
  el.type = "button";
  el.addEventListener("click", onClick);
  return el;
}

// ---- Reading the page ----

async function languageOf(data) {
  const text = data.blocks.filter((b) => b.main && !b.hidden).map((b) => b.text).join(" ").slice(0, 5000);
  if (text.length < 200 || !chrome.i18n?.detectLanguage) return "";
  const { isReliable, languages } = await chrome.i18n.detectLanguage(text);
  return (isReliable && languages[0]?.percentage >= 80 && languages[0].language) || "";
}

async function scan() {
  if (scanning || tabId === null) return;
  scanning = true;
  const id = tabId;
  $("message").textContent = "Reading the page…";
  try {
    const result = await runInTab(id, collectKeywords);
    if (!result) throw new Error("The page changed during the check.");
    const language = await languageOf(result);
    if (id !== tabId) return;
    const samePage = page?.url === result.url;
    page = result;
    detected = language;
    if (!samePage) {
      $("targets").value = settings.targets[hostOf(page.url)] || "";
      hideMarker();
    }
    $("message").textContent = "";
    update();
  } catch (err) {
    const message = await unreadableMessage();
    if (id !== tabId) return;
    page = report = null;
    $("report").hidden = true;
    $("page-title").textContent = "";
    $("message").textContent = message;
  } finally {
    scanning = false;
    if (id !== tabId) scan(); // the tab changed meanwhile
  }
}

const hostOf = (url) => new URL(url).hostname;
const options = (language, data) => ({
  scope: settings.scope,
  keepCommon: settings.keepCommon,
  mergeForms: settings.mergeForms,
  includeHidden: settings.includeHidden,
  ignore: settings.ignore.split(/[,\n]/).map((w) => w.trim()).filter(Boolean),
  lang: language || data.lang,
});

function update() {
  if (!page) return;
  report = analyzeKeywords(page, options(detected, page));
  targets = [...new Set($("targets").value.split("\n").map((t) => t.trim()).filter(Boolean))].slice(0, MAX_TARGETS).map(report.find);
  if (compared) compared.rows = compareWith(compared);
  render();
}

// ---- Showing the results (page text only ever goes in through textContent) ----

function wordButton(entry) {
  const el = button(entry.text, () => mark(entry), "word");
  el.title = "Show on the page";
  return el;
}

function placeMarks(ids) {
  const box = make("span", "places");
  for (const [id, short, name] of PLACES) {
    if (!ids.includes(id)) continue;
    const el = make("span", "place", short);
    el.title = name;
    el.setAttribute("aria-label", name);
    box.append(el);
  }
  return box;
}

// columns: [{ name, value(row), cell?(row) }]. value sorts and exports.
function table(id, columns, rows, empty) {
  if (!rows.length) return make("p", "hint", empty);
  const el = make("table");
  const head = make("tr");
  const body = make("tbody");
  const note = make("p", "hint");
  const headers = columns.map((column, index) => {
    const th = make("th");
    const sort = button("", () => {
      const now = sorting.get(id);
      sorting.set(id, { column: index, down: now?.column === index ? !now.down : typeof column.value(rows[0]) === "number" });
      fill();
    }, "");
    th.append(sort);
    head.append(th);
    return { th, sort };
  });
  function fill() {
    const by = sorting.get(id);
    const list = [...rows];
    if (by) {
      const { value } = columns[by.column];
      list.sort((a, b) => {
        const [x, y] = [value(a), value(b)];
        const order = typeof x === "number" ? x - y : String(x).localeCompare(String(y));
        return by.down ? -order : order;
      });
    }
    headers.forEach(({ th, sort }, index) => {
      sort.textContent = `${columns[index].name}${by?.column === index ? (by.down ? " ↓" : " ↑") : ""}`;
      th.setAttribute("aria-sort", by?.column === index ? (by.down ? "descending" : "ascending") : "none");
    });
    body.replaceChildren(
      ...list.slice(0, MAX_ROWS).map((row) => {
        const tr = make("tr");
        for (const column of columns) {
          const td = make("td");
          td.append(column.cell ? column.cell(row) : String(column.value(row)));
          tr.append(td);
        }
        return tr;
      })
    );
    note.textContent = list.length > MAX_ROWS ? `Showing ${MAX_ROWS} of ${list.length}. Search to narrow it down, or download the CSV for all.` : "";
  }
  fill();
  const thead = make("thead");
  thead.append(head);
  el.append(thead, body);
  const wrap = make("div", "table-wrap");
  wrap.append(el);
  const holder = make("div");
  holder.append(wrap, note);
  return holder;
}

function tabs(id, choices, chosen, onChoose) {
  $(id).replaceChildren(
    ...choices.map(([value, text]) => {
      const el = button(text, () => onChoose(value), "");
      el.setAttribute("aria-pressed", String(value === chosen));
      return el;
    })
  );
}

const KEYWORD_COLUMNS = [
  { name: "Keyword", value: (k) => k.text, cell: wordButton },
  { name: "Times", value: (k) => k.count },
  { name: "Density", value: (k) => k.density, cell: (k) => percent(k.density) },
  { name: "Early", value: (k) => k.prominence },
  { name: "Found in", value: (k) => k.places.length, cell: (k) => placeMarks(k.places) },
];

function renderKeywords() {
  const count = (n) => report.keywords.filter((k) => !n || k.length === n).length;
  tabs("lengths", [[0, "All"], ...Array.from({ length: MAX_LENGTH }, (_, i) => [i + 1, `${i + 1} word${i ? "s" : ""} (${count(i + 1)})`])], shownLength, (n) => {
    shownLength = n;
    renderKeywords();
  });
  const query = $("search").value.trim().toLowerCase();
  const rows = report.keywords.filter((k) => (!shownLength || k.length === shownLength) && (!query || k.text.toLowerCase().includes(query)));
  $("keywords").replaceChildren(table("keywords", KEYWORD_COLUMNS, rows, query ? "Nothing matches your search." : "None found."));
}

function renderTargets() {
  $("target-list").replaceChildren(
    ...targets.map((t) => {
      const li = make("li");
      const line = make("div");
      line.append(wordButton(t), ` ${t.count ? `${times(t.count)}, ${percent(t.density)} ` : "not in the text "}`, placeMarks(t.places));
      li.append(line);
      const notes = [];
      if (t.missing.length) notes.push(`Not in: ${t.missing.map((id) => placeName(id).toLowerCase()).join(", ")}.`);
      if (!t.count && t.absentWords.length) notes.push(`Words not used at all: ${t.absentWords.join(", ")}.`);
      else if (!t.count) notes.push("Its words are used, but not as one phrase.");
      if (notes.length) li.append(make("p", "hint", notes.join(" ")));
      return li;
    })
  );
}

function render() {
  const { totals, topics, questions, names, declared, linkTexts, lang } = report;
  $("report").hidden = false;
  $("page-title").textContent = page.title || page.url;
  const facts = [
    ["Words", totals.words.toLocaleString()],
    ["Different words", totals.unique.toLocaleString()],
    ["Sentences", totals.sentences.toLocaleString()],
    ["Characters", totals.characters.toLocaleString()],
    ["Reading time", `${totals.minutes} min`],
    ["Language", lang || "Unknown"],
  ];
  $("totals").replaceChildren(
    ...facts.map(([name, value]) => {
      const box = make("div");
      box.append(make("dt", "", name), make("dd", "", value));
      return box;
    })
  );
  if (settings.scope === "selection" && !page.selection.length) $("message").textContent = "Select some text on the page, then click Recheck.";
  else if (!totals.words) $("message").textContent = settings.scope === "main" ? "No text found in the main content. Try the whole page under “What to read”." : "No text found.";
  else if (!hasCommonWords(lang) && !settings.keepCommon) $("message").textContent = "Common words can't be filtered in this language, so some may show up in the lists.";
  else $("message").textContent = "";

  $("topics").replaceChildren(
    ...(topics.length
      ? topics.map((k) => {
          const li = make("li");
          const bar = make("span", "bar");
          bar.style.setProperty("--share", `${k.relevance}%`);
          li.append(wordButton(k), make("span", "count", times(k.count)), bar);
          return li;
        })
      : [make("li", "hint", "Not enough text.")])
  );
  renderTargets();
  renderKeywords();
  renderComparison();

  const show = (id, counter, columns, rows, empty) => {
    $(counter).textContent = `(${rows.length})`;
    $(id).replaceChildren(table(id, columns, rows, empty));
  };
  show("questions", "question-count", [{ name: "Question", value: (q) => q.text }, { name: "Found in", value: (q) => q.from }], questions, "No questions found. Answering common ones can help readers.");
  show("names", "name-count", [{ name: "Name", value: (n) => n.text, cell: (n) => (n.count ? wordButton(report.find(n.text)) : n.text) }, { name: "Times", value: (n) => n.count }, { name: "Found in", value: (n) => n.from }], names, "None found. Names are recognised by their capital letters, which doesn't work in every language.");
  show("declared", "declared-count", [{ name: "Keyword", value: (d) => d.text, cell: (d) => wordButton(report.find(d.text)) }, { name: "Listed in", value: (d) => d.from }, { name: "In the text", value: (d) => (d.used ? "Yes" : "No") }], declared, "None. That's fine: Google ignores the keywords tag.");
  show("link-texts", "link-count", [{ name: "Text", value: (l) => l.text, cell: (l) => wordButton(report.find(l.text)) }, { name: "Links", value: (l) => l.count }, { name: "This site", value: (l) => l.internal }, { name: "Others", value: (l) => l.external }], linkTexts, "No links with text.");
}

$("places-key").textContent = `Found in: ${PLACES.map(([, short, name]) => `${short} = ${name.toLowerCase()}`).join(", ")}.`;

// ---- Marking a keyword on the page ----

async function mark(entry) {
  const found = await runInTab(tabId, highlightKeyword, entry.forms, report.lang).catch(() => null);
  $("marker").hidden = false;
  $("marker-text").textContent = entry.text;
  $("google-link").href = `https://www.google.com/search?q=${encodeURIComponent(entry.text)}`;
  $("trends-link").href = `https://trends.google.com/trends/explore?q=${encodeURIComponent(entry.text)}`;
  $("previous-btn").disabled = $("next-btn").disabled = !found;
  if (found === null) $("marker-count").textContent = "can't be shown. Click Recheck.";
  else if (!found) $("marker-count").textContent = "isn't in the visible text.";
  else step(1, found);
  marked = found;
}

let marked = 0;
async function step(by, total = marked) {
  const at = await runInTab(tabId, stepKeyword, by).catch(() => 0);
  $("marker-count").textContent = at ? `${at} of ${total} on the page` : "can't be shown. Click Recheck.";
}
function hideMarker() {
  $("marker").hidden = true;
}
$("next-btn").addEventListener("click", () => step(1));
$("previous-btn").addEventListener("click", () => step(-1));
$("clear-btn").addEventListener("click", () => {
  runInTab(tabId, highlightKeyword, [], "").catch(() => {});
  hideMarker();
});

// ---- Comparing ----

async function listTabs() {
  const open = (await chrome.tabs.query({})).filter((t) => t.id !== tabId && /^https?:/.test(t.url || ""));
  const wanted = compared && open.some((t) => t.id === compared.id) ? String(compared.id) : "";
  $("other").replaceChildren(new Option(open.length ? "Choose a page…" : "No other readable tabs", ""), ...open.map((t) => new Option(t.title || t.url, t.id)));
  $("other").value = wanted;
}

function compareWith(other) {
  // Selected text only makes sense on one page.
  const scope = settings.scope === "selection" ? "main" : settings.scope;
  return compareKeywords(analyzeKeywords(page, { ...options(detected, page), scope }), analyzeKeywords(other.page, { ...options(other.detected, other.page), scope }));
}

async function compare() {
  const id = Number($("other").value);
  if (!id) compared = null;
  else {
    try {
      const other = await runInTab(id, collectKeywords);
      compared = { id, url: other.url, page: other, detected: await languageOf(other) };
      compared.rows = compareWith(compared);
    } catch (err) {
      compared = null;
      $("comparison").replaceChildren(make("p", "hint", await unreadableMessage()));
      $("groups").hidden = true;
      return;
    }
  }
  renderComparison();
}

function renderComparison() {
  $("groups").hidden = !compared;
  if (!compared) {
    $("comparison").replaceChildren();
    return;
  }
  const count = (group) => compared.rows.filter((r) => r.group === group).length;
  tabs("groups", [["there", `Only there (${count("there")})`], ["both", `Both (${count("both")})`], ["here", `Only here (${count("here")})`]], shownGroup, (group) => {
    shownGroup = group;
    renderComparison();
  });
  const columns = [
    { name: "Keyword", value: (r) => r.text, cell: (r) => (r.here ? wordButton(r) : r.text) },
    { name: "Here", value: (r) => r.here, cell: (r) => (r.here ? `${r.here} (${percent(r.hereDensity)})` : "0") },
    { name: "There", value: (r) => r.there, cell: (r) => (r.there ? `${r.there} (${percent(r.thereDensity)})` : "0") },
  ];
  $("comparison").replaceChildren(
    make("p", "hint", shownGroup === "there" ? "Topics the other page covers and yours doesn't. Add them only where they help your readers." : "Most relevant first."),
    table("comparison", columns, compared.rows.filter((r) => r.group === shownGroup), "None.")
  );
}
$("other").addEventListener("change", compare);

// ---- Settings ----

const CHECKS = { "keep-common": "keepCommon", "merge-forms": "mergeForms", "include-hidden": "includeHidden" };
async function change(values) {
  settings = { ...settings, ...values };
  await chrome.storage.local.set({ "keywords:settings": settings });
}
$("scope").addEventListener("change", () => {
  change({ scope: $("scope").value });
  scan(); // the selection may be new
});
for (const [id, key] of Object.entries(CHECKS)) {
  $(id).addEventListener("change", () => {
    change({ [key]: $(id).checked });
    update();
  });
}

let typing = null;
const later = (action) => {
  clearTimeout(typing);
  typing = setTimeout(action, 300);
};
$("ignore").addEventListener("input", () => later(() => {
  change({ ignore: $("ignore").value });
  update();
}));
$("targets").addEventListener("input", () => later(async () => {
  if (!page) return;
  update();
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab || tab.incognito) return; // leave no trace of private browsing
  const { [hostOf(page.url)]: old, ...others } = settings.targets;
  const text = $("targets").value.trim();
  const kept = Object.entries(others).slice(-(MAX_SITES - 1));
  change({ targets: Object.fromEntries(text ? [...kept, [hostOf(page.url), text]] : kept) });
}));
$("search").addEventListener("input", () => report && renderKeywords());
$("refresh-btn").addEventListener("click", async () => {
  await scan();
  await listTabs();
  if (compared) compare();
});

// ---- Export ----

const fileName = (extension) => `keywords-${hostOf(report.url) || "page"}.${extension}`;
const exportRows = () => [
  ["Page", "Keyword", "Words", "Times", "Density %", "Early (0-100)", ...PLACES.map(([, , name]) => name)],
  ...report.keywords.map((k) => [report.url, k.text, k.length, k.count, k.density.toFixed(2), k.prominence, ...PLACES.map(([id]) => (k.places.includes(id) ? "Yes" : ""))]),
];

$("prompt-btn").addEventListener("click", () => copyText($("prompt-btn"), toKeywordPrompt(report, targets, compared)));
// Tabs between the columns, so it pastes into a spreadsheet as a table.
$("copy-btn").addEventListener("click", () => copyText($("copy-btn"), ["Keyword\tTimes\tDensity", ...report.keywords.map((k) => `${k.text}\t${k.count}\t${percent(k.density)}`)].join("\n")));
$("csv-btn").addEventListener("click", () => saveFile(csvBlob(exportRows()), fileName("csv")));
$("json-btn").addEventListener("click", () => {
  const strip = ({ forms, key, score, ...k }) => ({ ...k, density: Number(k.density.toFixed(3)) });
  const { find, keywords, topics, ...rest } = report;
  const data = { ...rest, topics: topics.map(strip), keywords: keywords.map(strip), targets: targets.map(strip), comparedWith: compared && { url: compared.url, rows: compared.rows.map(({ forms, key, score, ...r }) => r) } };
  saveFile(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }), fileName("json"));
});
$("pdf-btn").addEventListener("click", async () => {
  const el = $("pdf-btn");
  el.disabled = true;
  el.textContent = "Creating PDF…";
  const name = fileName("pdf");
  try {
    saveFile(await createKeywordPdf(report, targets, compared, new Date().toLocaleString()), name);
    el.textContent = "Download PDF";
  } catch (err) {
    el.textContent = "PDF failed, try again";
  }
  el.disabled = false;
});

// ---- Start ----

const saved = (await chrome.storage.local.get("keywords:settings"))["keywords:settings"];
settings = { ...settings, ...saved };
$("scope").value = settings.scope;
$("ignore").value = settings.ignore;
for (const [id, key] of Object.entries(CHECKS)) $(id).checked = settings[key];

chrome.tabs.onUpdated.addListener((id, info) => {
  if (id === tabId && info.status === "complete") scan();
  if (info.status === "complete" || info.title) listTabs();
});
chrome.tabs.onRemoved.addListener(() => listTabs());
// Single-page apps change address without loading a new page.
setInterval(async () => {
  if (document.hidden || scanning || !page) return;
  const url = await runInTab(tabId, () => location.href).catch(() => null);
  if (url && page && url.split("#")[0] !== page.url.split("#")[0]) scan();
}, 2000);

offerAccess(() => {
  scan();
  listTabs();
});
followActiveTab((id) => {
  if (!$("marker").hidden) runInTab(tabId, highlightKeyword, [], "").catch(() => {});
  clearTimeout(typing); // text still being typed belongs to the old page
  tabId = id;
  page = report = compared = null;
  hideMarker();
  $("report").hidden = true;
  $("page-title").textContent = "";
  $("message").textContent = "";
  scan();
  listTabs();
});
