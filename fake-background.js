// Fake Data: right-click menu, keyboard shortcuts, Alt+double-click and
// automatic filling. Loaded by background.js.

import { TYPES, TRICKY } from "./fake-values.js";
import { fillTab, undoFill, loadFake } from "./fake-run.js";

const CLICK_SCRIPT = "fake-click";

const MENU_GROUPS = {
  Person: ["fullName", "firstName", "lastName", "username", "email", "password", "phone", "birthDate", "company", "jobTitle", "website"],
  Address: ["fullAddress", "street", "address2", "city", "state", "zip", "country"],
  "Card (test)": ["cardNumber", "cardExpiry", "cardCvc", "cardName"],
  "Text and numbers": ["words", "sentence", "paragraph", "subject", "product", "number", "price", "date", "pastDate", "time", "uuid"],
};

function buildMenu() {
  chrome.contextMenus.removeAll(() => {
    const add = (id, title, parentId, contexts = ["editable"]) =>
      chrome.contextMenus.create({ id, title, parentId, contexts }, () => void chrome.runtime.lastError);
    const everywhere = ["page", "frame", "editable", "selection"];
    add("fake", "Fake Data", undefined, everywhere);
    add("fake:field", "Fill this field", "fake");
    add("fake:form", "Fill this form", "fake");
    add("fake:page", "Fill the whole page", "fake", everywhere);
    add("fake:selection", "Fill the selected fields", "fake", ["selection"]);
    add("fake:undo", "Undo last fill", "fake", everywhere);
    for (const [group, types] of Object.entries(MENU_GROUPS)) {
      add(`fake-group:${group}`, group, "fake");
      types.forEach((type) => add(`fake-type:${type}`, TYPES[type][0], `fake-group:${group}`));
    }
    add("fake-group:tricky", "Tricky values for testing", "fake");
    Object.entries(TRICKY).forEach(([id, [title]]) => add(`fake-tricky:${id}`, title, "fake-group:tricky"));
  });
}

// Shows the result on the icon for a moment, as there is no window to put it
// in. Leaves the REC badge alone during a recording.
async function flash(tabId, text, color = "#4a55d9") {
  const { recording } = await chrome.storage.local.get("recording");
  if (recording) return;
  await chrome.action.setBadgeBackgroundColor({ color, tabId });
  await chrome.action.setBadgeText({ text, tabId });
  setTimeout(() => chrome.action.setBadgeText({ text: null, tabId }).catch(() => {}), 2500);
}

async function run(tabId, action) {
  try {
    const result = await action();
    const count = result?.filled ?? result?.undone ?? 0;
    await flash(tabId, String(count), count ? undefined : "#7a5a1e");
  } catch (err) {
    await flash(tabId, "!", "#e53e3e").catch(() => {}); // a page Chrome protects
  }
}

chrome.contextMenus.onClicked.addListener(({ menuItemId, frameId }, tab) => {
  const [kind, name] = String(menuItemId).split(":");
  if (!tab || !kind.startsWith("fake")) return;
  const onlyFrame = frameId ?? 0;
  if (kind === "fake-type") run(tab.id, () => fillTab(tab.id, { scope: "field", use: { type: name }, onlyFrame }));
  else if (kind === "fake-tricky") run(tab.id, () => fillTab(tab.id, { scope: "field", use: { tricky: name }, onlyFrame }));
  else if (name === "undo") run(tab.id, () => undoFill(tab.id));
  else if (name === "page") run(tab.id, () => fillTab(tab.id));
  else run(tab.id, () => fillTab(tab.id, { scope: name, onlyFrame }));
});

chrome.commands.onCommand.addListener((command, tab) => {
  if (!tab) return;
  if (command === "fake-page") run(tab.id, () => fillTab(tab.id));
  else if (command === "fake-field") run(tab.id, () => fillTab(tab.id, { scope: "field" }));
  else if (command === "fake-undo") run(tab.id, () => undoFill(tab.id));
});

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message.type !== "fake-fill" || !sender.tab) return;
  const scope = message.form ? "form" : "clicked";
  run(sender.tab.id, () => fillTab(sender.tab.id, { scope, onlyFrame: sender.frameId }));
});

chrome.tabs.onUpdated.addListener(async (tabId, change, tab) => {
  if (change.status !== "complete" || !/^https?:/.test(tab.url || "")) return;
  const { settings } = await loadFake();
  if (!settings.autofill.includes(new URL(tab.url).hostname)) return;
  run(tabId, () => fillTab(tabId, { onlyEmpty: true }));
});

// Adds or removes the Alt+double-click script to match the setting.
export async function syncClickScript() {
  const { settings } = await loadFake();
  const allowed = settings.altClick && (await chrome.permissions.contains({ origins: ["<all_urls>"] }));
  const [existing] = await chrome.scripting.getRegisteredContentScripts({ ids: [CLICK_SCRIPT] });
  if (allowed && !existing) {
    await chrome.scripting.registerContentScripts([{ id: CLICK_SCRIPT, js: ["fake-click.js"], matches: ["<all_urls>"], allFrames: true, runAt: "document_start" }]);
    // Pages that are already open get it straight away.
    for (const tab of await chrome.tabs.query({})) {
      chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ["fake-click.js"] }).catch(() => {});
    }
  } else if (!allowed && existing) {
    await chrome.scripting.unregisterContentScripts({ ids: [CLICK_SCRIPT] });
  }
}

let syncing = Promise.resolve();
const sync = () => (syncing = syncing.then(syncClickScript).catch(() => {}));
chrome.storage.onChanged.addListener((changes) => changes["fake:settings"] && sync());
chrome.permissions.onAdded.addListener(sync);
chrome.permissions.onRemoved.addListener(sync);
chrome.runtime.onInstalled.addListener(() => {
  buildMenu();
  sync();
});
