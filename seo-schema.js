// Rich result fields, from Google's structured data documentation (checked
// December 2026). "a|b" means either will do; dots go into nested objects.

const DOCS = "https://developers.google.com/search/docs/appearance/structured-data/";

const ARTICLE = { recommended: ["headline", "image", "datePublished", "dateModified", "author.name"], doc: "article" };
const BUSINESS = { required: ["name", "address"], recommended: ["telephone", "url", "openingHoursSpecification", "geo"], doc: "local-business" };
const APP = {
  required: ["name", "offers.price|offers.lowPrice", "aggregateRating|review"],
  recommended: ["applicationCategory", "operatingSystem"],
  doc: "software-app",
};
const EVENT = {
  required: ["name", "startDate", "location", "location.address"],
  recommended: ["endDate", "description", "eventStatus", "image", "offers"],
  doc: "event",
};

const RULES = {
  Article: ARTICLE,
  NewsArticle: ARTICLE,
  BlogPosting: ARTICLE,
  Product: { required: ["name", "review|aggregateRating|offers"], recommended: ["image", "description", "brand"], doc: "product-snippet" },
  Organization: { recommended: ["name", "url", "logo"], doc: "organization" },
  Recipe: { required: ["name", "image"], recommended: ["recipeIngredient", "recipeInstructions", "author", "totalTime|cookTime"], doc: "recipe" },
  VideoObject: { required: ["name", "thumbnailUrl", "uploadDate"], recommended: ["contentUrl|embedUrl", "description", "duration"], doc: "video" },
  JobPosting: {
    required: ["title", "description", "datePosted", "hiringOrganization", "jobLocation|applicantLocationRequirements"],
    recommended: ["validThrough", "baseSalary", "employmentType"],
    doc: "job-posting",
  },
  QAPage: { required: ["mainEntity.name", "mainEntity.answerCount", "mainEntity.acceptedAnswer|mainEntity.suggestedAnswer"], doc: "qapage" },
  ProfilePage: { required: ["mainEntity.name"], doc: "profile-page" },
  DiscussionForumPosting: { required: ["author.name", "datePublished"], doc: "discussion-forum" },
  WebSite: { required: ["name", "url"], doc: "" },
  Event: EVENT,
  SoftwareApplication: APP,
  WebApplication: APP,
  MobileApplication: APP,
};
for (const type of ["Festival", "MusicEvent", "SportsEvent", "TheaterEvent", "BusinessEvent", "EducationEvent"]) RULES[type] = EVENT;
for (const type of ["LocalBusiness", "Restaurant", "Store", "Dentist", "Hotel", "MedicalBusiness", "ProfessionalService", "LegalService", "RealEstateAgent", "AutoRepair", "BeautySalon", "HomeAndConstructionBusiness"]) RULES[type] = BUSINESS;

const RETIRED = {
  FAQPage: "Google stopped showing FAQ results in May 2026",
  HowTo: "Google stopped showing how-to results in 2023",
  SpecialAnnouncement: "Google no longer shows these",
  Occupation: "Google stopped showing salary estimates in 2025",
  ClaimReview: "being phased out of Google Search",
};

