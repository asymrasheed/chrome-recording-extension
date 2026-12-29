// Fake Data: functions injected into the page, so each must be self-contained.
// window.__fakeData, in the extension's own world, remembers the page's fields
// between calls: { ids, items, next, undo }.

// scope: "page", "form" (the one being used), "field" (the focused one),
// "selection" (fields in the selected text) or "clicked" (last Alt+click).
// Values already typed in are never returned, only whether a field is empty.
export function collectFields(scope) {
  const state = (window.__fakeData ||= { ids: new WeakMap(), items: new Map(), next: 1, undo: [] });
  state.items = new Map();
  const clean = (text) => (text || "").replace(/\s+/g, " ").trim().slice(0, 120);

  const SELECTOR =
    "input, textarea, select, [contenteditable], [role=combobox], [role=listbox], [aria-haspopup=listbox], [role=radio], [role=checkbox], [role=switch]";
  const all = [];
  (function walk(root) {
    all.push(...root.querySelectorAll(SELECTOR));
    for (const el of root.querySelectorAll("*")) if (el.shadowRoot) walk(el.shadowRoot);
  })(document);

  const isShown = (el) => {
    if (!el.checkVisibility({ visibilityProperty: true })) return false;
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.height > 0;
  };
  // Traps for robots: text fields people can't see, but which do exist.
  const isTrap = (el) => {
    const box = el.getBoundingClientRect();
    if (box.right + scrollX <= 0 || box.bottom + scrollY <= 0 || box.width <= 2 || box.height <= 2) return true;
    if (el.tabIndex < 0 && el.closest("[aria-hidden=true]")) return true;
    return !el.checkVisibility({ opacityProperty: true }) && el.getAttribute("role") !== "combobox";
  };

  const textOf = (node) => {
    if (!node) return "";
    const copy = node.cloneNode(true);
    copy.querySelectorAll("select, textarea, input, button, script, style, option, [role=listbox], [role=option]").forEach((x) => x.remove());
    return clean(copy.textContent);
  };
  const byIds = (el, name) =>
    clean((el.getAttribute(name) || "").split(/\s+/).filter(Boolean).map((id) => textOf(el.getRootNode().getElementById?.(id))).join(" "));
  const labelOf = (el) => {
    const label = clean([...(el.labels || [])].map(textOf).join(" ")) || byIds(el, "aria-labelledby") || clean(el.getAttribute("aria-label"));
    if (label) return label;
    // Controls made of other elements usually contain their own name.
    if (/^(radio|checkbox|switch)$/.test(el.getAttribute("role")) && textOf(el)) return textOf(el);
    // No proper label: take the text just before the field, up to two levels up.
    let at = el;
    for (let i = 0; i < 3 && at && at !== document.body; i++, at = at.parentElement) {
      const before = at.previousElementSibling;
      if (before && !before.matches(SELECTOR) && !before.querySelector(SELECTOR)) {
        const text = textOf(before);
        if (text && text.length <= 80) return text;
      }
      if (before) break;
    }
    return clean(el.title);
  };
  const groupLabel = (el) => {
    const box = el.closest("fieldset, [role=radiogroup], [role=group]");
    if (!box) return "";
    return byIds(box, "aria-labelledby") || clean(box.getAttribute("aria-label")) || textOf(box.querySelector("legend"));
  };

  const deepActive = () => {
    let el = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    return el;
  };
  const target = scope === "clicked" ? window.__fakeClicked : deepActive();
  const selection = getSelection();
  const targetForm = target?.form || target?.closest?.("form, [role=form], [role=dialog], dialog");
  const inScope = (els) => {
    if (scope === "page") return true;
    if (scope === "selection") return !selection.isCollapsed && els.some((el) => selection.containsNode(el, true));
    if (!target || target === document.body) return false;
    // The parent page of a frame has the frame itself focused, not a field.
    if (target.tagName === "IFRAME" || target.tagName === "FRAME") return false;
    const direct = els.some((el) => el === target || el.contains(target) || [...(el.labels || [])].some((l) => l.contains(target)));
    if (scope !== "form") return direct;
    if (!targetForm) return true;
    return els.some((el) => el.form === targetForm || targetForm.contains(el));
  };

  const fields = [];
  const groups = new Map();
  const seen = new Set();
  for (const el of all) {
    const tag = el.tagName;
    const role = el.getAttribute("role");
    const type = tag === "INPUT" ? el.type : tag === "TEXTAREA" ? "textarea" : tag === "SELECT" ? "select" : "";
    let kind = "text";
    if (/^(hidden|submit|button|reset|image)$/.test(type)) continue;
    if (type === "checkbox" || (tag !== "INPUT" && /^(checkbox|switch)$/.test(role))) kind = "checkbox";
    else if (type === "radio" || (tag !== "INPUT" && role === "radio")) kind = "radio";
    else if (type === "file") kind = "file";
    else if (type === "select") kind = "select";
    else if (role === "combobox" || (tag !== "INPUT" && tag !== "TEXTAREA" && el.getAttribute("aria-haspopup") === "listbox")) kind = "combo";
    else if (role === "listbox") {
      // A closed drop-down made of a listbox, as in Google Forms. An open list
      // belongs to some other control.
      if (el.getAttribute("aria-expanded") === null) continue;
      kind = "combo";
    } else if (tag !== "INPUT" && tag !== "TEXTAREA") {
      if (!el.isContentEditable || el.parentElement?.isContentEditable) continue;
      kind = "editable";
    } else if (type === "search" || el.closest("[role=search], search")) kind = "search";

    if (el.disabled || el.readOnly || el.matches(":disabled") || el.closest("[aria-disabled=true], [inert]")) {
      if (!(kind === "combo" && el.readOnly)) continue;
    }
    // Designers often hide the real checkbox, file or list and draw their own.
    const replaced = /^(checkbox|radio|file|select)$/.test(kind);
    if (!isShown(el) && !(replaced && ([...(el.labels || [])].some(isShown) || (el.parentElement && isShown(el.parentElement))))) continue;
    if ((kind === "text" || kind === "search") && isTrap(el)) continue;
    if (kind === "combo") {
      // One control can match twice: a wrapper and the input inside it.
      const outer = el.parentElement?.closest("[role=combobox], [aria-haspopup=listbox]");
      if (outer && seen.has(outer)) continue;
      const inner = tag !== "INPUT" && el.querySelector("input[role=combobox]");
      if (inner) continue;
      seen.add(el);
    }

    if (kind === "radio") {
      const box = el.closest("[role=radiogroup]") || el.form || document;
      const byName = groups.get(box) || groups.set(box, new Map()).get(box);
      const name = el.name || "";
      if (byName.has(name)) {
        byName.get(name).push(el);
        continue;
      }
      byName.set(name, [el]);
    }

    if (!state.ids.has(el)) state.ids.set(el, state.next++);
    const id = state.ids.get(el);
    const item = { el, els: kind === "radio" ? groups.get(el.closest("[role=radiogroup]") || el.form || document).get(el.name || "") : [el], kind };
    state.items.set(id, item);
    fields.push({ id, item, type, tag });
  }

  const result = [];
  for (const { id, item, type, tag } of fields) {
    const { el, els, kind } = item;
    if (!inScope(els)) continue;
    const isOn = (x) => (x.tagName === "INPUT" ? x.checked : x.getAttribute("aria-checked") === "true");
    let options = [];
    if (kind === "select") {
      options = [...el.options].slice(0, 1000).map((o) => ({ text: clean(o.text), value: o.value.slice(0, 200), disabled: o.disabled || !!o.parentElement.disabled }));
    } else if (kind === "radio") {
      options = els.map((x) => ({ text: labelOf(x) || clean(x.value), value: clean(x.value || x.dataset.value), disabled: !!x.disabled }));
    }
    const label = (kind === "radio" ? groupLabel(el) : labelOf(el)) || (kind === "checkbox" ? groupLabel(el) : "");
    const text = kind === "combo" ? clean(el.value ?? textOf(el)) : "";
    const steadyId = el.id && !/^[:_]|\d{4,}|:/.test(el.id) ? el.id : "";
    const chosen = kind === "select" ? el.options[el.selectedIndex] : null;
    result.push({
      id,
      kind,
      type,
      typed: tag === "INPUT",
      name: clean(el.name || el.getAttribute("data-name")),
      idName: steadyId,
      label,
      placeholder: clean(el.placeholder || el.getAttribute("aria-placeholder") || el.dataset.placeholder),
      autocomplete: el.getAttribute("autocomplete") || "",
      key: `${kind}:${clean(el.name) || steadyId || label || clean(el.placeholder)}`,
      required: !!el.required || el.getAttribute("aria-required") === "true",
      min: el.min || "",
      max: el.max || "",
      step: el.step || "",
      minLength: el.minLength ?? -1,
      maxLength: el.maxLength ?? -1,
      pattern: (el.getAttribute("pattern") || "").slice(0, 300),
      accept: el.accept || "",
      options,
      empty:
        kind === "checkbox" || kind === "radio" ? !els.some(isOn)
        : kind === "select" ? !chosen || chosen.value === "" || /^\W*(please|select|choose)/i.test(chosen.text)
        : kind === "file" ? !el.files.length
        : kind === "editable" ? !el.textContent.trim()
        : kind === "combo" ? !text || /^\W*(please|select|choose|pick)/i.test(text)
        : !el.value,
    });
  }
  return { host: location.hostname, title: document.title, fields: result };
}

