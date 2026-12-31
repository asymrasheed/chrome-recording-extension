// On-Page SEO Checker: rules from Google's spam policies, page experience and
// people-first content guidance (checked December 2026). Pure functions.
// Findings that rest on guesswork are worded that way and weigh little.

const GOOGLE = "https://developers.google.com/search/docs/";
const DOCS = {
  spam: `${GOOGLE}essentials/spam-policies`,
  rel: `${GOOGLE}crawling-indexing/qualify-outbound-links`,
  popups: `${GOOGLE}appearance/avoid-intrusive-interstitials`,
  experience: `${GOOGLE}appearance/page-experience`,
  content: `${GOOGLE}fundamentals/creating-helpful-content`,
  title: `${GOOGLE}appearance/title-link`,
  snippet: `${GOOGLE}appearance/snippet`,
  images: `${GOOGLE}appearance/google-images`,
  discover: `${GOOGLE}appearance/google-discover`,
  video: `${GOOGLE}appearance/video`,
  sitemap: `${GOOGLE}crawling-indexing/sitemaps/build-sitemap`,
  notFound: `${GOOGLE}crawling-indexing/troubleshoot-crawling-errors`,
};

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// Common little words in the larger European languages, which are repeated in
// any normal sentence.
const SMALL_WORDS = new Set(
  ("the and for with you your are our from that this they their what when how not all can has have was will its " +
    "der die das und mit für von den dem ein eine ist auf les des une est pour avec dans sur que qui los las una por para con del " +
    "het een van voor met der che per con del della gli dos das uma com não").split(" ")
);

// Words used at least `times`, ignoring small ones: [["shoes", 4], …].
function repeated(words, times) {
  const counts = new Map();
  for (const w of words) if ([...w].length > 2 && !SMALL_WORDS.has(w) && !/^\d+$/.test(w)) counts.set(w, (counts.get(w) || 0) + 1);
  return [...counts].filter(([, n]) => n >= times);
}

// "shoes, cheap shoes, buy shoes, red shoes": many short parts, no sentence.
const isKeywordList = (text, wordsOf) => {
  const parts = text.split(/[,;|、،]/).map((p) => p.trim()).filter(Boolean);
  return parts.length >= 6 && !/[.!?。]\s/.test(text) && parts.reduce((n, p) => n + wordsOf(p).length, 0) / parts.length <= 3;
};

export function checkTitleAndDescription(add, { title, description, h1, wordsOf, ogTitle }) {
  const S = "Page basics";
  if (title) {
    const again = repeated(wordsOf(title), 3);
    const list = isKeywordList(title, wordsOf);
    add(S, "Keyword stuffing in title", again.length || list ? "warn" : "pass", again.length ? `Repeats ${again.map(([w, n]) => `“${w}” ${n} times`).join(", ")}. Google may replace titles like this.` : list ? "Reads like a list of keywords. Google may replace titles like this." : "No repeated words.", 3, { doc: DOCS.title });
    if (h1) {
      const heading = new Set(wordsOf(h1));
      const shared = wordsOf(title).some((w) => heading.has(w));
      add(S, "Title and main heading", shared ? "pass" : "warn", shared ? "They share words, so they describe the same thing." : "They have no words in common. If the title doesn't describe the page well, Google may show the heading instead.", 1, {
        items: [{ text: `Title: ${title}` }, { text: `H1: ${h1}` }, ...(ogTitle && ogTitle !== title ? [{ text: `og:title: ${ogTitle}` }] : [])],
        doc: DOCS.title,
      });
    }
  }
  if (description && (isKeywordList(description, wordsOf) || repeated(wordsOf(description), 6).length)) {
    add(S, "Keyword list in description", "warn", "Reads like a list of keywords. Write a short summary of the page instead.", 2, { doc: DOCS.snippet });
  }
}

// Compared with pages this computer has checked before, so never scored.
export function checkDuplicates(add, duplicates) {
  if (!duplicates) return;
  const report = (title, urls, what) => {
    if (urls.length) add("Page basics", title, "warn", `${plural(urls.length, "other page")} you checked on this site ${urls.length === 1 ? "has" : "have"} the same ${what}. Each page needs its own.`, 0, { items: urls.map((url) => ({ text: url, url })), doc: what === "title" ? DOCS.title : DOCS.snippet });
  };
  report("Title used on other pages", duplicates.titles, "title");
  report("Description used on other pages", duplicates.descriptions, "description");
}