const asArray = (value) => (value === undefined || value === null ? [] : [].concat(value));
const typesOf = (node) => asArray(node["@type"]).map((t) => String(t).split(/[/:#]/).pop());
const isFilled = (value) => value !== undefined && value !== null && value !== "" && !(Array.isArray(value) && value.length === 0);

export function checkRichResults(add, blocks) {
  const byId = new Map();
  const everything = [];
  (function visit(node) {
    if (!node || typeof node !== "object") return;
    if (!Array.isArray(node)) {
      everything.push(node);
      // An entity may be referred to by @id; keep the fullest description.
      const known = byId.get(node["@id"]);
      if (node["@id"] && (!known || Object.keys(node).length > Object.keys(known).length)) byId.set(node["@id"], node);
    }
    Object.values(node).forEach(visit);
  })(blocks);

  const follow = (node) => (node && typeof node === "object" && node["@id"] && byId.get(node["@id"])) || node;
  const has = (node, path) => {
    let nodes = [node];
    for (const key of path.split(".")) nodes = nodes.flatMap((n) => asArray(follow(n)?.[key])).filter(isFilled);
    return nodes.length > 0;
  };
  const missingFrom = (node, fields = []) => fields.filter((f) => !f.split("|").some((path) => has(node, path))).map((f) => f.split("|").join(" or "));

  // Only the page's main entities: nested ones are often partial on purpose.
  const main = blocks
    .flatMap(asArray)
    .flatMap((b) => (b?.["@graph"] ? asArray(b["@graph"]) : [b]))
    .flatMap((n) => [n, ...asArray(n?.mainEntity)])
    .filter((n) => n && typeof n === "object" && Object.keys(n).some((k) => !k.startsWith("@")));

  const required = [];
  const recommended = [];
  const docs = [];
  const judged = new Set();
  for (const node of new Set(main.map(follow))) {
    const type = typesOf(node).find((t) => Object.hasOwn(RULES, t));
    if (!type) continue;
    judged.add(type);
    const rule = RULES[type];
    const missing = missingFrom(node, rule.required);
    if (type === "Product") {
      for (const offer of asArray(node.offers).map(follow)) {
        const fields = typesOf(offer).includes("AggregateOffer") ? ["lowPrice", "priceCurrency"] : ["price|priceSpecification.price"];
        missing.push(...missingFrom(offer, fields).map((f) => `offers: ${f}`));
      }
    }
    if (missing.length) {
      required.push(`${type}: ${[...new Set(missing)].join(", ")}`);
      docs.push(rule.doc);
    }
    const nice = missingFrom(node, rule.recommended);
    if (nice.length) recommended.push(`${type}: ${nice.join(", ")}`);
  }
  for (const node of everything) {
    const types = typesOf(node);
    if (Object.keys(node).every((k) => k.startsWith("@"))) continue; // just a reference
    const fields = types.includes("AggregateRating")
      ? ["ratingValue", "ratingCount|reviewCount"]
      : types.includes("Review") ? ["author", "reviewRating.ratingValue"] : null;
    if (!fields) continue;
    const type = types.includes("Review") ? "Review" : "AggregateRating";
    judged.add(type);
    const missing = missingFrom(node, fields);
    if (missing.length) {
      required.push(`${type}: ${missing.join(", ")}`);
      docs.push("review-snippet");
    }
  }

  const S = "Structured data";
  const items = (list) => [...new Set(list)].map((text) => ({ text }));
  if (judged.size) {
    add(S, "Required fields", required.length ? "warn" : "pass", required.length ? "Some are missing, so Google can't show those rich results." : `Present for ${[...judged].join(", ")}. Google still decides whether to show a rich result.`, 3, {
      items: items(required),
      doc: `${DOCS}${docs[0] || "search-gallery"}`,
    });
  }
  if (recommended.length) add(S, "Recommended fields", "info", "Optional, but they can improve the result.", 0, { items: items(recommended), doc: `${DOCS}search-gallery` });
  const isBusiness = (node) => typesOf(node).some((t) => t === "Organization" || t === "Corporation" || RULES[t] === BUSINESS);
  const selfRated = main.map(follow).filter((node) => isBusiness(node) && (has(node, "aggregateRating") || has(node, "review")));
  if (selfRated.length) {
    add(S, "Reviews of your own business", "warn", "If these reviews are about the business that runs this site, Google won't show stars for them.", 1, {
      items: items(selfRated.map((n) => `${typesOf(n).join(", ")}: ${n.name || "(no name)"}`)),
      doc: `${DOCS}review-snippet`,
    });
  }
  const retired = [...new Set(everything.flatMap(typesOf))].filter((t) => Object.hasOwn(RETIRED, t));
  if (retired.length) {
    add(S, "Retired types", "info", "Harmless, but they no longer give a special Google result.", 0, { items: retired.map((t) => ({ text: `${t}: ${RETIRED[t]}` })) });
  }
}
