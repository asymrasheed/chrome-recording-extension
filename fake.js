// Side panel for Fake Data. Follows the active tab.

import { COUNTRIES } from "./fake-people.js";
import { TYPES, makePerson, parseCsv } from "./fake-values.js";
import { ruleFor, guessType } from "./fake-plan.js";
import { DEFAULTS, loadFake, scanFields, fillTab, undoFill } from "./fake-run.js";
import { showField } from "./fake-page.js";
import { followActiveTab, offerAccess, unreadableMessage } from "./panel-tab.js";
import { copyText, saveFile, csvBlob } from "./panel-export.js";

const RESCAN_INTERVAL_MS = 3000;
const MAX_CSV_ROWS = 5000;
const MAX_CSV_BYTES = 4 * 1024 * 1024;
const ALL_SITES = { origins: ["<all_urls>"] };
const $ = (id) => document.getElementById(id);

let tabId = null; // the tab being shown
let frames = null; // what scanFields() returned
let lastShown = null; // JSON of the list on screen, to skip pointless re-renders
let scanning = false;
let nextRescan = 0; // later on pages that are slow to scan
let filling = false;
let store = { settings: { ...DEFAULTS }, rules: [], person: null, csv: null };

const pageHost = () => frames?.find((f) => f.frameId === 0)?.host || "";
const save = (key, value) => chrome.storage.local.set({ [`fake:${key}`]: value });