export function checkSpam(add, page, words) {
  const S = "Spam policies";
  const hidden = page.hiddenText;
  const items = (list) => list.map((h) => ({ text: h.text, index: h.index, note: h.why }));
  const clear = hidden.filter((h) => h.sure);
  add(S, "Hidden text", clear.length ? "warn" : "pass", clear.length ? `${plural(clear.length, "piece")} of text that visitors can't see. Google treats text hidden to influence rankings as spam.` : "No text in the background colour or with a zero size.", 3, { items: items(clear), doc: DOCS.spam });
  const maybe = hidden.filter((h) => !h.sure);
  if (maybe.length) add(S, "Invisible text to check", "info", "Transparent or off-screen. Fine for text that fades in, opens on a click or helps screen readers.", 0, { items: items(maybe), doc: DOCS.spam });

  const total = words.length;
  const stuffed = total >= 200 ? repeated(words, 12).filter(([w, n]) => [...w].length > 3 && n / total > 0.06) : [];
  add(S, "Repeated words", stuffed.length ? "warn" : "pass", stuffed.length ? "Some words make up an unusual share of the text. Google has no ideal percentage: read it aloud, and reword it if it sounds unnatural." : "Nothing stands out. Google has no ideal keyword percentage.", 0, {
    items: stuffed.map(([w, n]) => ({ text: `${w}: ${n} times, ${((n / total) * 100).toFixed(1)}% of the words` })),
    doc: DOCS.spam,
  });

  const external = page.links.filter((l) => l.kind === "external");
  const toItem = (l) => ({ text: `${l.text || "(no text)"} → ${l.url}`, index: l.index });
  const affiliate = external.filter((l) => AFFILIATE.test(l.url));
  const unmarked = affiliate.filter((l) => !l.nofollow.some((r) => r !== "ugc"));
  if (affiliate.length) {
    add(S, "Affiliate links", unmarked.length ? "warn" : "pass", unmarked.length ? `${plural(unmarked.length, "link looks", "links look")} like affiliate links but ${unmarked.length === 1 ? "isn't" : "aren't"} marked. Google wants paid links marked rel="sponsored" (nofollow also works).` : "All are marked sponsored or nofollow.", 2, { items: unmarked.map(toItem), doc: DOCS.rel });
  }
  const comments = external.filter((l) => l.inComment && !l.nofollow.length);
  if (comments.length) add(S, "Links in comments", "warn", `${plural(comments.length, "link")} to other sites in visitors' comments without rel="ugc" or nofollow.`, 2, { items: comments.map(toItem), doc: DOCS.rel });
}

const AFFILIATE =
  /^https?:\/\/(?:[^/]*\.)?(?:amazon\.[a-z.]+\/.*[?&]tag=|amzn\.to\/|shareasale\.com\/|awin1\.com\/|(?:anrdoezrs|dpbolvw|jdoqocy|tkqlhce|kqzyfj)\.(?:net|com)\/|linksynergy\.com\/|go\.skimresources\.com\/|hop\.clickbank\.net\/|prf\.hn\/|pxf\.io\/|sjv\.io\/|tradedoubler\.com\/)|[?&](?:aff_?id|affiliate_?id|aff|affiliate)=/i;

export function checkExperience(add, page) {
  const S = "Page experience";
  const { popup, adShare } = page;
  if (!popup) add(S, "Pop-ups", "pass", "Nothing covered most of the page during this check.", 2, { doc: DOCS.popups });
  else if (/cookie|consent|gdpr|privacy|\bage\b|years old|18\+|datenschutz|einwillig|confidentialit|privacidad|privacidade|riservatezza/i.test(popup.text)) {
    add(S, "Pop-ups", "info", `One covers about ${popup.share}% of the screen. It looks like a cookie, privacy or age notice, which is fine where the law requires it.`, 0, { items: [{ text: popup.text || "(no text)", index: popup.index }], doc: DOCS.popups });
  } else {
    add(S, "Pop-ups", "warn", `One covers about ${popup.share}% of the screen. Google advises against covering the page and suggests a small banner instead.`, 2, { items: [{ text: popup.text || "(no text)", index: popup.index }], doc: DOCS.popups });
  }
  if (adShare > 0) add(S, "Ads on the first screen", adShare > 30 ? "warn" : "pass", `About ${adShare}% of the first screen. Google asks that ads don't distract from the main content${adShare > 30 ? "." : ", without giving a number."}`, 0, { doc: DOCS.experience });
  add(S, "Speed for real visitors", "info", "Google uses data from real visits, not this one visit. This opens PageSpeed Insights with this page's address.", 0, {
    items: [{ text: "PageSpeed Insights", url: `https://pagespeed.web.dev/analysis?url=${encodeURIComponent(page.url)}` }],
    doc: DOCS.experience,
  });
}