// Puts the planned values in and reports [{ id, ok, valid }]. Never submits.
// Steps sharing a batch number are undone together.
export async function applyPlan(plan, batch) {
  const state = window.__fakeData;
  if (!state) return [];
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const fire = (el, type, Kind = Event, more = {}) => el.dispatchEvent(new Kind(type, { bubbles: true, composed: true, ...more }));
  // The original setter, so frameworks that watch the field see a change.
  const setValue = (el, value) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
  };
  const isOn = (x) => (x.tagName === "INPUT" ? x.checked : x.getAttribute("aria-checked") === "true");
  const press = (el) => {
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"]) {
      fire(el, type, type.startsWith("pointer") ? PointerEvent : MouseEvent, { cancelable: true, button: 0, pointerType: "mouse", isPrimary: true });
    }
    el.click();
  };
  const shownOptions = () =>
    [...document.querySelectorAll("[role=option]")].filter((o) => o.getAttribute("aria-disabled") !== "true" && o.checkVisibility({ visibilityProperty: true }) && o.getBoundingClientRect().height > 0);
  const same = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}+]/gu, "");

  function typeInto(el, value) {
    el.focus({ preventScroll: true });
    fire(el, "keydown", KeyboardEvent, { key: "Unidentified" });
    setValue(el, value);
    fire(el, "input", InputEvent, { inputType: "insertText", data: value });
    fire(el, "keyup", KeyboardEvent, { key: "Unidentified" });
    // Some masked fields throw away values that aren't typed.
    if (value && !el.value && /^(text|tel|)$/.test(el.type)) {
      el.select();
      document.execCommand("insertText", false, value);
    }
    fire(el, "change");
    el.blur();
  }

  async function chooseFromList(el, step) {
    const before = new Set(shownOptions());
    el.focus({ preventScroll: true });
    press(el);
    let options = [];
    for (let i = 0; i < 16 && !options.length; i++) {
      await wait(50);
      options = shownOptions().filter((o) => !before.has(o) || el.contains(o));
    }
    // A Google Forms list shows its first, empty choice as an option too.
    options = options.filter((o) => o.textContent.trim() && o.getAttribute("data-value") !== "" && !/^\W*(please|select|choose)\b/i.test(o.textContent));
    if (options.length) {
      const wanted = step.wanted.map(same).filter(Boolean);
      const hit = wanted.map((w) => options.find((o) => same(o.textContent) === w)).find(Boolean);
      press(hit || options[Math.floor(Math.random() * Math.min(options.length, 50))]);
      await wait(150);
      if (el.getAttribute("aria-expanded") === "true") fire(el, "keydown", KeyboardEvent, { key: "Escape", code: "Escape", keyCode: 27 });
      return true;
    }
    if (step.text && el.tagName === "INPUT" && !el.readOnly) {
      typeInto(el, step.text);
      return true;
    }
    fire(el, "keydown", KeyboardEvent, { key: "Escape", code: "Escape", keyCode: 27 });
    return false;
  }

  async function sampleFile(accept) {
    const wants = accept.toLowerCase();
    const has = (pattern) => !wants || pattern.test(wants);
    if (has(/image\/(\*|png)|\.png/) || (/image\/jpe?g|\.jpe?g/.test(wants))) {
      const png = has(/image\/(\*|png)|\.png/);
      const canvas = document.createElement("canvas");
      canvas.width = 800;
      canvas.height = 600;
      const draw = canvas.getContext("2d");
      draw.fillStyle = "#4a55d9";
      draw.fillRect(0, 0, 800, 600);
      draw.fillStyle = "#fff";
      draw.font = "48px sans-serif";
      draw.fillText("Sample image", 250, 315);
      const type = png ? "image/png" : "image/jpeg";
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, type));
      return new File([blob], png ? "sample.png" : "sample.jpg", { type });
    }
    if (/pdf/.test(wants)) {
      const objects = [
        "<</Type/Catalog/Pages 2 0 R>>",
        "<</Type/Pages/Kids[3 0 R]/Count 1>>",
        "<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
        "<</Length 45>>stream\nBT /F1 24 Tf 72 760 Td (Sample document) Tj ET\nendstream",
        "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
      ];
      let pdf = "%PDF-1.4\n";
      const offsets = objects.map((body, i) => {
        const at = pdf.length;
        pdf += `${i + 1} 0 obj${body}endobj\n`;
        return at;
      });
      const start = pdf.length;
      pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${start}\n%%EOF`;
      return new File([pdf], "sample.pdf", { type: "application/pdf" });
    }
    if (/csv/.test(wants)) return new File(["Name,City\nSample,London\n"], "sample.csv", { type: "text/csv" });
    if (/text\/(\*|plain)|\.txt/.test(wants)) return new File(["Sample text file.\n"], "sample.txt", { type: "text/plain" });
    return null;
  }

  const focused = document.activeElement;
  const done = [];
  for (const step of plan) {
    const item = state.items.get(step.id);
    if (!item?.el.isConnected) {
      done.push({ id: step.id, ok: false });
      continue;
    }
    const { el, els, kind } = item;
    let ok = true;
    try {
      const undo = { batch, id: step.id, item };
      if (kind === "checkbox") {
        undo.on = [isOn(el)];
        if (isOn(el) !== step.checked) el.click();
        ok = isOn(el) === step.checked;
      } else if (kind === "radio") {
        undo.on = els.map(isOn);
        const choice = els[step.indexes[0]];
        if (!isOn(choice)) choice.click();
        await wait(0);
        ok = isOn(choice);
      } else if (kind === "select") {
        undo.on = [...el.options].map((o) => o.selected);
        [...el.options].forEach((o, i) => { if (o.selected !== step.indexes.includes(i)) o.selected = step.indexes.includes(i); });
        fire(el, "input");
        fire(el, "change");
      } else if (kind === "combo") {
        undo.lasting = true;
        ok = await chooseFromList(el, step);
      } else if (kind === "file") {
        const file = await sampleFile(step.file);
        ok = !!file;
        if (file) {
          const data = new DataTransfer();
          data.items.add(file);
          el.files = data.files;
          fire(el, "input");
          fire(el, "change");
        }
      } else if (kind === "editable") {
        undo.text = el.innerText;
        el.focus({ preventScroll: true });
        getSelection().selectAllChildren(el);
        if (!document.execCommand("insertText", false, step.value)) {
          el.textContent = step.value;
          fire(el, "input", InputEvent, { inputType: "insertText", data: step.value });
        }
        el.blur();
        ok = !!el.textContent.trim();
      } else {
        undo.text = el.value;
        typeInto(el, step.value);
        ok = !!el.value || !step.value;
      }
      if (ok) state.undo.push(undo);
    } catch (err) {
      ok = false;
    }
    done.push({ id: step.id, ok, valid: el.validity ? el.validity.valid : true });
  }
  if (focused && focused !== document.body && focused.isConnected) focused.focus({ preventScroll: true });
  if (state.undo.length > 3000) state.undo.splice(0, state.undo.length - 3000);
  return done;
}

export function latestBatch() {
  return window.__fakeData?.undo.at(-1)?.batch ?? 0;
}

// Puts back what was there before a batch. Returns how many fields couldn't be.
export function undoBatch(batch) {
  const state = window.__fakeData;
  if (!state) return { undone: 0, left: 0 };
  const fire = (el, type) => el.dispatchEvent(new Event(type, { bubbles: true, composed: true }));
  const steps = state.undo.filter((u) => u.batch === batch);
  state.undo = state.undo.filter((u) => u.batch !== batch);
  let left = 0;
  let undone = 0;
  for (const { item: { el, els, kind }, on, text, lasting } of steps.reverse()) {
    if (lasting || !el.isConnected) {
      left++;
      continue;
    }
    const isOn = (x) => (x.tagName === "INPUT" ? x.checked : x.getAttribute("aria-checked") === "true");
    if (kind === "checkbox") {
      if (isOn(el) !== on[0]) el.click();
    } else if (kind === "radio") {
      const before = els[on.indexOf(true)];
      if (before) before.click();
      else if (el.tagName === "INPUT") {
        els.forEach((x) => (x.checked = false));
        fire(el, "change");
      } else {
        left++;
        continue;
      }
    } else if (kind === "select") {
      [...el.options].forEach((o, i) => (o.selected = !!on[i]));
      fire(el, "input");
      fire(el, "change");
    } else if (kind === "file") {
      el.value = "";
      fire(el, "change");
    } else if (kind === "editable") {
      el.focus({ preventScroll: true });
      getSelection().selectAllChildren(el);
      document.execCommand(text.trim() ? "insertText" : "delete", false, text);
      el.blur();
    } else {
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value").set.call(el, text);
      fire(el, "input");
      fire(el, "change");
    }
    undone++;
  }
  return { undone, left };
}

export function showField(id) {
  const el = window.__fakeData?.items.get(id)?.el;
  if (!el?.isConnected) return false;
  el.scrollIntoView({ block: "center", behavior: "smooth" });
  const box = el.checkVisibility({ opacityProperty: true }) && el.getBoundingClientRect().width > 2 ? el : el.parentElement;
  box.animate([{ outline: "3px solid #6d7bff", outlineOffset: "3px" }, { outline: "3px solid transparent", outlineOffset: "3px" }], { duration: 1800 });
  return true;
}
