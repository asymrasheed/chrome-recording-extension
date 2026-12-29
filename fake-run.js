// Fake Data: fills, undoes and stores. Used by the side panel and by the
// background script (right-click menu, shortcuts, automatic filling).

import { makePerson } from "./fake-values.js";
import { planFields } from "./fake-plan.js";
import { collectFields, applyPlan, latestBatch, undoBatch } from "./fake-page.js";

export const DEFAULTS = {
  country: "US",
  email: "example.com",
  password: "",
  onlyEmpty: false,
  keepPerson: false,
  files: true,
  altClick: false,
  autofill: [], // hosts
};

export async function loadFake() {
  const saved = await chrome.storage.local.get(["fake:settings", "fake:rules", "fake:person", "fake:csv"]);
  return {
    settings: { ...DEFAULTS, ...saved["fake:settings"] },
    rules: saved["fake:rules"] || [],
    person: saved["fake:person"] || null,
    csv: saved["fake:csv"] || null, // { name, columns, rows, next }
  };
}

export async function scanFields(tabId, scope = "page") {
  const frames = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: collectFields, args: [scope] });
  return frames.filter((f) => f.result).map((f) => ({ frameId: f.frameId, ...f.result }));
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// options: { scope, direct, use, onlyEmpty, onlyKey: { frameId, id }, onlyFrame }
// Returns { filled, failed, invalid, skipped: [{ label, reason }] }.
export async function fillTab(tabId, options = {}) {
  const { scope = "page", use } = options;
  const { settings, rules, person: saved, csv } = await loadFake();
  const person = settings.keepPerson && saved ? saved : makePerson(settings);
  const row = csv?.rows.length ? csv.rows[csv.next % csv.rows.length] : undefined;
  const direct = options.direct ?? (scope === "field" || scope === "clicked");
  const batch = Date.now();
  const handled = new Map(); // "frame:id" -> choices it had
  const result = { filled: 0, failed: 0, invalid: 0, skipped: [] };

  // Later rounds pick up fields that appear, or lists that load, because of
  // earlier answers: choosing a country usually changes the list of states.
  for (let round = 0; round < 4; round++) {
    if (round) await wait(round === 1 ? 350 : 700);
    let applied = 0;
    const frames = await scanFields(tabId, scope);
    for (const { frameId, host, fields } of frames) {
      if (options.onlyFrame !== undefined && frameId !== options.onlyFrame) continue;
      const fresh = fields.filter((f) => {
        if (options.onlyKey && (options.onlyKey.frameId !== frameId || options.onlyKey.id !== f.id)) return false;
        const choices = f.options.map((o) => o.value).join("|").slice(0, 5000);
        const key = `${frameId}:${f.id}`;
        const before = handled.get(key);
        if (before !== undefined && !(f.kind === "select" && f.empty && before !== choices)) return false;
        handled.set(key, choices);
        return true;
      });
      const { plan, skipped } = planFields(fresh, { person, settings, rules, host, row, direct, use, onlyEmpty: options.onlyEmpty ?? settings.onlyEmpty });
      result.skipped.push(...skipped.map((s) => ({ ...s, key: `${frameId}:${s.id}` })));
      if (!plan.length) continue;
      const [{ result: done }] = await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId] }, func: applyPlan, args: [plan, batch] });
      for (const d of done || []) {
        if (!d.ok) result.failed++;
        else {
          result.filled++;
          if (!d.valid) result.invalid++;
          result.skipped = result.skipped.filter((s) => s.key !== `${frameId}:${d.id}`);
        }
      }
      applied += plan.length;
    }
    if (!applied || options.onlyKey || direct || scope === "selection") break;
  }

  if (result.filled) {
    await chrome.storage.local.set({ "fake:person": person });
    if (row) await chrome.storage.local.set({ "fake:csv": { ...csv, next: (csv.next + 1) % csv.rows.length } });
  }
  return result;
}

export async function undoFill(tabId) {
  const target = { tabId, allFrames: true };
  const batches = await chrome.scripting.executeScript({ target, func: latestBatch });
  const batch = Math.max(0, ...batches.map((b) => b.result || 0));
  if (!batch) return null;
  const frames = await chrome.scripting.executeScript({ target, func: undoBatch, args: [batch] });
  return frames.reduce((sum, { result }) => ({ undone: sum.undone + (result?.undone || 0), left: sum.left + (result?.left || 0) }), { undone: 0, left: 0 });
}