const TRUST_LINKS = {
  "About page": /about|über[- ]uns|ueber-uns|impressum|a-propos|à propos|qui sommes|acerca|quienes|quiénes|sobre|chi siamo|chi-siamo|over ons|over-ons|o-nas|o nas|hakkımızda|om oss/i,
  "Contact page": /contact|kontakt|contacto|contato|contatti|iletişim|^mailto:|^tel:/i,
  "Privacy policy": /privacy|datenschutz|confidentialit|privacidad|privacidade|gizlilik|prywatno/i,
  "Terms": /terms|conditions|\bagb\b|\bcgu\b|\bcgv\b|términos|terminos|termos|condizioni|voorwaarden|regulamin/i,
};

const QUESTIONS = [
  "Does it offer original information, research or first-hand experience?",
  "Does it cover the topic fully, beyond the obvious?",
  "Is it clear who wrote it and why they know the subject?",
  "Is it clear how it was made, including any use of AI or automation where readers would want to know?",
  "Was it made to help people, rather than mainly to attract search visits?",
  "Would you bookmark it or recommend it to a friend?",
  "Is it free of factual and spelling mistakes?",
  "If the date was changed, did the content really change too?",
];

export function checkTrust(add, page, article) {
  const S = "Trust and quality";
  const text = page.links.map((l) => `${l.url} ${l.text}`);
  const found = Object.entries(TRUST_LINKS).map(([name, pattern]) => {
    const link = page.links.find((l) => [decodePath(l.url), l.text].some((t) => pattern.test(t)));
    return { name, link };
  });
  const missing = found.filter((f) => !f.link).map((f) => f.name);
  add(S, "Who is behind the site", missing.length ? "info" : "pass", missing.length === found.length && !text.length ? "The page has no links." : missing.length ? `No link recognised for: ${missing.join(", ")}. Visitors look for these to judge trust.` : "Links to about, contact, privacy and terms pages found.", 0, {
    items: found.filter((f) => f.link).map((f) => ({ text: `${f.name}: ${f.link.url}`, index: f.link.index })),
    doc: DOCS.content,
  });
  if (article) {
    add(S, "Author of the article", page.author || page.byline ? "pass" : "warn", page.author || page.byline || "None found. Google strongly encourages naming the author where readers would expect it.", 1, { doc: DOCS.content });
    const published = Date.parse(article.datePublished);
    const modified = Date.parse(article.dateModified);
    const wrong = modified < published ? "The article was changed before it was published, according to its structured data." : published > Date.now() + 864e5 || modified > Date.now() + 864e5 ? "A date in the structured data is in the future." : "";
    if (wrong) add(S, "Article dates", "warn", wrong, 1);
  } else add(S, "Author", "info", page.author || page.byline || "Not set. Only needed where readers would expect one.", 0);
  add(S, "Questions to ask yourself", "info", "Google's own questions about helpful content. No tool can answer these for you.", 0, { items: QUESTIONS.map((q) => ({ text: q })), doc: DOCS.content });
}

// The path only: a site called about.com shouldn't pass on its name.
function decodePath(url) {
  if (/^(mailto|tel):/i.test(url)) return url;
  try {
    return decodeURIComponent(new URL(url).pathname);
  } catch (err) {
    return "";
  }
}

