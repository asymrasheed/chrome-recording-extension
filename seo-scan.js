// On-Page SEO Checker, page side. These functions are injected into the page,
// so each must be self-contained and return plain JSON-friendly data.

// Reads everything the audit needs from the page. Run scanPage() (Heading Map)
// first: it creates the element registry that goToItem() uses, and this adds
// images and links to it so they can be located the same way.
export function collectSeo() {
  const registry = (globalThis.__headingMapElements ||= []);
  const clean = (text) => (text || "").replace(/\s+/g, " ").trim();
  const register = (el) => registry.push(el) - 1;

  // Like querySelectorAll, but also looks inside open shadow roots.
  const all = [];
  (function gather(root) {
    for (const el of root.querySelectorAll("*")) {
      all.push(el);
      if (el.shadowRoot) gather(el.shadowRoot);
    }
  })(document);

  const metas = [...document.querySelectorAll("meta")];
  const metaValues = (name) =>
    metas
      .filter((m) => [m.getAttribute("name"), m.getAttribute("property")].some((n) => n?.trim().toLowerCase() === name))
      .map((m) => clean(m.content));
  const metaMap = (prefix) => {
    const map = {};
    for (const m of metas) {
      const key = (m.getAttribute("property") || m.getAttribute("name") || "").trim().toLowerCase();
      if (key.startsWith(prefix) && !map[key]) map[key] = clean(m.content);
    }
    return map;
  };
  // Every social tag in page order, repeats included.
  const socialTags = metas
    .map((m) => [(m.getAttribute("property") || m.getAttribute("name") || "").trim().toLowerCase(), clean(m.content)])
    .filter(([key]) => /^(og|twitter|article|fb):/.test(key));
  const relLinks = (rel) =>
    [...document.querySelectorAll("link[rel]")].filter((l) => l.relList.contains(rel));

  // --- Resources ---
  const nav = performance.getEntriesByType("navigation")[0];
  const resources = performance.getEntriesByType("resource");
  const sizeByUrl = new Map(resources.map((r) => [r.name, r.encodedBodySize || 0]));
  const kindOf = (r) => {
    const path = r.name.split(/[?#]/)[0].toLowerCase();
    if (/\.(woff2?|ttf|otf|eot)$/.test(path)) return "Fonts";
    if (r.initiatorType === "script" || /\.m?js$/.test(path)) return "Scripts";
    if (/\.css$/.test(path)) return "Stylesheets";
    if (r.initiatorType === "img" || r.initiatorType === "image" || /\.(png|jpe?g|gif|webp|avif|svg|ico)$/.test(path)) return "Images";
    return "Other";
  };
  const totals = {};
  for (const r of resources) {
    const t = (totals[kindOf(r)] ||= { count: 0, bytes: 0, unknown: 0 });
    t.count++;
    t.bytes += r.encodedBodySize || 0;
    if (!r.encodedBodySize) t.unknown++;
  }

  const resourceList = resources.slice(0, 1000).map((r) => ({
    url: r.name,
    kind: kindOf(r),
    bytes: r.encodedBodySize || 0,
    status: r.responseStatus || 0,
    type: r.contentType || "",
  }));

  // Scripts that make the browser stop reading the page. Ones added by other
  // scripts report async = true, so they're correctly left out.
  const blockingScripts = [...(document.head?.querySelectorAll("script[src]") || [])]
    .filter((s) => !s.async && !s.defer && !s.noModule && (!s.type || /javascript/i.test(s.type)))
    .map((s) => s.src);

  // --- Images (tracking pixels are ignored) ---
  const images = all
    .filter((el) => el.localName === "img")
    .map((img) => {
      const src = img.currentSrc || img.src;
      const box = img.getBoundingClientRect();
      return {
        index: register(img),
        src: src.startsWith("data:") ? "(inline image)" : src,
        inline: src.startsWith("data:"),
        alt: img.getAttribute("alt"),
        altHidden:
          Boolean(img.closest('[aria-hidden="true"]')) || /^(presentation|none)$/.test(img.getAttribute("role") || ""),
        label: clean(img.getAttribute("aria-label")),
        hasSrc: Boolean(img.getAttribute("src")),
        lazyOnFirstScreen:
          img.loading === "lazy" && box.width > 50 && box.height > 50 && box.top + scrollY < innerHeight && box.bottom + scrollY > 0,
        hasSize: img.hasAttribute("width") && img.hasAttribute("height"),
        broken: Boolean(src) && img.complete && img.naturalWidth === 0 && !/\.svg([?#]|$)/i.test(src),
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        shownWidth: Math.round(box.width),
        shownHeight: Math.round(box.height),
        bytes: sizeByUrl.get(src) || 0,
      };
    })
    .filter((i) => !(i.naturalWidth > 0 && i.naturalWidth <= 2 && i.naturalHeight <= 2));

  // --- Links ---
  const here = location.href.split("#")[0];
  const host = location.hostname.replace(/^www\./, "");
  const links = all
    .filter((el) => el.localName === "a" && el.hasAttribute("href"))
    .map((a) => {
      const raw = a.getAttribute("href").trim();
      let kind = "other"; // mailto:, tel:, …
      if (/^javascript:/i.test(raw)) kind = "script";
      else if (raw === "" || (a.href.includes("#") && a.href.split("#")[0] === here)) kind = "anchor";
      else if (/^https?:$/.test(a.protocol)) kind = a.hostname.replace(/^www\./, "") === host ? "internal" : "external";
      let missingTarget = false;
      if (kind === "anchor" && a.hash.length > 1 && !/^#(top$|[/!:])/i.test(a.hash)) {
        let id = a.hash.slice(1);
        try {
          id = decodeURIComponent(id);
        } catch (err) {
          // use it as written
        }
        missingTarget = !document.getElementById(id) && document.getElementsByName(id).length === 0;
      }
      const imageAlt = [...a.querySelectorAll("img")].map((i) => i.alt).join(" ");
      const labelled = (a.getAttribute("aria-labelledby") || "")
        .split(/\s+/)
        .map((id) => (id && a.getRootNode().getElementById?.(id)?.textContent) || "")
        .join(" ");
      return {
        index: register(a),
        kind,
        url: a.href,
        missingTarget,
        text:
          clean(labelled) ||
          clean(a.getAttribute("aria-label")) ||
          clean(`${a.innerText} ${imageAlt}`) ||
          clean(a.textContent) || // e.g. an <svg><title>
          clean(a.title),
        nofollow: ["nofollow", "sponsored", "ugc"].filter((r) => a.relList.contains(r)),
        hidden: Boolean(a.closest('[aria-hidden="true"]')),
        inComment: Boolean(a.closest('#comments, .comments, .comment, .comment-content, .comment-body, [itemtype$="/Comment"]')),
      };
    });

  // Things that look like links but have no address Google could follow.
  const fakeLinks = all
    .filter((el) => {
      if (el.localName === "a") return !el.hasAttribute("href") && (el.hasAttribute("onclick") || el.hasAttribute("routerlink") || getComputedStyle(el).cursor === "pointer");
      if (el.closest("a[href]") || el.querySelector("a[href]")) return false;
      return el.getAttribute("role") === "link" || /\blocation\b|window\.open/.test(el.getAttribute("onclick") || "");
    })
    .slice(0, 200)
    .map((el) => ({ index: register(el), text: clean(el.innerText || el.getAttribute("aria-label")).slice(0, 100) }));

  // --- Hidden text, background pictures, pop-ups and ads ---
  const hiddenText = [];
  const backgroundImages = [];
  let popup = null;
  const rgba = (color) => (/^rgba?\(/.test(color) ? color.match(/[\d.]+/g).map(Number) : null);
  // The solid colour behind an element, or null when it can't be told.
  const colorBehind = (el) => {
    for (let at = el; at; at = at.parentElement) {
      const s = getComputedStyle(at);
      if (s.backgroundImage !== "none" || /^(fixed|absolute|sticky)$/.test(s.position)) return null;
      const c = rgba(s.backgroundColor);
      if (!c) return null;
      if ((c[3] ?? 1) === 1) return c;
      if (c[3] > 0) return null;
    }
    return [255, 255, 255];
  };
  const siteText = (document.body?.innerText || "").length;
  for (const el of all.slice(0, 8000)) {
    if (!document.body?.contains(el) || /^(script|style|noscript|template|option|svg|path)$/.test(el.localName)) continue;
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility !== "visible") continue;

    const own = clean([...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join(" "));
    if (own.length >= 20 && hiddenText.length < 50) {
      const box = el.getBoundingClientRect();
      const color = rgba(style.webkitTextFillColor || style.color);
      const behind = color && (color[3] ?? 1) === 1 ? colorBehind(el) : null;
      // Tiny clipped boxes are the usual way to write for screen readers.
      const clipped = (style.clip !== "auto" && style.clip !== "") || style.clipPath !== "none";
      const forReaders = clipped || box.width <= 2 || box.height <= 2;
      let why = "";
      let sure = false;
      if (parseFloat(style.fontSize) < 1 && !clipped) [why, sure] = ["font size 0", true];
      else if (!forReaders && behind && [0, 1, 2].every((i) => Math.abs(behind[i] - color[i]) <= 3)) [why, sure] = ["same colour as the background", true];
      else if (!forReaders && !el.checkVisibility({ opacityProperty: true })) why = "transparent";
      else if (own.length >= 100 && (box.right + scrollX < 0 || box.bottom + scrollY < 0)) why = "off-screen";
      if (why) hiddenText.push({ index: register(el), text: own.slice(0, 120), why, sure });
    }

    const image = /url\("?([^")]+)/.exec(style.backgroundImage)?.[1];
    if (image && !image.startsWith("data:") && backgroundImages.length < 30 && el.offsetWidth >= 300 && el.offsetHeight >= 200) backgroundImages.push({ index: register(el), src: image });

    if (style.position === "fixed" && style.pointerEvents !== "none" && Number(style.opacity) > 0) {
      const box = el.getBoundingClientRect();
      const width = Math.min(box.right, innerWidth) - Math.max(box.left, 0);
      const height = Math.min(box.bottom, innerHeight) - Math.max(box.top, 0);
      const share = width > 0 && height > 0 ? Math.round((width * height * 100) / (innerWidth * innerHeight)) : 0;
      // An app that keeps its whole page in a fixed box isn't a pop-up.
      const isPage = el.querySelector("main, h1") || (el.innerText || "").length > siteText / 2;
      const top = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
      if (share >= 50 && share > (popup?.share || 0) && !isPage && top && el.contains(top)) {
        popup = { index: register(el), share, text: clean(el.innerText).slice(0, 200) };
      }
    }
  }
  const openDialog = document.querySelector("dialog:modal");
  if (!popup && openDialog) {
    const box = openDialog.getBoundingClientRect();
    popup = { index: register(openDialog), share: Math.min(100, Math.round((box.width * box.height * 100) / (innerWidth * innerHeight))), text: clean(openDialog.innerText).slice(0, 200) };
    if (popup.share < 50) popup = null;
  }
  const AD = 'ins.adsbygoogle, [id^="div-gpt-ad"], [id^="google_ads_iframe"], iframe[src*="doubleclick.net"], iframe[src*="googlesyndication.com"]';
  const adArea = [...document.querySelectorAll(AD)]
    .filter((el) => !el.parentElement?.closest(AD))
    .reduce((sum, el) => {
      const box = el.getBoundingClientRect();
      const top = box.top + scrollY;
      return sum + Math.max(0, Math.min(top + box.height, innerHeight) - Math.max(top, 0)) * Math.min(box.width, innerWidth);
    }, 0);

  const videos = all
    .filter((el) => (el.localName === "video" && el.offsetWidth >= 200) || (el.localName === "iframe" && /youtube(-nocookie)?\.com\/embed|player\.vimeo\.com|wistia|dailymotion\.com\/embed/.test(el.src)))
    .filter((el) => !(el.localName === "video" && el.muted && el.loop)) // decoration
    .map((el) => ({ index: register(el), src: el.currentSrc || el.src || "" }));
  const byline = document.querySelector('[rel~="author"], [itemprop="author"], .byline, .author-name, .post-author, .entry-author, .author');

  // --- Structured data ---
  const jsonLd = [...document.querySelectorAll("script[type]")]
    .filter((s) => s.type.trim().toLowerCase().startsWith("application/ld+json"))
    .map((s) => {
      try {
        return { data: JSON.parse(s.textContent) };
      } catch (err) {
        return { error: err.message };
      }
    });
  const microdata = [...document.querySelectorAll("[itemscope][itemtype]")].map((el) => clean(el.getAttribute("itemtype")));

  const rdfa = [...document.querySelectorAll("[typeof]")].map((el) => clean(el.getAttribute("typeof")));

  // --- Text: the main content if the page marks it, else everything ---
  const main = document.querySelector('main, [role="main"]');
  const mainText = main?.innerText || "";
  const useMain = mainText.trim().length > 200;
  const bodyText = document.body?.innerText || "";
  const text = useMain ? mainText : bodyText;
  const paragraphs = [...((useMain ? main : document.body)?.querySelectorAll("p") || [])]
    .slice(0, 1000)
    .map((p) => clean(p.innerText))
    .filter(Boolean);

  // --- Trackers ---
  const scripts = [...document.scripts];
  const inline = scripts.filter((s) => !s.src).map((s) => s.textContent).join("\n").slice(0, 2000000);
  const loaded = [...scripts.map((s) => s.src), ...resources.map((r) => r.name)].join("\n");
  const TRACKERS = [
    ["Google Tag Manager", /googletagmanager\.com\/gtm\.js/, /\bGTM-[A-Z0-9]{4,}\b/],
    ["Google Analytics 4", /googletagmanager\.com\/gtag\/js\?id=G-|google-analytics\.com\/g\/collect/, /['"]G-[A-Z0-9]{6,}['"]/],
    ["Google Ads", /googletagmanager\.com\/gtag\/js\?id=AW-|googleadservices\.com/, /['"]AW-\d{6,}/],
    ["Meta (Facebook) Pixel", /connect\.facebook\.net\/[^\n]*fbevents\.js/, /\bfbq\(\s*['"]init['"]/],
    ["Microsoft Clarity", /clarity\.ms\//, /clarity\.ms\/tag/],
    ["Hotjar", /static\.hotjar\.com/, /static\.hotjar\.com/],
    ["LinkedIn Insight", /snap\.licdn\.com/, /_linkedin_partner_id/],
    ["TikTok Pixel", /analytics\.tiktok\.com/, /analytics\.tiktok\.com/],
    ["Plausible", /plausible\.io\/js/, null],
    ["Matomo", /matomo\.js|piwik\.js/, /_paq\.push/],
    ["HubSpot", /js\.hs-(scripts|analytics)\.(com|net)/, null],
  ];
  const trackers = TRACKERS.filter(([, src, code]) => src.test(loaded) || code?.test(inline)).map(([name]) => name);

  return {
    url: location.href,
    lang: clean(document.documentElement.lang),
    charset: document.characterSet,
    fakeLinks,
    hiddenText,
    backgroundImages,
    popup,
    adShare: Math.min(100, Math.round((adArea * 100) / (innerWidth * innerHeight))),
    videos,
    byline: clean(byline?.innerText).slice(0, 100),
    redirects: nav?.redirectCount || 0,
    noSnippet: [...document.querySelectorAll("[data-nosnippet]")].map((el) => el.localName),
    fullText: bodyText.slice(0, 500000),
    titles: [...(document.head?.querySelectorAll("title") || [])].map((t) => clean(t.textContent)),
    descriptions: metaValues("description"),
    keywords: metaValues("keywords"),
    author: metaValues("author")[0] || metaValues("article:author")[0] || relLinks("author")[0]?.href || "",
    publisher: metaValues("publisher")[0] || metaValues("article:publisher")[0] || relLinks("publisher")[0]?.href || "",
    viewport: metaValues("viewport")[0] || "",
    robots: [...metaValues("robots"), ...metaValues("googlebot")],
    // Google ignores canonicals outside <head> or carrying these attributes.
    canonicals: relLinks("canonical").map((l) => ({
      raw: l.getAttribute("href") || "",
      url: l.href,
      ignored: !document.head?.contains(l) || ["hreflang", "lang", "media", "type"].some((name) => l.hasAttribute(name)),
    })),
    misplaced: [
      ...new Set(
        [...(document.body?.querySelectorAll('meta[name="description" i], link[rel~="canonical" i], link[hreflang]') || [])].map((el) =>
          el.localName === "meta" ? "meta description" : el.hasAttribute("hreflang") ? "hreflang" : "canonical"
        )
      ),
    ],
    hreflangs: relLinks("alternate")
      .filter((l) => l.hreflang)
      .map((l) => ({ lang: l.hreflang, url: l.href, relative: !/^https?:/i.test(l.getAttribute("href") || "") })),
    favicons: relLinks("icon").map((l) => (l.href.startsWith("data:") ? l.href.slice(0, 40) : l.href)),
    og: metaMap("og:"),
    twitter: metaMap("twitter:"),
    socialTags,
    images,
    links,
    jsonLd,
    microdata,
    rdfa,
    bodyLength: bodyText.replace(/\s+/g, "").length,
    paragraphs,
    quirksMode: document.compatMode === "BackCompat",
    metaRefresh: clean(document.querySelector('meta[http-equiv="refresh" i]')?.content),
    iframes: document.querySelectorAll("iframe").length,
    insecureForms: location.protocol === "https:" ? all.filter((el) => el.localName === "form" && /^http:/i.test(el.getAttribute("action") || "")).length : 0,
    text: text.slice(0, 500000),
    trackers,
    insecureResources:
      location.protocol === "https:" ? [...new Set(resources.map((r) => r.name).filter((n) => n.startsWith("http://")))] : [],
    domCount: all.length,
    resources: totals,
    resourceList,
    blockingScripts,
    pageFiles: {
      "Linked stylesheets": relLinks("stylesheet").length,
      "Inline stylesheets": document.querySelectorAll("style").length,
      "External scripts": scripts.filter((s) => s.src).length,
      "Inline scripts": scripts.filter((s) => !s.src).length,
    },
    timing: nav && {
      url: nav.name,
      status: nav.responseStatus || 0,
      ttfb: Math.round(nav.responseStart),
      domReady: Math.round(nav.domContentLoadedEventEnd),
      load: Math.round(nav.loadEventEnd),
      htmlBytes: nav.encodedBodySize || 0,
    },
  };
}

// Things that need a moment: response headers, robots.txt, sitemap, and the
// Core Web Vitals recorded so far. All requests go to the page's own site.
// Anything that can't be determined is null, never a guess.
export async function collectSeoExtras() {
  const request = async (url, options) => {
    try {
      return await fetch(url, { signal: AbortSignal.timeout(6000), ...options });
    } catch (err) {
      return null;
    }
  };

  const observe = (type) =>
    new Promise((resolve) => {
      if (!PerformanceObserver.supportedEntryTypes.includes(type)) return resolve([]);
      const entries = [];
      const observer = new PerformanceObserver((list) => entries.push(...list.getEntries()));
      observer.observe({ type, buffered: true });
      setTimeout(() => {
        observer.disconnect();
        resolve(entries);
      }, 300);
    });

  const page = async () => {
    let res = await request(location.href, { method: "HEAD" });
    if (!res || !res.ok) res = (await request(location.href)) || res; // some servers reject HEAD
    if (!res) return null;
    const headers = {};
    for (const name of [
      "x-robots-tag",
      "strict-transport-security",
      "content-security-policy",
      "x-content-type-options",
      "x-frame-options",
      "referrer-policy",
      "link",
    ]) {
      headers[name] = res.headers.get(name) || "";
    }
    return { status: res.status, headers };
  };

  const robots = async () => {
    const res = await request(new URL("/robots.txt", location.origin).href);
    return res && { status: res.status, text: res.ok ? (await res.text().catch(() => "")).slice(0, 512000) : "" };
  };

  const sitemap = async () => {
    const res = await request(new URL("/sitemap.xml", location.origin).href, { method: "HEAD" });
    return res && res.ok && /xml/i.test(res.headers.get("content-type") || "");
  };

  const llms = async () => {
    const res = await request(new URL("/llms.txt", location.origin).href, { method: "HEAD" });
    return res && res.ok && !/html/i.test(res.headers.get("content-type") || "");
  };

  const web = /^https?:$/.test(location.protocol);
  const [pageInfo, robotsInfo, sitemapFound, llmsFound, lcp, shifts, paints, events] = await Promise.all([
    web ? page() : null,
    web ? robots() : null,
    web ? sitemap() : null,
    web ? llms() : null,
    observe("largest-contentful-paint"),
    observe("layout-shift"),
    observe("paint"),
    observe("event"),
  ]);

  // CLS: the worst burst of shifts (gaps under 1s, 5s at most).
  let cls = 0;
  let burst = null;
  for (const s of shifts) {
    if (s.hadRecentInput) continue;
    if (burst && s.startTime - burst.last < 1000 && s.startTime - burst.start < 5000) {
      burst.value += s.value;
      burst.last = s.startTime;
    } else {
      burst = { value: s.value, start: s.startTime, last: s.startTime };
    }
    cls = Math.max(cls, burst.value);
  }

  return {
    page: pageInfo,
    robots: robotsInfo,
    sitemapFound,
    llmsFound,
    fcp: Math.round(paints.find((p) => p.name === "first-contentful-paint")?.startTime || 0) || null,
    slowestInteraction: Math.max(0, ...events.filter((e) => e.interactionId).map((e) => e.duration)) || null,
    lcp: lcp.length ? Math.round(lcp[lcp.length - 1].startTime) : null,
    cls,
  };
}

// Tests links on this site. Sent without cookies, so visiting a link can't act
// on the user's account. Returns { url: { status, redirect } }; status 0 means
// no answer.
export async function checkLinkBatch(urls) {
  const request = (url, options) =>
    fetch(url, { credentials: "omit", signal: AbortSignal.timeout(10000), ...options }).catch(() => null);
  const results = await Promise.all(
    urls.map(async (url) => {
      let res = await request(url, { method: "HEAD" });
      if (!res || !res.ok) res = (await request(url)) || res; // some servers reject HEAD
      if (res) return [url, { status: res.status, redirect: res.redirected ? res.url : "" }];
      // Redirects to another site can't be followed from here, but do show up.
      const manual = await request(url, { redirect: "manual" });
      return [url, { status: 0, redirect: manual?.type === "opaqueredirect" ? "another site" : "" }];
    })
  );
  return Object.fromEntries(results);
}

// Sizes of files on this site that the browser didn't record.
// Takes [{ url, image }], returns { url: { bytes, type, status } }.
export async function measureBatch(files) {
  const results = await Promise.all(
    files.map(async ({ url, image }) => {
      try {
        const res = await fetch(url, {
          method: image ? "GET" : "HEAD",
          credentials: "omit",
          cache: "force-cache",
          signal: AbortSignal.timeout(15000),
        });
        const type = (res.headers.get("content-type") || "").split(";")[0];
        let bytes = Number(res.headers.get("content-length")) || 0;
        if (image && res.ok) bytes = (await res.blob()).size;
        return [url, { bytes: res.ok ? bytes : 0, type, status: res.status }];
      } catch (err) {
        return [url, { bytes: 0, type: "", status: 0 }];
      }
    })
  );
  return Object.fromEntries(results);
}

// Fetches pages on this site the way a crawler first sees them: no cookies and
// no JavaScript. Returns { url: facts }, with null for pages out of reach.
export async function fetchPageFacts(urls) {
  const clean = (text) => (text || "").replace(/\s+/g, " ").trim();
  const results = await Promise.all(
    urls.map(async (url) => {
      try {
        const res = await fetch(url, { credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(8000) });
        const html = await res.text();
        const doc = new DOMParser().parseFromString(html, "text/html");
        const resolve = (href) => {
          try {
            const base = new URL(doc.querySelector("base[href]")?.getAttribute("href") || "", res.url);
            return new URL(href || "", base).href;
          } catch (err) {
            return "";
          }
        };
        const metas = [...doc.querySelectorAll("meta[name]")];
        const named = (name) => metas.filter((m) => m.getAttribute("name").trim().toLowerCase() === name).map((m) => clean(m.content));
        const facts = {
          status: res.status,
          url: res.url,
          bytes: new Blob([html]).size,
          title: clean(doc.querySelector("head > title, title")?.textContent),
          description: named("description")[0] || "",
          robots: [...named("robots"), ...named("googlebot")],
          robotsHeader: res.headers.get("x-robots-tag") || "",
          canonical: resolve(doc.querySelector('link[rel~="canonical" i][href]')?.getAttribute("href") ?? "#none"),
          hasCanonical: Boolean(doc.querySelector('link[rel~="canonical" i][href]')),
          h1s: [...doc.querySelectorAll("h1")].map((h) => clean(h.textContent)),
          schemas: doc.querySelectorAll('script[type^="application/ld+json" i]').length,
          hreflangs: [...doc.querySelectorAll('link[rel~="alternate" i][hreflang]')].map((l) => ({
            lang: l.getAttribute("hreflang"),
            url: resolve(l.getAttribute("href")),
          })),
        };
        doc.querySelectorAll("script, style, noscript, template").forEach((el) => el.remove());
        facts.bodyLength = (doc.body?.textContent || "").replace(/\s+/g, "").length;
        return [url, facts];
      } catch (err) {
        return [url, null];
      }
    })
  );
  return Object.fromEntries(results);
}

// Tests how the site answers for a page that doesn't exist, and looks for this
// page in the site's sitemaps. wanted: the addresses this page may be listed
// under. listed: sitemaps named in robots.txt. Only this site is contacted.
export async function checkSiteSetup({ listed, wanted }) {
  const MAX_FILES = 12;
  const MAX_BYTES = 20 * 1024 * 1024;
  const get = (url) => fetch(url, { credentials: "omit", signal: AbortSignal.timeout(12000) }).catch(() => null);

  const madeUp = new URL(`/this-page-does-not-exist-${Math.random().toString(36).slice(2, 10)}`, location.origin).href;
  const testMissing = get(madeUp).then((res) => res && { url: madeUp, status: res.status, redirected: res.redirected });

  const read = async (url) => {
    const res = await get(url);
    if (!res?.ok || Number(res.headers.get("content-length")) > MAX_BYTES) return "";
    try {
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return new TextDecoder().decode(bytes);
      return await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
    } catch (err) {
      return "";
    }
  };
  const plain = (text) => text.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&amp;/g, "&").trim();

  const names = listed.length ? listed : [new URL("/sitemap.xml", location.origin).href];
  const queue = names.map((url) => ({ url: new URL(url, location.origin).href, nested: false }));
  const files = [];
  const found = new Set();
  const days = new Map();
  const wantedSet = new Set(wanted);
  let complete = true;
  let ignoredFields = false;
  let dated = 0;
  let future = 0;
  while (queue.length) {
    const batch = queue.splice(0, 4);
    await Promise.all(
      batch.map(async ({ url, nested }) => {
        if (files.length >= MAX_FILES || new URL(url).origin !== location.origin) {
          complete = false;
          return;
        }
        const file = { url, ok: false, count: 0 };
        files.push(file);
        const xml = await read(url);
        file.ok = /<(\w+:)?(urlset|sitemapindex)\b/.test(xml);
        if (!file.ok) {
          complete = false;
          return;
        }
        const addresses = [...xml.matchAll(/<(?:\w+:)?loc>([^<]*(?:<!\[CDATA\[[^\]]*\]\]>)?[^<]*)<\//g)].map((m) => plain(m[1]));
        if (/<(\w+:)?sitemapindex\b/.test(xml)) {
          file.count = addresses.length;
          if (nested) return; // Google doesn't follow an index inside an index
          for (const address of addresses) {
            try {
              queue.push({ url: new URL(address, url).href, nested: true });
            } catch (err) {
              // not an address
            }
          }
          return;
        }
        file.count = (xml.match(/<(?:\w+:)?url>/g) || []).length;
        for (const address of addresses) if (wantedSet.has(address)) found.add(address);
        ignoredFields ||= /<(priority|changefreq)>/.test(xml);
        for (const [, date] of xml.matchAll(/<lastmod>\s*([^<]+?)\s*<\/lastmod>/g)) {
          dated++;
          const day = date.slice(0, 10);
          days.set(day, (days.get(day) || 0) + 1);
          if (Date.parse(date) > Date.now() + 864e5) future++;
        }
      })
    );
  }
  return {
    missing: await testMissing,
    sitemap: { files, found: [...found], complete, ignoredFields, dated, future, sameDay: days.size === 1 ? [...days.keys()][0] : "" },
  };
}

// Outlines links on the page, or clears the outlines when groups is empty.
// groups: [{ color, indexes }]. Animations leave the page's own styles alone.
export function highlightLinks(groups) {
  (globalThis.__seoHighlights || []).forEach((a) => a.cancel());
  globalThis.__seoHighlights = groups.flatMap(({ color, indexes }) =>
    indexes
      .map((i) => globalThis.__headingMapElements?.[i])
      .filter((el) => el?.isConnected)
      .map((el) => {
        const style = { outline: `2px solid ${color}`, outlineOffset: "1px" };
        return el.animate([style, style], { duration: 1, fill: "forwards" });
      })
  );
  return globalThis.__seoHighlights.length;
}
