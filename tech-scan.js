// Technology Checker. collectTech(), readPageVariables() and readHeaders() are
// injected into the page, so each must be self-contained; detectTech() runs in
// the side panel.

import { RULES } from "./tech-rules.js";

const listOf = (key) => [...new Set(RULES.flatMap(([, , , signals]) => signals[key] || []))];

// What the injected functions have to look for.
export const WANTED = {
  selectors: listOf("dom"),
  attributes: RULES.flatMap(([, , , signals]) => signals.attr || []),
  properties: listOf("css"),
  variables: listOf("js"),
  headers: [...new Set(RULES.flatMap(([, , , signals]) => Object.keys(signals.header || {})))],
};

export function collectTech({ selectors, attributes, properties }) {
  const site = location.hostname.replace(/^www\./, "");
  const urls = new Set(performance.getEntriesByType("resource").map((r) => r.name));
  document.querySelectorAll("script[src], link[rel~=stylesheet][href], iframe[src]").forEach((el) => urls.add(el.src || el.href));
  const all = [...urls].filter((u) => /^https?:/.test(u)).slice(0, 3000).map((u) => u.slice(0, 500));

  const isOwn = (url) => {
    try {
      const host = new URL(url).hostname.replace(/^www\./, "");
      return host === site || host.endsWith(`.${site}`);
    } catch (err) {
      return false;
    }
  };

  const metas = {};
  document.querySelectorAll("meta[name][content]").forEach((m) => {
    (metas[m.name.toLowerCase()] ||= []).push(m.content.trim().slice(0, 300));
  });

  const style = document.body && getComputedStyle(document.body);
  return {
    url: location.href,
    title: document.title,
    urls: all,
    ownUrls: all.filter(isOwn),
    metas,
    // Names only: cookie values are private and aren't needed.
    cookies: document.cookie.split(";").map((c) => c.split("=")[0].trim()).filter(Boolean),
    selectors: selectors.filter((s) => document.querySelector(s)),
    attributes: attributes.map(([selector, name]) => document.querySelector(selector)?.getAttribute(name) ?? null),
    properties: properties.filter((p) => style?.getPropertyValue(p).trim()),
  };
}

// Runs in the page's own JavaScript world, where its variables are visible.
// Only reads values, never calls anything. Returns { path: version or "" }.
export function readPageVariables(paths) {
  const found = {};
  for (const path of paths) {
    if (path.startsWith("#")) continue;
    try {
      let value = window;
      for (const key of path.split(".")) value = value?.[key];
      if (value === undefined || value === null || value === false) continue;
      // Browsers expose elements with an id as variables; those don't count.
      if (value instanceof Node || value instanceof HTMLCollection || value instanceof Window) continue;
      const isText = typeof value === "string" || typeof value === "number";
      found[path] = (isText && /^v?(\d+(?:\.\d+)*[\w.-]*)$/.exec(String(value))?.[1].slice(0, 30)) || "";
    } catch (err) {
      // a page variable that can't be read
    }
  }
  // Frameworks that leave no variable, only marks on the elements they manage.
  const elements = [document.documentElement, ...document.querySelectorAll("body, body *")].slice(0, 1500);
  for (const el of elements) {
    for (const key of Object.getOwnPropertyNames(el)) {
      if (/^(__reactContainer\$|__reactFiber\$|_reactRootContainer$)/.test(key)) found["#react"] = "";
      else if (key === "__vue_app__") found["#vue"] = String(el[key]?.version || "").slice(0, 30);
      else if (key === "__vue__") found["#vue"] ??= "";
      else if (key === "__k" && Array.isArray(el[key]?.__k)) found["#preact"] = "";
    }
  }
  if (Object.getOwnPropertyNames(window).some((key) => /^webpack(Chunk|Jsonp)/.test(key))) found["#webpack"] = "";
  return found;
}

export async function readHeaders(names) {
  try {
    const res = await fetch(location.href, { method: "HEAD", signal: AbortSignal.timeout(6000) });
    return Object.fromEntries(names.map((n) => [n, res.headers.get(n)]).filter(([, value]) => value !== null));
  } catch (err) {
    return null; // couldn't be checked
  }
}

// Returns [{ name, category, site, version, evidence }], sorted by category.
export function detectTech({ page, variables, headers }) {
  const found = new Map();
  const byName = new Map(RULES.map((rule) => [rule[0], rule]));

  for (const [name, category, site, signals] of RULES) {
    const evidence = [];
    let version = "";
    const note = (text, candidate) => {
      if (!evidence.includes(text)) evidence.push(text);
      version ||= candidate || "";
    };
    const search = (patterns, values, describe) => {
      for (const pattern of patterns || []) {
        const matches = values.map((v) => pattern.exec(v)).filter(Boolean);
        if (matches.length) note(describe, matches.find((m) => m[1])?.[1]);
      }
    };

    for (const path of signals.js || []) {
      if (Object.hasOwn(variables, path)) note(path.startsWith("#") ? "Marks left in the page" : `Page variable ${path}`, variables[path]);
    }
    for (const pair of signals.attr || []) {
      const value = page.attributes[WANTED.attributes.indexOf(pair)];
      if (value !== null) note("Page element", /^\d[\w.-]*$/.exec(value)?.[0].slice(0, 30));
    }
    for (const [key, pattern] of Object.entries(signals.meta || {})) search([pattern], page.metas[key] || [], `Meta tag “${key}”`);
    for (const [key, pattern] of Object.entries(signals.header || {})) search([pattern], headers?.[key] ? [headers[key]] : [], `Response header “${key}”`);
    search(signals.path, page.ownUrls, "File address on this site");
    search(signals.url, page.urls, "Loaded file address");
    search(signals.cookie, page.cookies, "Cookie name");
    if (signals.dom?.some((s) => page.selectors.includes(s))) note("Page element");
    if (signals.css?.some((p) => page.properties.includes(p))) note("Style settings");

    if (evidence.length) found.set(name, { name, category, site, version: version.replace(/\.$/, ""), evidence });
  }

  // A Map also visits entries added while looping, so chains are followed.
  for (const [name] of found) {
    for (const implied of byName.get(name)[3].implies || []) {
      if (found.has(implied)) continue;
      const [, category, site] = byName.get(implied);
      found.set(implied, { name: implied, category, site, version: "", evidence: [`Used by ${name}`] });
    }
  }

  const order = [...new Set(RULES.map((rule) => rule[1]))];
  return [...found.values()].sort(
    (a, b) => order.indexOf(a.category) - order.indexOf(b.category) || a.name.localeCompare(b.name)
  );
}