export function checkMedia(add, page, wordsOf, shareImage) {
  const S = "Images";
  const fileOf = (src) => src.split(/[?#]/)[0].split("/").pop();
  const files = page.images.filter((i) => !i.inline && i.src);
  const report = (title, bad, weight, detail, note) => {
    if (bad.length) add(S, title, "warn", detail(plural(bad.length, "image")), weight, { items: bad.map((i) => ({ text: fileOf(i.src) || i.src, index: i.index, note: note?.(i) })), doc: DOCS.images });
  };
  report("Generic file names", files.filter((i) => /^(?:img|image|dsc|dscn|photo|pic|picture|screenshot|screen-shot|untitled|download|unnamed)?[-_ ()]*\d{0,14}[-_ ()]*\.\w+$/i.test(fileOf(i.src)) && !/^\.\w+$/.test(fileOf(i.src))), 1, (n) => `${n} with a name like IMG0001.jpg. Google uses file names as a hint, so describe the picture.`);
  report("Image format", files.filter((i) => /\.(heic|heif|tiff?|psd|jxl|jp2|eps|ai)$/i.test(fileOf(i.src))), 2, (n) => `${n} in a format Google Images doesn't support. Use JPEG, PNG, WebP, AVIF, GIF, SVG or BMP.`);
  report(
    "Alt text quality",
    page.images.filter((i) => i.alt && (/\.(jpe?g|png|webp|gif|avif|svg)$/i.test(i.alt) || repeated(wordsOf(i.alt), 3).length || isKeywordList(i.alt, wordsOf))),
    2,
    (n) => `${n} with a file name or repeated keywords as alt text. Describe the picture instead.`,
    (i) => i.alt
  );
  if (page.backgroundImages.length) {
    add(S, "Background images", "info", `${plural(page.backgroundImages.length, "large picture")} set in CSS. Google doesn't index those, so use <img> for any that matter.`, 0, { items: page.backgroundImages.map((b) => ({ text: fileOf(b.src) || b.src, index: b.index })), doc: DOCS.images });
  }
  if (page.videos.length && !page.hasVideoSchema) {
    add(S, "Video markup", "info", `${plural(page.videos.length, "video")} without VideoObject structured data. Adding it helps Google show the video, if it's the main content of this page.`, 0, { items: page.videos.map((v) => ({ text: v.src || "(video)", index: v.index })), doc: DOCS.video });
  }
  if (shareImage) {
    const big = shareImage.width >= 1200;
    add("Social sharing", "Share image size", big ? "pass" : "warn", `${shareImage.width}×${shareImage.height}. ${big ? "Wide enough for large previews in Discover." : "Google recommends at least 1200 px wide for large previews in Discover."}`, 0, { doc: DOCS.discover });
  }
}

// Run on request: it tests a made-up address and reads the site's sitemaps.
// Never scored, so the score doesn't depend on whether this was run.
export function checkSite(add, page, site, canonical) {
  const S = "Indexability";
  if (!site) {
    add(S, "Missing pages and sitemap", "info", "Tests whether missing pages answer 404 and whether this page is in the sitemap.", 0, { action: "site", doc: DOCS.notFound });
    return;
  }
  const { missing, sitemap } = site;
  if (!missing) add(S, "Missing pages", "info", "Couldn't be checked.");
  else {
    const right = missing.status === 404 || missing.status === 410;
    const odd = missing.status >= 200 && missing.status < 300;
    add(S, "Missing pages", right ? "pass" : odd ? "warn" : "info", right ? `A made-up address answers ${missing.status}, as it should.` : odd ? `A made-up address ${missing.redirected ? "is redirected to a working page" : `answers ${missing.status}`} instead of 404. Google calls this a soft 404.` : `A made-up address answers ${missing.status}, so this couldn't be judged.`, 0, { items: [{ text: missing.url, url: missing.url }], doc: DOCS.notFound });
  }

  const files = sitemap.files;
  if (!files.some((f) => f.ok)) {
    add(S, "In the sitemap", "info", "No sitemap could be read.", 0, { items: files.map((f) => ({ text: f.url, url: f.url })), doc: DOCS.sitemap });
    return;
  }
  const here = page.url.split("#")[0];
  const target = canonical || here;
  const listed = sitemap.found.includes(target);
  const variant = !listed && sitemap.found[0];
  const whole = sitemap.complete;
  const status = listed ? "pass" : variant || whole ? "warn" : "info";
  add(S, "In the sitemap", status, listed ? "This page is listed." : variant ? "Listed under a different address than its canonical one. List only the canonical address." : whole ? "Not listed. Add it if this page should appear in search." : `Not found in the ${files.length} files that were read. The site has more.`, 0, {
    items: variant ? [{ text: variant, url: variant }] : files.map((f) => ({ text: f.url, url: f.url, note: f.ok ? plural(f.count, "address", "addresses") : "couldn't be read" })),
    doc: DOCS.sitemap,
  });
  const { dated, sameDay, future } = sitemap;
  const suspicious = dated >= 10 && sameDay === new Date().toISOString().slice(0, 10);
  if (dated) {
    add(S, "Sitemap dates (lastmod)", suspicious || future ? "warn" : "pass", future ? `${plural(future, "date")} in the future.` : suspicious ? `All ${dated} pages say they changed today. Google ignores lastmod when it isn't accurate.` : "Google uses these dates if they're accurate, so change them only when the page really changes.", 0, { doc: DOCS.sitemap });
  }
  if (sitemap.ignoredFields) add(S, "Sitemap priority and changefreq", "info", "Present, but Google ignores both.", 0, { doc: DOCS.sitemap });
}
