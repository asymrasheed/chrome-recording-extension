// Side panel for the On-Page SEO Checker. Follows the active tab.

import { scanPage, goToItem } from "./headings-scan.js";
import { collectSeo, collectSeoExtras, checkLinkBatch, measureBatch, fetchPageFacts, checkSiteSetup, highlightLinks } from "./seo-scan.js";
import { analyzeSeo, toMarkdown, toFixPrompt, SECTIONS, TITLE_MAX_PX } from "./seo-analyze.js";
import { createPdf } from "./seo-pdf.js";
import { followActiveTab, offerAccess, unreadableMessage } from "./panel-tab.js";
import { copyText, saveFile, csvBlob } from "./panel-export.js";

const MAX_ITEMS = 200;
const MAX_ROWS = 500;
const MAX_SNAPSHOTS = 30;
const MAX_SAVED_PAGES = 200;
const BATCH_SIZE = 8;
const ICONS = { fail: "✕", warn: "!", pass: "✓", info: "i" };
const SPOKEN = { fail: "To fix", warn: "To improve", pass: "Passed", info: "Info" };

let tabId = null; // the tab being shown
const checkedTabs = new Map(); // tab id -> data, so going back to a tab is instant
const $ = (id) => document.getElementById(id);

let data = null; // { page, extras, headings, facts, linkResults }
let report = null;
let problemsOnly = false;
let scanning = false;
let scanAgain = false;
const openState = new Map(); // which <details> the user opened or closed
const sortState = new Map(); // table key -> { column, down }
let highlighting = false;
let running = null; // { action, label } while links or sizes are checked

async function runInTab(id, func, ...args) {
  const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: id }, func, args });
  return result;
}
const runInPage = (func, ...args) => runInTab(tabId, func, ...args);

// --- Saved per page: the keyword and the snapshots --------------------------

const storageKey = (url) => `seo:${url.split("#")[0]}`;

async function loadSaved(url) {
  const key = storageKey(url);
  return (await chrome.storage.local.get(key))[key] || {};
}

async function save(url, values) {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab || tab.incognito) return; // leave no trace of private browsing
  await chrome.storage.local.set({ [storageKey(url)]: { ...(await loadSaved(url)), ...values } });
}

// Keeps one snapshot per change (or per day), newest first.
async function saveSnapshot() {
  const { url, score, counts, checks } = report;
  const problems = checks
    .filter((c) => c.section !== "Keyword" && c.section !== "Performance" && (c.status === "fail" || c.status === "warn"))
    .map((c) => `${c.section}: ${c.title}`);
  const { snapshots = [] } = await loadSaved(url);
  const last = snapshots[0];
  const unchanged =
    last &&
    last.score === score &&
    last.problems.join() === problems.join() &&
    new Date(last.date).toDateString() === new Date().toDateString();
  if (!unchanged) snapshots.unshift({ date: Date.now(), score, fail: counts.fail, warn: counts.warn, problems });
  snapshots.length = Math.min(snapshots.length, MAX_SNAPSHOTS);
  await save(url, { snapshots, title: report.title, description: report.description });
  if (report?.url === url) renderSnapshots(snapshots);
  if (snapshots.length === 1) await forgetOldPages();
}

