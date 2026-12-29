// Heading Map logic: scanPage() and goToItem() are injected into the page (so
// each must be self-contained); the analyze functions run in the side panel.

// Collects headings and landmarks in page order. The elements themselves stay
// in the page, in a global of the extension's isolated world, so goToItem()
// can find them again without modifying the page.
export function scanPage() {
  const elements = [];
  const headings = [];
  const landmarks = [];

  const roleOf = (el) => (el.getAttribute("role") || "").trim().toLowerCase().split(/\s+/)[0];
  const clean = (text) => text.replace(/\s+/g, " ").trim();
  const childrenOf = (el, prop) => {
    if (el.shadowRoot) return [...el.shadowRoot[prop]];
    if (el.localName === "slot") {
      const assigned = prop === "children" ? el.assignedElements() : el.assignedNodes();
      if (assigned.length) return assigned;
    }
    return [...el[prop]];
  };

  function labelOf(el) {
    const ids = (el.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean);
    const root = el.getRootNode();
    const referenced = clean(
      ids.map((id) => root.getElementById?.(id)).filter(Boolean).map(contentText).join(" ")
    );
    return referenced || clean(el.getAttribute("aria-label") || "");
  }

  // Text as assistive technology would read it: includes image alt text and
  // labels, leaves out hidden parts.
  function contentText(node) {
    let text = "";
    for (const child of childrenOf(node, "childNodes")) {
      if (child.nodeType === Node.TEXT_NODE) {
        text += child.data;
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        if (/^(script|style|noscript|template)$/.test(child.localName)) continue;
        if (child.getAttribute("aria-hidden") === "true") continue;
        const { display } = getComputedStyle(child);
        if (display === "none") continue;
        const part =
          clean(child.getAttribute("aria-label") || "") ||
          (child.localName === "img" ? child.alt : contentText(child));
        text += /^(br|img)$/.test(child.localName) || !/^(inline|contents)/.test(display) ? ` ${part} ` : part;
      }
    }
    return text;
  }

  function isRendered(el) {
    if (getComputedStyle(el).display === "contents") return true;
    return el.checkVisibility({ checkVisibilityCSS: true, visibilityProperty: true });
  }

  function headingLevel(el, role) {
    const native = /^h([1-6])$/.exec(el.localName);
    if (role ? role !== "heading" : !native) return 0;
    const aria = parseInt(el.getAttribute("aria-level"), 10);
    return aria > 0 ? aria : native ? Number(native[1]) : 2;
  }

  const LANDMARK_ROLES = ["banner", "main", "navigation", "contentinfo", "complementary", "search", "region", "form"];
  const IMPLICIT_ROLES = { main: "main", nav: "navigation", aside: "complementary", search: "search", section: "region", form: "form" };

  function landmarkRole(el, role, insideSection) {
    let result = role;
    if (!role) {
      if (el.localName === "header") result = insideSection ? "" : "banner";
      else if (el.localName === "footer") result = insideSection ? "" : "contentinfo";
      else result = IMPLICIT_ROLES[el.localName];
    }
    if (!LANDMARK_ROLES.includes(result)) return "";
    // Regions and forms only count as landmarks when they have a name.
    if ((result === "region" || result === "form") && !labelOf(el) && !el.title) return "";
    return result;
  }

  function walk(el, ariaHidden, insideSection, depth) {
    const hiddenHere = ariaHidden || el.getAttribute("aria-hidden") === "true" || el.hasAttribute("inert");
    const role = roleOf(el);

    const level = headingLevel(el, role);
    if (level) {
      headings.push({
        index: elements.push(el) - 1,
        level,
        text: labelOf(el) || clean(contentText(el)),
        hidden: hiddenHere || !isRendered(el),
      });
    }

    let childDepth = depth;
    const landmark = landmarkRole(el, role, insideSection);
    if (landmark) {
      const hidden = hiddenHere || !isRendered(el);
      landmarks.push({
        index: elements.push(el) - 1,
        role: landmark,
        text: labelOf(el) || clean(el.title || ""),
        depth,
        hidden,
      });
      if (!hidden) childDepth++;
    }

    const sectioning =
      insideSection ||
      (role
        ? /^(article|complementary|main|navigation|region)$/.test(role)
        : /^(article|aside|main|nav|section)$/.test(el.localName));
    for (const child of childrenOf(el, "children")) walk(child, hiddenHere, sectioning, childDepth);
  }

  if (document.body) walk(document.body, false, false, 0);
  globalThis.__headingMapElements = elements;
  return { title: document.title, headings, landmarks };
}

// Returns "ok", "hidden" (nothing on screen to scroll to) or "gone".
export function goToItem(index) {
  const el = globalThis.__headingMapElements?.[index];
  if (!el || !el.isConnected) return "gone";
  if (el.getClientRects().length === 0) return "hidden";
  const tall = el.getBoundingClientRect().height > window.innerHeight * 0.8;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ block: tall ? "start" : "center", behavior: calm ? "auto" : "smooth" });
  // An animation leaves the page's own styles and attributes untouched.
  const on = { outline: "3px solid #5a67ff", outlineOffset: "3px", backgroundColor: "rgba(109, 123, 255, 0.25)" };
  el.animate([on, { ...on, offset: 0.75 }, {}], { duration: 2500 });
  return "ok";
}

// Hidden items never count towards problems: assistive technology skips them.
export function analyzeHeadings(headings) {
  const items = headings.map((h) => ({ ...h, problems: [] }));
  const visible = items.filter((h) => !h.hidden);
  const page = [];

  if (visible.length === 0) page.push("This page has no headings.");
  else if (!visible.some((h) => h.level === 1)) page.push("This page has no H1.");

  visible.forEach((h, i) => {
    if (!h.text) h.problems.push("Empty heading");
    if (i === 0) {
      if (h.level !== 1) h.problems.push("First heading is not an H1");
    } else if (h.level > visible[i - 1].level + 1) {
      h.problems.push(`Skipped level: H${visible[i - 1].level} to H${h.level}`);
    }
  });
  return { items, page };
}

export function analyzeLandmarks(landmarks) {
  const items = landmarks.map((l) => ({ ...l, problems: [] }));
  const visible = items.filter((l) => !l.hidden);
  const page = [];

  if (!visible.some((l) => l.role === "main")) page.push("This page has no main landmark.");

  for (const l of visible) {
    const sameRole = visible.filter((o) => o.role === l.role);
    if (l.depth > 0 && ["banner", "main", "complementary", "contentinfo"].includes(l.role)) {
      l.problems.push("Should not be inside another landmark");
    }
    if (sameRole.length > 1) {
      if (["banner", "main", "contentinfo"].includes(l.role)) {
        l.problems.push(`More than one ${l.role}`);
      } else if (sameRole.filter((o) => o.text.toLowerCase() === l.text.toLowerCase()).length > 1) {
        l.problems.push(l.text ? "Same label as another" : "Repeated without a label");
      }
    }
  }
  return { items, page };
}
