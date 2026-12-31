// Keyword Extractor, page side. These functions are injected into the page, so
// each must be self-contained. Nothing on the page is changed.

export function collectKeywords() {
  const clean = (text) => (text || "").replace(/\s+/g, " ").trim();
  const SKIP = /^(script|style|noscript|template|textarea|select|option|svg|canvas|iframe|object|video|audio)$/;
  const OUTSIDE = 'nav, footer, aside, [role="navigation"], [role="contentinfo"], [role="complementary"], [role="search"]';

  // The main content: what the page marks as such, else all but the menus.
  const long = (el) => (el?.innerText || "").trim().length > 200;
  const marked = [document.querySelector('main, [role="main"]'), document.querySelector("article")].find(long);
  const isMain = (el) => (marked ? marked.contains(el) : !el.closest(`header, [role="banner"]`)) && !el.closest(OUTSIDE);

  // --- Text, one entry per block, so phrases never run from one to the next ---
  const blocks = [];
  let current = null;
  const flush = () => {
    if (current) {
      current.text = clean(current.text);
      if (current.text) blocks.push(current);
    }
    current = null;
  };
  const roots = [];
  (function walk(node, state) {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        if (!child.data.trim() && !current) continue;
        current ||= { text: "", level: state.level, hidden: state.hidden, main: isMain(state.host) };
        current.text += child.data;
        continue;
      }
      if (child.nodeType !== 1 || SKIP.test(child.localName)) continue;
      if (child.localName === "br") {
        flush();
        continue;
      }
      const style = getComputedStyle(child);
      const hidden = state.hidden || style.display === "none" || style.visibility !== "visible";
      const inline = style.display === "inline" || style.display === "contents";
      const heading = /^h([1-6])$/.exec(child.localName)?.[1] || (child.getAttribute("role") === "heading" ? child.getAttribute("aria-level") || 2 : 0);
      if (!inline || hidden !== state.hidden) flush();
      const root = child.shadowRoot;
      if (root) roots.push(root);
      walk(root || child, { level: Number(heading) || state.level, hidden, inShadow: Boolean(root) || state.inShadow, host: state.inShadow ? state.host : child });
      if (!inline || hidden !== state.hidden) flush();
    }
  })(document.body || document.documentElement, { level: 0, hidden: false, inShadow: false, host: document.body || document.documentElement });
  flush();

  const all = (selector) => [document, ...roots].flatMap((root) => [...root.querySelectorAll(selector)]);
  const meta = (...names) => [...document.querySelectorAll("meta")].filter((m) => names.includes((m.getAttribute("name") || m.getAttribute("property") || "").toLowerCase())).map((m) => clean(m.content));

  // --- Structured data ---
  const nodes = [];
  for (const script of document.querySelectorAll('script[type^="application/ld+json" i]')) {
    try {
      (function visit(node, depth) {
        if (!node || typeof node !== "object" || depth > 12 || nodes.length > 3000) return;
        if (!Array.isArray(node)) nodes.push(node);
        Object.values(node).forEach((v) => visit(v, depth + 1));
      })(JSON.parse(script.textContent), 0);
    } catch (err) {
      // broken markup: the SEO checker reports it
    }
  }
  const typeOf = (n) => String([].concat(n["@type"] || "")[0]).split(/[/:#]/).pop();
  const nameTypes = /^(Organization|Corporation|LocalBusiness|Person|Product|Brand|Place|City|Country|Event|SoftwareApplication|WebApplication|Book|Movie)$/;

  // --- Keywords the site names itself ---
  const declared = [];
  const declare = (text, from) => clean(text) && clean(text).length <= 100 && declared.push({ text: clean(text), from });
  for (const list of meta("keywords", "news_keywords")) list.split(/[,;،、]/).forEach((k) => declare(k, "Meta keywords"));
  meta("article:tag", "og:video:tag", "book:tag").forEach((k) => declare(k, "Page tags"));
  document.querySelectorAll('a[rel~="tag"]').forEach((a) => declare(a.textContent, "Page tags"));
  for (const n of nodes) for (const k of [].concat(n.keywords || [])) String(k?.name || k).split(",").forEach((x) => declare(x, "Structured data"));
  for (const b of blocks) for (const [, tag] of b.text.matchAll(/(?:^|\s)#(\p{L}[\p{L}\p{N}_]{2,40})/gu)) declare(tag, "Hashtag");

  const words = (text) => {
    try {
      return decodeURIComponent(text).replace(/\.(html?|php|aspx?)$/i, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    } catch (err) {
      return text.replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    }
  };
  const site = location.hostname.replace(/^www\./, "");
  return {
    url: location.href,
    title: clean(document.title),
    description: meta("description")[0] || "",
    lang: clean(document.documentElement.lang),
    urlWords: words(location.pathname),
    blocks: blocks.slice(0, 20000),
    selection: String(getSelection()).split(/\n+/).map(clean).filter(Boolean),
    alts: all("img[alt]").map((i) => clean(i.alt)).filter(Boolean).slice(0, 2000),
    bold: all("b, strong").filter((el) => !el.closest("h1, h2, h3, h4, h5, h6")).map((el) => clean(el.textContent)).filter(Boolean).slice(0, 2000),
    links: all("a[href]")
      .filter((a) => /^https?:$/.test(a.protocol))
      .slice(0, 5000)
      .map((a) => ({ text: clean(a.textContent).slice(0, 200) || clean(a.getAttribute("aria-label")), internal: a.hostname.replace(/^www\./, "") === site })),
    declared: declared.slice(0, 500),
    schemaNames: nodes.filter((n) => typeof n.name === "string" && nameTypes.test(typeOf(n))).map((n) => ({ name: clean(n.name).slice(0, 100), type: typeOf(n) })).slice(0, 100),
    schemaQuestions: nodes.filter((n) => typeOf(n) === "Question").map((n) => clean(n.name)).filter(Boolean).slice(0, 100),
  };
}

// Marks every place a keyword appears, using the browser's own highlighting,
// so the page itself isn't changed. forms: ["blue widget", "blue widgets"].
// An empty list clears the marks. Returns how many were found.
export function highlightKeyword(forms, lang) {
  CSS.highlights.delete("ext-keyword");
  CSS.highlights.delete("ext-keyword-current");
  const state = (globalThis.__keywordMarks = { ranges: [], at: -1 });
  if (!forms.length) return 0;

  const SKIP = "script, style, noscript, template, textarea, select, option, svg";
  const sheet = (globalThis.__keywordSheet ||= new CSSStyleSheet());
  sheet.replaceSync("::highlight(ext-keyword){background-color:#ffe066;color:#1a1a1a}::highlight(ext-keyword-current){background-color:#ff8a3d;color:#1a1a1a}");
  let segmenter;
  try {
    segmenter = new Intl.Segmenter(lang || undefined, { granularity: "word" });
  } catch (err) {
    segmenter = new Intl.Segmenter(undefined, { granularity: "word" });
  }
  const normalize = (text) => text.normalize("NFKC").toLowerCase().replace(/[\u2018\u2019]/g, "'");
  const wanted = new Set(forms);
  const sizes = [...new Set(forms.map((f) => f.split(" ").length))].sort((a, b) => b - a);

  const inline = new Map();
  const blockOf = (el) => {
    let at = el;
    while (at.parentElement) {
      if (!inline.has(at)) inline.set(at, /^(inline|contents)$/.test(getComputedStyle(at).display));
      if (!inline.get(at)) break;
      at = at.parentElement;
    }
    return at;
  };

  (function search(root) {
    if (!root.adoptedStyleSheets.includes(sheet)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
    for (const el of root.querySelectorAll("*")) if (el.shadowRoot) search(el.shadowRoot);
    const words = [];
    const walker = document.createTreeWalker(root === document ? document.body : root, NodeFilter.SHOW_TEXT);
    let block = null;
    let nodes = []; // the text nodes of one block: { node, start }
    let text = "";
    // Reads a whole block at once, as formatting can split a word in two.
    const readBlock = () => {
      let gap = true;
      let first = 0;
      const placeOf = (offset, isEnd) => {
        let i = first;
        while (nodes[i + 1] && (isEnd ? nodes[i + 1].start < offset : nodes[i + 1].start <= offset)) i++;
        if (!isEnd) first = i;
        return [nodes[i].node, offset - nodes[i].start];
      };
      for (const s of segmenter.segment(text)) {
        if (s.isWordLike) {
          words.push({ word: normalize(s.segment), start: placeOf(s.index), end: placeOf(s.index + s.segment.length, true), gap });
          gap = false;
        } else if (/[^\s\-\u2010\u2011/&+'’_]/u.test(s.segment)) gap = true;
      }
      nodes = [];
      text = "";
    };
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const parent = node.parentElement;
      if (!parent || !node.data || parent.closest(SKIP) || !parent.checkVisibility({ visibilityProperty: true })) continue;
      const own = blockOf(parent);
      if (own !== block) readBlock();
      block = own;
      nodes.push({ node, start: text.length });
      text += node.data;
    }
    readBlock();
    for (let i = 0; i < words.length && state.ranges.length < 5000; i++) {
      for (const n of sizes) {
        const part = words.slice(i, i + n);
        if (part.length < n || part.slice(1).some((w) => w.gap) || !wanted.has(part.map((w) => w.word).join(" "))) continue;
        const range = document.createRange();
        range.setStart(...part[0].start);
        range.setEnd(...part[n - 1].end);
        state.ranges.push(range);
        i += n - 1;
        break;
      }
    }
  })(document);
  CSS.highlights.set("ext-keyword", new Highlight(...state.ranges));
  return state.ranges.length;
}

// Goes to the next (1) or previous (-1) mark. Returns its number, from 1.
export function stepKeyword(step) {
  const state = globalThis.__keywordMarks;
  if (!state?.ranges.length) return 0;
  state.at = (state.at + step + state.ranges.length + (state.at < 0 && step < 0 ? 1 : 0)) % state.ranges.length;
  const range = state.ranges[state.at];
  const current = new Highlight(range);
  current.priority = 1;
  CSS.highlights.set("ext-keyword-current", current);
  range.startContainer.parentElement?.scrollIntoView({ block: "center", behavior: "smooth" });
  return state.at + 1;
}