// Other saved pages of this site with the same title or description. The same
// page with other URL parameters doesn't count.
async function findDuplicates(page) {
  const [title, description] = [page.titles[0], page.descriptions[0]];
  const pathOf = (url) => url.split(/[?#]/)[0].replace(/\/$/, "");
  const others = Object.entries(await chrome.storage.local.get(null))
    .filter(([key]) => key.startsWith("seo:"))
    .map(([key, value]) => ({ ...value, url: key.slice(4) }))
    .filter((p) => sameOrigin(p.url, page.url) && pathOf(p.url) !== pathOf(page.url));
  const using = (field, text) => (text ? [...new Set(others.filter((p) => p[field] === text).map((p) => p.url))].slice(0, 20) : []);
  return { titles: using("title", title), descriptions: using("description", description) };
}

// The panel shows this image anyway, so measuring it sends nothing extra.
function measureShareImage(url) {
  if (!/^https?:\/\//i.test(url || "")) return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img.naturalWidth ? { width: img.naturalWidth, height: img.naturalHeight } : null);
    img.onerror = () => resolve(null);
    setTimeout(() => resolve(null), 5000);
    img.src = url;
  });
}

async function detectLanguage(text) {
  if (text.length < 300 || !chrome.i18n?.detectLanguage) return "";
  const { isReliable, languages } = await chrome.i18n.detectLanguage(text.slice(0, 5000));
  return isReliable && languages[0]?.percentage >= 80 ? languages[0].language : "";
}

// Every visited page is checked while the panel is open, so keep only recent ones.
async function forgetOldPages() {
  const saved = Object.entries(await chrome.storage.local.get(null)).filter(([key]) => key.startsWith("seo:"));
  if (saved.length <= MAX_SAVED_PAGES) return;
  const lastChecked = ([, value]) => value.snapshots?.[0]?.date || 0;
  saved.sort((a, b) => lastChecked(b) - lastChecked(a));
  await chrome.storage.local.remove(saved.slice(MAX_SAVED_PAGES).map(([key]) => key));
}

function renderSnapshots(snapshots) {
  $("snapshot-count").textContent = snapshots.length;
  $("snapshot-list").replaceChildren(
    ...snapshots.map((s, i) => {
      const li = make("li", "", `${new Date(s.date).toLocaleString()}: ${s.score}/100, ${s.fail} to fix, ${s.warn} to improve`);
      const older = snapshots[i + 1];
      if (older) {
        const fixed = older.problems.filter((p) => !s.problems.includes(p));
        const added = s.problems.filter((p) => !older.problems.includes(p));
        if (fixed.length) li.append(make("span", "change", `Fixed: ${fixed.join(", ")}`));
        if (added.length) li.append(make("span", "change", `New: ${added.join(", ")}`));
      }
      return li;
    })
  );
}

// --- Scanning ---------------------------------------------------------------

async function scan() {
  if (tabId === null) return;
  if (scanning) {
    scanAgain = true;
    return;
  }
  scanning = true;
  $("refresh-btn").disabled = true;
  do {
    scanAgain = false;
    const id = tabId;
    $("message").textContent = "Checking the page…";
    try {
      const result = await collect(id);
      if (id !== tabId) continue;
      checkedTabs.set(id, result);
      await show(result);
    } catch (err) {
      const message = await unreadableMessage();
      if (id !== tabId) continue;
      hideReport();
      $("message").textContent = message;
    }
  } while (scanAgain);
  scanning = false;
  $("refresh-btn").disabled = false;
}

async function collect(id) {
  const { headings } = await runInTab(id, scanPage);
  await runInTab(id, highlightLinks, []); // the link numbers are about to change
  const page = await runInTab(id, collectSeo);
  if (!page) throw new Error("The page changed during the check.");
  const canonical = page.canonicals.find((c) => !c.ignored)?.url || "";
  const wanted = new Set([page.url, canonical].map((u) => u.split("#")[0]).filter((u) => /^https?:/.test(u) && sameOrigin(u, page.url)));
  const [extras, facts, duplicates, shareImage, detectedLang] = await Promise.all([
    runInTab(id, collectSeoExtras),
    runInTab(id, fetchPageFacts, [...wanted]),
    findDuplicates(page),
    measureShareImage(page.og["og:image"]),
    detectLanguage(page.text),
  ]);
  if (!extras || !facts) throw new Error("The page changed during the check.");
  return { page, headings, extras, facts, duplicates, shareImage, detectedLang, linkResults: {}, site: null };
}

async function show(result) {
  const { page } = result;
  const samePage = data?.page.url === page.url;
  const saved = await loadSaved(page.url);
  if (checkedTabs.get(tabId) !== result) return; // the tab changed meanwhile
  data = result;
  highlighting = false;
  if (!samePage) {
    openState.clear();
    $("keyword").value = saved.keyword || "";
    $("try-title").value = page.titles[0] || "";
    $("try-description").value = page.descriptions[0] || "";
  }
  $("message").textContent = "";
  render();
  await saveSnapshot();
}

function hideReport() {
  data = null;
  report = null;
  $("report").hidden = true;
  $("page-url").textContent = "";
}

function switchTab(id) {
  if (highlighting) runInPage(highlightLinks, []).catch(() => {});
  highlighting = false;
  clearTimeout(typing); // a keyword still being typed belongs to the old page
  tabId = id;
  hideReport();
  $("message").textContent = "";
  if (scanning) scanAgain = true; // drops the old tab's result, then checks this one
  else if (checkedTabs.has(id)) show(checkedTabs.get(id));
  else scan();
}

// --- Rendering (page text only ever goes in through textContent) ------------

function make(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function makeDetails(key, openByDefault, className) {
  const details = make("details", className);
  details.open = openState.get(key) ?? openByDefault;
  // "click" on the summary, not "toggle": only a user's choice is remembered.
  const summary = make("summary");
  summary.addEventListener("click", () => openState.set(key, !details.open));
  details.append(summary);
  return { details, summary };
}

function renderItems(check, key) {
  const { details, summary } = makeDetails(key, false);
  if (check.code) {
    summary.textContent = "Show code";
    const copy = make("button", "small-btn", "Copy code");
    copy.type = "button";
    copy.addEventListener("click", () => copyText(copy, check.code));
    details.append(make("pre", "", check.code), copy);
    return details;
  }
  if (check.table) {
    summary.textContent = `Show all ${check.table.rows.length}`;
    details.append(renderTable(check.table, key));
    return details;
  }
  summary.textContent = check.items.length === 1 ? "Show 1 item" : `Show ${check.items.length} items`;
  const list = make("ul");
  for (const item of check.items.slice(0, MAX_ITEMS)) {
    const li = make("li");
    let holder = li;
    if (item.index !== undefined) {
      holder = make("button", "", "");
      holder.type = "button";
      holder.title = "Show on the page";
      holder.addEventListener("click", () => locate(item.index));
      li.append(holder);
    } else if (/^https?:\/\//i.test(item.url || "")) {
      holder = makeLink(item.url, "");
      li.append(holder);
    }
    holder.append(item.text);
    if (item.note) holder.append(make("span", "note", item.note));
    list.append(li);
  }
  if (check.items.length > MAX_ITEMS) list.append(make("li", "", `…and ${check.items.length - MAX_ITEMS} more`));
  details.append(list);
  return details;
}

function makeLink(url, text) {
  const link = make("a", "", text);
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

// Cells are text, or { text, sort } when they shouldn't sort alphabetically.
function renderTable({ columns, rows }, key) {
  const wrap = make("div", "table-wrap");
  const table = make("table");
  const headRow = make("tr");
  const body = make("tbody");
  const valueOf = (row, column) => row.cells[column]?.sort ?? row.cells[column];

  const headers = columns.map((name, column) => {
    const th = make("th");
    const button = make("button", "", name);
    button.type = "button";
    button.addEventListener("click", () => {
      const current = sortState.get(key);
      sortState.set(key, { column, down: current?.column === column && !current.down });
      fill();
    });
    th.append(button);
    headRow.append(th);
    return { th, button, name };
  });

  function fill() {
    const sort = sortState.get(key);
    headers.forEach(({ th, button, name }, column) => {
      const active = sort?.column === column;
      button.textContent = `${name} ${active ? (sort.down ? "↓" : "↑") : "↕"}`;
      th.setAttribute("aria-sort", active ? (sort.down ? "descending" : "ascending") : "none");
    });
    const sorted = [...rows];
    if (sort) {
      sorted.sort((a, b) => {
        const [x, y] = [valueOf(a, sort.column), valueOf(b, sort.column)];
        const order = typeof x === "number" ? x - y : String(x).localeCompare(String(y));
        return sort.down ? -order : order;
      });
    }
    body.replaceChildren(
      ...sorted.slice(0, MAX_ROWS).map((row) => {
        const tr = make("tr");
        row.cells.forEach((cell, column) => {
          const text = cell.text ?? cell;
          const td = make("td");
          if (column === 0 && row.index !== undefined) {
            const button = make("button", "", text);
            button.type = "button";
            button.title = "Show on the page";
            button.addEventListener("click", () => locate(row.index));
            td.append(button);
          } else if (column === 0 && /^https?:\/\//i.test(row.url || "")) {
            td.append(makeLink(row.url, text));
          } else td.textContent = text;
          tr.append(td);
        });
        return tr;
      })
    );
  }

  fill();
  const head = make("thead");
  head.append(headRow);
  table.append(head, body);
  wrap.append(table);
  const csv = make("button", "small-btn", "Download CSV");
  csv.type = "button";
  csv.addEventListener("click", () => {
    const lines = [columns, ...rows.map((r) => r.cells)].map((cells) => cells.map((cell) => cell.text ?? cell));
    saveFile(csvBlob(lines), `seo-report-${new URL(report.url).hostname || "page"}.csv`);
  });
  if (rows.length > MAX_ROWS) wrap.append(make("p", "check-detail", `Showing ${MAX_ROWS} of ${rows.length}.`));
  const holder = make("div");
  holder.append(wrap, csv);
  return holder;
}

const ACTIONS = {
  links: { label: "Check links", run: checkLinks },
  sizes: { label: "Measure sizes", run: measureSizes },
  languages: { label: "Check links back", run: checkLanguages },
  site: { label: "Check now", run: checkSite },
};

function renderAction(action) {
  const button = make("button", "small-btn", running?.action === action ? running.label : ACTIONS[action].label);
  button.type = "button";
  button.dataset.action = action;
  button.disabled = Boolean(running);
  button.addEventListener("click", ACTIONS[action].run);
  return button;
}

function renderCheck(check) {
  const row = make("div", "check");
  const icon = make("span", `icon ${check.status}`, ICONS[check.status]);
  icon.setAttribute("role", "img");
  icon.setAttribute("aria-label", SPOKEN[check.status]);
  const body = make("div");
  body.append(make("p", "check-title", check.title), make("p", "check-detail", check.detail));
  if (check.action) body.append(renderAction(check.action));
  if (check.items?.length || check.code || check.table) body.append(renderItems(check, `${check.section}/${check.title}`));
  if (check.doc) {
    body.append(makeLink(check.doc, check.status === "fail" || check.status === "warn" ? "How to fix this" : "Learn more"));
  }
  row.append(icon, body);
  return row;
}

function renderSection(name) {
  const order = ["fail", "warn", "info", "pass"];
  const checks = report.checks
    .filter((c) => c.section === name)
    .sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
  const problems = checks.filter((c) => c.status === "fail" || c.status === "warn");
  const shown = problemsOnly ? problems : checks;
  if (shown.length === 0) return null;

  const { details, summary } = makeDetails(name, problems.length > 0, "section");
  const worst = checks.find((c) => c.status !== "info")?.status || "info";
  const tally = problems.length
    ? `${problems.length} ${problems.length === 1 ? "problem" : "problems"}`
    : worst === "pass" ? "Good" : "Info";
  summary.append(name, make("span", `tally ${worst}`, tally));
  details.append(...shown.map(renderCheck));
  return details;
}

const shorten = (text, max) => {
  const chars = [...text];
  return chars.length > max ? `${chars.slice(0, max).join("").trimEnd()}…` : text;
};

const ruler = document.createElement("canvas").getContext("2d");
function titleWidth(text) {
  ruler.font = "20px Arial, sans-serif"; // what Google uses on desktop
  return ruler.measureText(text).width;
}

function fitTitle(text) {
  if (titleWidth(text) <= TITLE_MAX_PX) return text;
  const chars = [...text];
  while (chars.length && titleWidth(`${chars.join("")}…`) > TITLE_MAX_PX) chars.pop();
  return `${chars.join("").trimEnd()}…`;
}

function renderSnippet() {
  const title = $("try-title").value.trim();
  const description = $("try-description").value.trim();
  $("serp-title").textContent = fitTitle(title || "(no title)");
  $("serp-description").textContent = shorten(description || "(no description: Google will choose text from the page)", 160);
  $("try-title-size").textContent = `(${[...title].length} characters, ${Math.round(titleWidth(title))} of about ${TITLE_MAX_PX} px)`;
  $("try-description-size").textContent = `(${[...description].length} of about 160 characters)`;
}

function renderPreviews() {
  const { page } = data;
  const url = new URL(page.url);
  const path = url.pathname.split("/").filter(Boolean).map((part) => {
    try {
      return decodeURIComponent(part);
    } catch (err) {
      return part;
    }
  });
  $("serp-url").textContent = shorten([url.origin, ...path].join(" › "), 70);
  renderSnippet();

  $("social-title").textContent = page.og["og:title"] || report.title || "(no title)";
  $("social-description").textContent = shorten(page.og["og:description"] || report.description, 160);
  const image = page.og["og:image"] || page.twitter["twitter:image"] || "";
  const img = $("social-image");
  if (!/^https?:\/\//i.test(image)) {
    img.hidden = true;
    img.removeAttribute("src");
  } else if (img.getAttribute("src") !== image) {
    img.hidden = false;
    img.src = image;
  }
}

function render() {
  if (!data) return;
  const keyword = $("keyword").value.trim();
  report = analyzeSeo({ ...data, keyword, titleWidth: titleWidth(data.page.titles[0] || "") });

  $("report").hidden = false;
  $("page-url").textContent = report.url;
  $("score").textContent = report.score;
  $("score-ring").style.setProperty("--score", report.score);
  $("score-ring").className = report.score >= 80 ? "" : report.score >= 50 ? "mid" : "low";
  $("score-label").textContent = report.score >= 90 ? "Excellent" : report.score >= 80 ? "Good" : report.score >= 50 ? "Needs work" : "Poor";
  $("score-counts").textContent = `${report.counts.fail} to fix · ${report.counts.warn} to improve · ${report.counts.pass} passed`;
  $("blocked").hidden = report.indexable;
  renderPreviews();

  renderHighlight();
  $("show-all").setAttribute("aria-pressed", String(!problemsOnly));
  $("show-problems").setAttribute("aria-pressed", String(problemsOnly));
  const sections = SECTIONS.map(renderSection).filter(Boolean);
  $("sections").replaceChildren(...(sections.length ? sections : [make("p", "", "No problems found.")]));
}

// --- Actions ----------------------------------------------------------------

// Works through a list in small batches, showing progress on the button.
// Results are dropped if the page was rechecked or left in the meantime.
async function runBatches(action, items, func, apply) {
  if (running || !data) return;
  const started = data;
  const progress = (done) => {
    running = { action, label: items.length > 1 ? `Checking ${done} of ${items.length}…` : "Checking…" };
    document.querySelectorAll("[data-action]").forEach((b) => {
      b.disabled = true;
      if (b.dataset.action === action) b.textContent = running.label;
    });
  };
  try {
    for (let i = 0; i < items.length && data === started; i += BATCH_SIZE) {
      progress(i);
      const batch = items.slice(i, i + BATCH_SIZE);
      const results = await runInPage(func, action === "site" ? batch[0] : batch);
      if (data === started && results) apply(results);
    }
  } catch (err) {
    $("message").textContent = "The check stopped because the page can't be reached any more. Click Recheck.";
  } finally {
    running = null;
    if (data) render();
  }
}

function sameOrigin(a, b) {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch (err) {
    return false;
  }
}
const onThisSite = (url) => sameOrigin(url, data.page.url);

function checkLanguages() {
  const urls = data.page.hreflangs.map((h) => h.url.split("#")[0]).filter((u) => onThisSite(u) && !(u in data.facts));
  return runBatches("languages", [...new Set(urls)], fetchPageFacts, (results) => Object.assign(data.facts, results));
}

async function checkSite() {
  const canonical = data.page.canonicals.find((c) => !c.ignored)?.url || "";
  const slash = (url) => (url.endsWith("/") ? url.slice(0, -1) : `${url}/`);
  const own = [data.page.url, canonical].filter(Boolean).map((u) => u.split("#")[0]);
  const listed = [...(data.extras.robots?.text || "").matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map((m) => m[1]);
  const started = data;
  await runBatches("site", [{ listed, wanted: [...new Set([...own, ...own.map(slash)])] }], checkSiteSetup, (result) => (started.site = result));
}

async function toggleHighlight() {
  if (!data) return;
  const web = data.page.links.filter((l) => l.kind === "internal" || l.kind === "external");
  const pick = (test) => web.filter(test).map((l) => l.index);
  const groups = highlighting
    ? []
    : [
        { color: "#3b82f6", indexes: pick((l) => l.kind === "internal" && !l.nofollow.length) },
        { color: "#f59e0b", indexes: pick((l) => l.kind === "external" && !l.nofollow.length) },
        { color: "#ef4444", indexes: pick((l) => l.nofollow.length) },
      ];
  try {
    await runInPage(highlightLinks, groups);
    highlighting = !highlighting;
  } catch (err) {
    $("message").textContent = "The page can't be reached any more. Click Recheck.";
  }
  renderHighlight();
}

function renderHighlight() {
  $("highlight-btn").setAttribute("aria-pressed", String(highlighting));
  $("highlight-key").hidden = !highlighting;
}

function checkLinks() {
  // Links that do something when opened are never visited.
  const risky = /log-?_?out|sign-?_?out|delete|remove|unsubscribe|add-to-cart/i;
  const urls = data.page.links
    .filter((l) => l.kind === "internal" && onThisSite(l.url) && !risky.test(l.url))
    .map((l) => l.url.split("#")[0]);
  return runBatches("links", [...new Set(urls)], checkLinkBatch, (results) => Object.assign(data.linkResults, results));
}

function measureSizes() {
  const { images, resourceList } = data.page;
  const files = new Map();
  for (const r of resourceList) if (!r.bytes && onThisSite(r.url)) files.set(r.url, { url: r.url, image: r.kind === "Images" });
  for (const i of images) if (!i.bytes && !i.inline && onThisSite(i.src)) files.set(i.src, { url: i.src, image: true });
  if (files.size === 0) {
    $("message").textContent = "The files without a size are on other sites, which can't be measured.";
    $("message").scrollIntoView({ block: "center" });
    return;
  }
  return runBatches("sizes", [...files.values()], measureBatch, (results) => {
    for (const i of images) if (results[i.src]) i.bytes ||= results[i.src].bytes;
    for (const r of resourceList) {
      const found = results[r.url];
      if (!found) continue;
      r.bytes ||= found.bytes;
      r.type ||= found.type;
      r.status ||= found.status;
    }
  });
}

async function locate(index) {
  const result = await runInPage(goToItem, index).catch(() => "gone");
  $("message").textContent =
    result === "ok" ? "" : result === "hidden" ? "That item is hidden, so there's nothing to scroll to." : "That item is no longer on the page. Click Recheck.";
  if (result !== "ok") $("message").scrollIntoView({ block: "center" });
}

const markdown = () => toMarkdown(report, $("keyword").value.trim(), new Date().toLocaleString());

function download(text, type, extension) {
  const name = new URL(report.url).hostname || "page";
  saveFile(new Blob([text], { type }), `seo-report-${name}.${extension}`);
}

$("refresh-btn").addEventListener("click", scan);
$("highlight-btn").addEventListener("click", toggleHighlight);
$("try-title").addEventListener("input", renderSnippet);
$("try-description").addEventListener("input", renderSnippet);
$("show-all").addEventListener("click", () => {
  problemsOnly = false;
  render();
});
$("show-problems").addEventListener("click", () => {
  problemsOnly = true;
  render();
});
$("social-image").addEventListener("error", () => ($("social-image").hidden = true));

let typing = null;
$("keyword").addEventListener("input", () => {
  clearTimeout(typing);
  typing = setTimeout(() => {
    if (!data) return;
    render();
    save(data.page.url, { keyword: $("keyword").value.trim() });
  }, 300);
});

$("copy-btn").addEventListener("click", () => copyText($("copy-btn"), markdown()));
$("prompt-btn").addEventListener("click", () => copyText($("prompt-btn"), toFixPrompt(report, $("keyword").value.trim())));
$("pdf-btn").addEventListener("click", async () => {
  const button = $("pdf-btn");
  button.disabled = true;
  button.textContent = "Creating PDF…";
  const name = `seo-report-${new URL(report.url).hostname || "page"}.pdf`;
  try {
    saveFile(await createPdf(report, $("keyword").value.trim(), new Date().toLocaleString()), name);
    button.textContent = "Download PDF";
  } catch (err) {
    button.textContent = "PDF failed, try again";
  }
  button.disabled = false;
});
$("md-btn").addEventListener("click", () => download(markdown(), "text/markdown", "md"));
$("json-btn").addEventListener("click", () =>
  download(JSON.stringify({ ...report, keyword: $("keyword").value.trim(), date: new Date().toISOString() }, null, 2), "application/json", "json")
);

chrome.tabs.onUpdated.addListener((id, change) => {
  if (change.status) checkedTabs.delete(id);
  if (id === tabId && change.status === "complete") scan();
});
chrome.tabs.onRemoved.addListener((id) => checkedTabs.delete(id));

// Single-page apps change address without loading a new page.
setInterval(async () => {
  if (document.hidden || scanning || !data) return;
  const url = await runInPage(() => location.href).catch(() => null);
  if (url && data && url.split("#")[0] !== data.page.url.split("#")[0]) scan();
}, 2000);

offerAccess(scan);
followActiveTab(switchTab);