function make(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

function button(text, onClick, className = "small-btn", label) {
  const el = make("button", className, text);
  el.type = "button";
  if (label) el.setAttribute("aria-label", label);
  if (label) el.title = label;
  el.addEventListener("click", onClick);
  return el;
}

async function scan() {
  if (scanning || filling || tabId === null) return;
  scanning = true;
  const id = tabId;
  const started = Date.now();
  try {
    const result = await scanFields(id);
    if (id !== tabId) return;
    frames = result;
    $("message").textContent = "";
    renderFields();
  } catch (err) {
    const message = await unreadableMessage();
    if (id !== tabId) return;
    frames = null;
    renderFields();
    $("message").textContent = message;
  } finally {
    scanning = false;
    nextRescan = Date.now() + (Date.now() - started) * 30;
    if (id !== tabId) scan(); // the tab changed meanwhile
  }
}

// ---- Fields ----

function typeOptions(select, extra) {
  for (const [value, text] of extra) select.append(new Option(text, value));
  const kinds = make("optgroup");
  kinds.label = "Kinds of data";
  for (const [value, [text]] of Object.entries(TYPES)) kinds.append(new Option(text, value));
  select.append(kinds);
}

const GUESS_NAMES = { ignore: "leave empty", birthDay: "Birth day", birthMonth: "Birth month", birthYear: "Birth year" };
const KIND_NAMES = { checkbox: "tick or not", file: "sample file", search: "leave empty" };

function renderFields() {
  const list = (frames || []).flatMap((f) => f.fields.map((field) => ({ ...field, frameId: f.frameId, host: f.host })));
  const shown = JSON.stringify([list.map(({ empty, options, ...f }) => f), store.rules]);
  $("page-title").textContent = frames?.find((f) => f.frameId === 0)?.title || pageHost();
  $("field-count").textContent = frames ? `(${list.length})` : "";
  $("fill-btn").disabled = filling || !list.length;
  const host = pageHost();
  $("autofill").disabled = !host;
  $("autofill").checked = store.settings.autofill.includes(host);
  $("autofill-label").textContent = `Fill ${host || "this website"} automatically when a page opens`;
  if (frames && !list.length) $("message").textContent = "No fields to fill on this page.";
  // Rebuilding would close a list or lose text the user is working with.
  if (shown === lastShown || $("fields").contains(document.activeElement)) return;
  lastShown = shown;
  $("fields").replaceChildren(...list.map(renderField));
}

function renderField(field) {
  const li = make("li");
  const title = field.label || field.name || field.placeholder || field.idName || "Unnamed field";
  const name = button(title, () => run(showField, field), "field-name", `Show “${title}” on the page`);
  if (field.required) name.append(make("span", "required", " *"));

  const rule = ruleFor(field, field.host, store.rules);
  const saved = rule?.key ? rule : null;
  const guess = rule && !saved ? rule.use : guessType(field);
  const anyChoice = /^(radio|select|combo)$/.test(field.kind) && guess === "words" && "any choice";
  const guessName = KIND_NAMES[field.kind] || anyChoice || (guess === "custom" ? "your rule" : GUESS_NAMES[guess] || TYPES[guess]?.[0]);
  const select = make("select", saved ? "is-set" : "");
  select.setAttribute("aria-label", `Data for ${title}`);
  typeOptions(select, [["", `Auto: ${guessName}`], ["custom", "My own text…"], ["ignore", "Leave empty"]]);
  select.value = saved?.use || "";

  const own = make("input", "own-text");
  own.type = "text";
  own.value = saved?.value || "";
  own.placeholder = "Text to fill, e.g. {{firstName}} test";
  own.setAttribute("aria-label", `Your text for ${title}`);
  own.hidden = select.value !== "custom";

  const remember = async () => {
    const rules = store.rules.filter((r) => !(r.key === field.key && r.site === field.host));
    if (select.value) rules.unshift({ site: field.host, key: field.key, use: select.value, value: select.value === "custom" ? own.value : "" });
    store.rules = rules;
    select.classList.toggle("is-set", !!select.value);
    await save("rules", rules);
  };
  select.addEventListener("change", () => {
    own.hidden = select.value !== "custom";
    remember();
    if (!own.hidden) own.focus();
  });
  own.addEventListener("change", remember);

  const fillOne = button("Fill", async () => {
    await remember();
    fill({ onlyKey: { frameId: field.frameId, id: field.id }, direct: true });
  }, "icon-btn", `Fill “${title}”`);
  li.append(name, select, fillOne, own);
  return li;
}

async function run(func, field) {
  await chrome.scripting.executeScript({ target: { tabId, frameIds: [field.frameId] }, func, args: [field.id] }).catch(() => {});
}

// ---- Filling ----

const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function describe({ filled, failed, invalid, skipped }) {
  const parts = [filled ? `Filled ${count(filled, "field")}.` : "Nothing was filled."];
  if (failed) parts.push(`${count(failed, "field")} didn't accept a value.`);
  if (invalid) parts.push(`${count(invalid, "value")} may not pass the form's checks.`);
  const reasons = Object.groupBy(skipped, (s) => s.reason);
  const text = Object.entries(reasons).map(([reason, list]) => `${list.length} ${reason}`).join(", ");
  if (text) parts.push(`Skipped: ${text}.`);
  return parts.join(" ");
}

async function fill(options) {
  if (filling || tabId === null) return;
  filling = true;
  const id = tabId;
  $("fill-btn").disabled = true;
  $("result").textContent = "Filling…";
  let text;
  try {
    text = describe(await fillTab(id, options));
  } catch (err) {
    text = await unreadableMessage();
  }
  filling = false;
  if (id === tabId) $("result").textContent = text;
  $("fill-btn").disabled = false;
  scan();
}

$("fill-btn").addEventListener("click", () => fill());
$("undo-btn").addEventListener("click", async () => {
  if (filling || tabId === null) return;
  const result = await undoFill(tabId).catch(() => null);
  $("result").textContent = !result
    ? "Nothing to undo on this page."
    : `Put back ${count(result.undone, "field")}.${result.left ? ` ${count(result.left, "field")} can't be undone, such as custom drop-down lists.` : ""}`;
  scan();
});

// ---- Person ----

const PERSON_ROWS = {
  Name: "fullName", Username: "username", Email: "email", Password: "password", Phone: "phone", Born: "birthDate", Company: "company", Job: "jobTitle", Address: "fullAddress",
};

function renderPerson() {
  const person = store.person;
  $("no-person").hidden = !!person;
  $("person").replaceChildren(
    ...(person ? Object.entries(PERSON_ROWS) : []).flatMap(([title, type]) => {
      const value = TYPES[type][1](person);
      const copy = button("Copy", () => copyText(copy, value), "small-btn", `Copy ${title.toLowerCase()}`);
      return [make("dt", "", title), make("dd", "", value), copy];
    })
  );
}

$("new-person-btn").addEventListener("click", () => save("person", makePerson(store.settings)));

// ---- Settings ----

const CHECKS = { "keep-person": "keepPerson", "only-empty": "onlyEmpty", files: "files" };

function renderSettings() {
  const s = store.settings;
  $("country").value = s.country;
  for (const id of ["email", "password"]) if (document.activeElement !== $(id)) $(id).value = s[id];
  for (const [id, key] of Object.entries(CHECKS)) $(id).checked = s[key];
  $("alt-click").checked = s.altClick;
  $("phone-hint").textContent = COUNTRIES[s.country]?.reserved
    ? "Phone numbers for this country are ones set aside for fiction, so they don't reach anyone."
    : "Phone numbers here are random and could belong to someone, so avoid forms that send text messages or call.";
}

function change(values) {
  store.settings = { ...store.settings, ...values };
  renderSettings();
  return save("settings", store.settings);
}

$("country").append(...Object.entries(COUNTRIES).map(([code, c]) => new Option(c.name, code)), new Option("Any, at random", "any"));
$("country").addEventListener("change", () => change({ country: $("country").value }));
$("email").addEventListener("change", () => change({ email: $("email").value.trim() }));
$("password").addEventListener("change", () => change({ password: $("password").value }));
for (const [id, key] of Object.entries(CHECKS)) $(id).addEventListener("change", () => change({ [key]: $(id).checked }));

// permissions.request() must run directly in the click, so it comes first.
$("alt-click").addEventListener("change", async () => {
  const on = $("alt-click").checked;
  const allowed = !on || (await chrome.permissions.request(ALL_SITES).catch(() => false));
  await change({ altClick: on && allowed });
});
$("autofill").addEventListener("change", async () => {
  const on = $("autofill").checked;
  const host = pageHost();
  const allowed = !on || (await chrome.permissions.request({ origins: [`*://${host}/*`] }).catch(() => false));
  const others = store.settings.autofill.filter((h) => h !== host);
  await change({ autofill: on && allowed ? [...others, host] : others });
  renderFields();
});

chrome.commands.getAll().then((commands) => {
  const text = commands.filter((c) => c.name.startsWith("fake-")).map((c) => `${c.description}: ${c.shortcut || "not set"}`).join(" · ");
  $("shortcuts").textContent = `Shortcuts. ${text}`;
});
$("shortcuts-btn").addEventListener("click", () => chrome.tabs.create({ url: "chrome://extensions/shortcuts" }));

// ---- Rules for all websites ----

const useName = (rule) => (rule.use === "custom" ? `“${rule.value}”` : rule.use === "ignore" ? "leave empty" : TYPES[rule.use]?.[0]);

function renderRules() {
  $("rules").replaceChildren(
    ...store.rules.filter((r) => !r.key).map((rule) => {
      const li = make("li");
      const remove = () => save("rules", store.rules.filter((r) => r !== rule));
      li.append(make("span", "", `${rule.match}: ${useName(rule)}`), button("Remove", remove, "small-btn", `Remove the rule for ${rule.match}`));
      return li;
    })
  );
}

typeOptions($("rule-use"), [["custom", "My own text…"], ["ignore", "Leave empty"]]);
const showRuleValue = () => ($("rule-value-row").hidden = $("rule-use").value !== "custom");
$("rule-use").addEventListener("change", showRuleValue);
showRuleValue();
$("rule-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const use = $("rule-use").value;
  await save("rules", [...store.rules, { site: "", match: $("rule-match").value.trim(), use, value: use === "custom" ? $("rule-value").value : "" }]);
  $("rule-match").value = $("rule-value").value = "";
});

// ---- Own data, lists and backup ----

function renderCsv() {
  const csv = store.csv;
  $("csv-info").textContent = csv ? `${csv.name}: ${count(csv.rows.length, "row")}, next is row ${csv.next + 1}. Columns: ${csv.columns.join(", ")}.` : "";
  $("csv-remove-btn").hidden = !csv;
}

$("csv-btn").addEventListener("click", () => $("csv-file").click());
$("csv-file").addEventListener("change", async () => {
  const [file] = $("csv-file").files;
  $("csv-file").value = "";
  if (!file) return;
  try {
    if (file.size > MAX_CSV_BYTES) throw new Error("This file is over 4 MB. Use a smaller one.");
    const { columns, rows } = parseCsv(await file.text());
    if (rows.length > MAX_CSV_ROWS) throw new Error(`This file has ${rows.length} rows. The limit is ${MAX_CSV_ROWS}.`);
    await save("csv", { name: file.name, columns, rows, next: 0 });
  } catch (err) {
    $("csv-info").textContent = err.message;
  }
});
$("csv-remove-btn").addEventListener("click", () => chrome.storage.local.remove("fake:csv"));

const LIST_TYPES = "firstName lastName email username password phone birthDate company jobTitle street city state zip country".split(" ");
function makeList() {
  const total = Math.min(10000, Math.max(1, Math.round(Number($("list-count").value)) || 1));
  $("list-count").value = total;
  return Array.from({ length: total }, () => {
    const person = makePerson(store.settings);
    return LIST_TYPES.map((type) => TYPES[type][1](person));
  });
}
$("list-csv-btn").addEventListener("click", () => saveFile(csvBlob([LIST_TYPES.map((t) => TYPES[t][0]), ...makeList()]), "fake-people.csv"));
$("list-json-btn").addEventListener("click", () => {
  const people = makeList().map((cells) => Object.fromEntries(cells.map((c, i) => [LIST_TYPES[i], c])));
  saveFile(new Blob([JSON.stringify(people, null, 2)], { type: "application/json" }), "fake-people.json");
});

$("backup-btn").addEventListener("click", () => {
  const { settings, rules, csv } = store;
  saveFile(new Blob([JSON.stringify({ fakeData: 1, settings, rules, csv }, null, 2)], { type: "application/json" }), "fake-data-backup.json");
});
$("restore-btn").addEventListener("click", () => $("restore-file").click());
$("restore-file").addEventListener("change", async () => {
  const [file] = $("restore-file").files;
  $("restore-file").value = "";
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data?.fakeData !== 1) throw new Error("not a backup");
    const settings = { ...DEFAULTS };
    for (const key of Object.keys(DEFAULTS)) if (typeof data.settings?.[key] === typeof DEFAULTS[key]) settings[key] = data.settings[key];
    settings.autofill = [settings.autofill].flat().filter((h) => typeof h === "string");
    const isRule = (r) => r && [r.site, r.use].every((v) => typeof v === "string") && [r.key, r.match].some((v) => typeof v === "string") && (r.use in TYPES || /^(custom|ignore)$/.test(r.use));
    const rules = (Array.isArray(data.rules) ? data.rules : []).filter(isRule).map((r) => ({ ...r, value: String(r.value || "") }));
    const isCsv = Array.isArray(data.csv?.columns) && Array.isArray(data.csv.rows) && data.csv.rows.length;
    await chrome.storage.local.set({ "fake:settings": settings, "fake:rules": rules });
    if (isCsv) await save("csv", { name: String(data.csv.name), columns: data.csv.columns.map(String), rows: data.csv.rows, next: Number(data.csv.next) || 0 });
    $("result").textContent = "Backup restored. Automatic filling needs each website's permission again if this is a new computer.";
  } catch (err) {
    $("result").textContent = "This file isn't a Fake Data backup.";
  }
});

// ---- Start ----

async function reload() {
  store = await loadFake();
  renderSettings();
  renderPerson();
  renderRules();
  renderCsv();
  renderFields();
}
chrome.storage.onChanged.addListener((changes) => Object.keys(changes).some((k) => k.startsWith("fake:")) && reload());

chrome.tabs.onUpdated.addListener((id, change) => id === tabId && change.status === "complete" && scan());
setInterval(() => {
  if (!document.hidden && Date.now() >= nextRescan) scan();
}, RESCAN_INTERVAL_MS);

await reload();
offerAccess(scan);
followActiveTab((id) => {
  tabId = id;
  frames = null;
  $("result").textContent = "";
  $("message").textContent = "";
  document.activeElement?.blur();
  renderFields();
  scan();
});
