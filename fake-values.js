// Fake Data: makes values. No browser APIs, so it can be tested in Node.

import { COUNTRIES, JOBS, COMPANY_WORDS, DEPARTMENTS, PRODUCTS, COLORS, SENTENCES, SUBJECTS } from "./fake-people.js";

export const random = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
export const pick = (list) => list[random(0, list.length - 1)];
const digits = (pattern) => pattern.replace(/#/g, () => random(0, 9));
const pad = (n, size = 2) => String(n).padStart(size, "0");
const LETTERS = "abcdefghijkmnopqrstuvwxyz";

export function plain(text) {
  return String(text)
    .replace(/ß/g, "ss").replace(/ø/g, "o").replace(/ł/g, "l").replace(/æ/g, "ae")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

export function makePassword(length = 14) {
  const groups = [LETTERS.toUpperCase().replace(/[IO]/g, ""), LETTERS, "23456789", "!@#$%*?"];
  const chars = Array.from({ length: Math.max(4, length) }, (_, i) => pick(groups[i < 4 ? i : random(0, 2)]));
  return chars.join("");
}

// settings.email is "example.com"-style (a domain) or a full address, which
// gets a tag: me@site.com becomes me+anna.koch12@site.com.
function makeEmail(user, setting) {
  const wanted = String(setting || "").trim().replace(/^@/, "") || "example.com";
  const at = wanted.lastIndexOf("@");
  return at > 0 ? `${wanted.slice(0, at)}+${user}${wanted.slice(at)}` : `${user}@${wanted}`;
}

export function makePerson(settings = {}) {
  const code = COUNTRIES[settings.country] ? settings.country : settings.country === "any" ? pick(Object.keys(COUNTRIES)) : "US";
  const c = COUNTRIES[code];
  const female = Math.random() < 0.5;
  const firstName = pick(female ? c.women : c.men);
  const lastName = pick(c.last);
  const [city, state, stateCode, zip] = pick(c.places);
  const user = `${plain(firstName)}.${plain(lastName)}${random(10, 999)}`.toLowerCase().replace(/[^a-z0-9.]/g, "");
  const company = `${pick(COMPANY_WORDS[0])} ${pick(COMPANY_WORDS[1])}`;
  const year = new Date().getFullYear();
  return {
    countryCode: code,
    country: c.name,
    gender: female ? "Female" : "Male",
    title: female ? "Ms" : "Mr",
    firstName,
    middleName: pick(female ? c.women : c.men),
    lastName,
    fullName: `${firstName} ${lastName}`,
    username: user.replace(".", "_"),
    email: makeEmail(user, settings.email),
    password: settings.password || makePassword(),
    phone: digits(pick(c.phones)),
    street: c.street.replace("{n}", random(1, 250)).replace("{s}", pick(c.streets)),
    address2: c.unit.replace("{n}", random(1, 60)),
    city, state, stateCode, zip,
    company,
    jobTitle: pick(JOBS),
    department: pick(DEPARTMENTS),
    website: `https://${company.toLowerCase().replace(/ /g, "-")}.example.com`,
    birthDate: `${year - random(21, 65)}-${pad(random(1, 12))}-${pad(random(1, 28))}`,
    // Test cards published by payment providers. They're refused in live shops.
    cardNumber: "4242424242424242",
    cardMonth: pad(random(1, 12)),
    cardYear: String(year + random(2, 5)),
    cardCvc: digits("###"),
  };
}

export const phoneDigits = (person) => person.phone.replace(/\D/g, "");
export const intlPhone = (person) => COUNTRIES[person.countryCode].intl(phoneDigits(person));
export const dialCode = (person) => COUNTRIES[person.countryCode].dial;
export const countryNames = (person) => {
  const c = COUNTRIES[person.countryCode];
  return [c.name, ...c.aliases, person.countryCode, c.iso3];
};

export const isoDate = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return isoDate(d); };

export function formatDate(iso, format) {
  const [y, m, d] = iso.split("-");
  return format.replace(/y{4}/i, y).replace(/y{2}/i, y.slice(2)).replace(/m{2}/i, m).replace(/d{2}/i, d);
}

export function makeText(minLength, maxLength) {
  let text = "";
  const pool = [...SENTENCES].sort(() => Math.random() - 0.5);
  for (let i = 0; text.length < minLength; i++) text += (text ? " " : "") + pool[i % pool.length];
  return text.length > maxLength ? cutText(text, maxLength) : text;
}

export function cutText(text, max) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return (space > max * 0.6 ? cut.slice(0, space) : cut).trim();
}

const uuid = () => "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => (c === "x" ? random(0, 15) : random(8, 11)).toString(16));

// id: [label, make(person)]. The order is the order in the lists.
export const TYPES = {
  fullName: ["Full name", (p) => p.fullName],
  firstName: ["First name", (p) => p.firstName],
  middleName: ["Middle name", (p) => p.middleName],
  lastName: ["Last name", (p) => p.lastName],
  title: ["Title (Mr, Ms)", (p) => p.title],
  gender: ["Gender", (p) => p.gender],
  username: ["Username", (p) => p.username],
  email: ["Email", (p) => p.email],
  password: ["Password", (p) => p.password],
  phone: ["Phone", (p) => p.phone],
  dialCode: ["Phone country code", (p) => dialCode(p)],
  birthDate: ["Date of birth", (p) => p.birthDate],
  age: ["Age", (p) => String(new Date().getFullYear() - Number(p.birthDate.slice(0, 4)))],
  company: ["Company", (p) => p.company],
  jobTitle: ["Job title", (p) => p.jobTitle],
  department: ["Department", (p) => p.department],
  website: ["Website", (p) => p.website],
  street: ["Street address", (p) => p.street],
  address2: ["Address line 2", (p) => p.address2],
  fullAddress: ["Full address", (p) => `${p.street}, ${p.city}, ${p.state} ${p.zip}, ${p.country}`],
  city: ["City", (p) => p.city],
  state: ["State or region", (p) => p.state],
  zip: ["Postal code", (p) => p.zip],
  country: ["Country", (p) => p.country],
  cardName: ["Name on card", (p) => p.fullName],
  cardNumber: ["Card number (test)", (p) => p.cardNumber],
  cardExpiry: ["Card expiry", (p) => `${p.cardMonth}/${p.cardYear.slice(2)}`],
  cardMonth: ["Card expiry month", (p) => p.cardMonth],
  cardYear: ["Card expiry year", (p) => p.cardYear],
  cardCvc: ["Card security code", (p) => p.cardCvc],
  iban: ["IBAN (sample)", () => "GB82WEST12345698765432"],
  number: ["Number", () => String(random(1, 100))],
  price: ["Price", () => `${random(5, 500)}.${pick(["00", "50", "95", "99"])}`],
  date: ["Date, upcoming", () => inDays(random(1, 30))],
  endDate: ["Date, later", () => inDays(random(31, 60))],
  pastDate: ["Date, past", () => inDays(-random(1, 365))],
  time: ["Time", () => `${pad(random(9, 17))}:${pick(["00", "15", "30", "45"])}`],
  subject: ["Subject", () => pick(SUBJECTS)],
  words: ["A few words", () => pick(SENTENCES).split(" ").slice(0, 3).join(" ")],
  sentence: ["Sentence", () => pick(SENTENCES)],
  paragraph: ["Paragraph", () => makeText(200, 420)],
  product: ["Product name", () => `${pick(PRODUCTS[0])} ${pick(PRODUCTS[1])}`],
  color: ["Colour", () => pick(COLORS)],
  uuid: ["Unique ID", uuid],
};

// Awkward but harmless values for finding bugs in a form.
export const TRICKY = {
  long: ["Very long text", () => makeText(5000, 6000)],
  longWord: ["Long text without spaces", () => "W".repeat(300)],
  accents: ["Accents and apostrophe", () => "Zoë O'Connor-Łukasz Ñandú"],
  rtl: ["Arabic text", () => "مرحبا بالعالم 123"],
  asian: ["Chinese and Japanese", () => "你好世界 こんにちは"],
  emoji: ["Emoji", () => "👩‍👩‍👧‍👦 🎉 👍🏽"],
  html: ["HTML code", () => `<b>bold</b> <i title="x">& "quotes"</i>`],
  sql: ["Quotes and SQL characters", () => `Robert'); -- "test" \\ %_`],
  spaces: ["Spaces at both ends", () => "   padded text   "],
  onlySpaces: ["Only spaces", () => "     "],
  zero: ["Zero", () => "0"],
  negative: ["Negative number", () => "-1"],
  huge: ["Very large number", () => "999999999999999999999"],
  decimal: ["Many decimals", () => "0.1234567890123"],
  badEmail: ["Invalid email", () => "name@@example..com"],
  longEmail: ["Long but valid email", () => `${"a".repeat(64)}@${"b".repeat(60)}.example.com`],
  leapDay: ["29 February", () => "2028-02-29"],
  oldDate: ["Very old date", () => "1900-01-01"],
};

// Fills in {{…}} parts of the user's own text.
export function fillTemplate(template, person, row) {
  return String(template).replace(/\{\{\s*([a-z0-9]+)(?:\s+([^}]*?))?\s*\}\}/gi, (whole, name, rest = "") => {
    const type = Object.keys(TYPES).find((t) => t.toLowerCase() === name.toLowerCase());
    if (type) return TYPES[type][1](person);
    const range = /^(-?\d+)\s*(?:-|to)\s*(-?\d+)$/.exec(rest);
    switch (name.toLowerCase()) {
      case "pick": return rest ? pick(rest.split("|")).trim() : whole;
      case "random": return range ? String(random(Math.min(+range[1], +range[2]), Math.max(+range[1], +range[2]))) : whole;
      case "pattern": return rest.replace(/[#A?]/g, (c) => (c === "#" ? random(0, 9) : c === "A" ? pick(LETTERS).toUpperCase() : pick(LETTERS)));
      case "csv": return row?.[Object.keys(row).find((k) => k.trim().toLowerCase() === rest.toLowerCase())] ?? "";
      default: return whole;
    }
  });
}

// A random text matching a simple regular expression, or null. Used when a
// field's own pattern refuses the normal value.
export function fromPattern(source) {
  if (source.length > 200) return null;
  let i = 0;
  let budget = 400;
  const CLASSES = { d: "0123456789", w: "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ0123456789", s: " " };
  const ANY = `${CLASSES.w}-_ .,`;
  const no = () => { throw new Error("unsupported"); };

  function readClass() {
    let chars = "";
    const negate = source[i] === "^" && ++i;
    while (source[i] !== "]") {
      if (i >= source.length) no();
      let c = source[i++];
      if (c === "\\") {
        c = source[i++];
        if (CLASSES[c]) { chars += CLASSES[c]; continue; }
        if (/[a-zA-Z0-9]/.test(c)) no();
      }
      if (source[i] === "-" && source[i + 1] !== "]") {
        const end = source[i + 1] === "\\" ? no() : source[i + 1];
        i += 2;
        const last = Math.min(end.charCodeAt(0), c.charCodeAt(0) + 200);
        for (let code = c.charCodeAt(0); code <= last; code++) chars += String.fromCharCode(code);
      } else chars += c;
    }
    i++;
    if (negate) chars = [...ANY].filter((c) => !chars.includes(c)).join("");
    return chars ? () => pick(chars) : no();
  }

  function readAtom() {
    const c = source[i++];
    if (c === "[") return readClass();
    if (c === "(") {
      let look = false;
      if (source[i] === "?") {
        look = /^\?[=!]/.test(source.slice(i));
        const open = /^\?(?::|=|!|<[a-zA-Z]\w*>)/.exec(source.slice(i)) || no();
        i += open[0].length;
      }
      const inner = readChoice();
      if (source[i++] !== ")") no();
      return look ? () => "" : inner; // the caller tests the result anyway
    }
    if (c === "\\") {
      const e = source[i++];
      if (CLASSES[e]) return () => pick(CLASSES[e]);
      return e && !/[a-zA-Z0-9]/.test(e) ? () => e : no();
    }
    if (c === "^" || c === "$") return () => "";
    if (c === ".") return () => pick(ANY);
    return "*+?{".includes(c) ? no() : () => c;
  }

  function readSequence() {
    const parts = [];
    while (i < source.length && source[i] !== "|" && source[i] !== ")") {
      const atom = readAtom();
      let [min, max] = [1, 1];
      const count = /^(?:([*+?])|\{(\d+)(,?)(\d*)\})\??/.exec(source.slice(i));
      if (count) {
        i += count[0].length;
        if (count[1]) [min, max] = { "*": [0, 6], "+": [1, 6], "?": [0, 1] }[count[1]];
        else {
          min = +count[2];
          max = count[4] ? Math.min(+count[4], min + 8) : count[3] ? min + 4 : min;
        }
      }
      parts.push(() => {
        let out = "";
        for (let n = random(min, max); n > 0; n--) { if (--budget < 0) no(); out += atom(); }
        return out;
      });
    }
    return () => parts.map((part) => part()).join("");
  }

  function readChoice() {
    const choices = [readSequence()];
    while (source[i] === "|") { i++; choices.push(readSequence()); }
    return () => pick(choices)();
  }

  try {
    const make = readChoice();
    if (i < source.length) return null;
    const test = new RegExp(`^(?:${source})$`, "u");
    for (let n = 0; n < 40; n++) {
      budget = 400;
      const value = make();
      if (test.test(value)) return value;
    }
  } catch (err) {
    // not a pattern this can handle
  }
  return null;
}

// Reads CSV text into { columns, rows: [{ column: value }] }.
export function parseCsv(text) {
  const table = [[]];
  const firstLine = text.split(/\r?\n/, 1)[0];
  const separator = [",", ";", "\t"].sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0];
  const cell = new RegExp(`(?:"((?:[^"]|"")*)"|([^"${separator}\\r\\n][^${separator}\\r\\n]*)?)(${separator}|\\r?\\n|\\r|$)`, "y");
  const body = text.replace(/^\uFEFF/, "");
  while (cell.lastIndex < body.length) {
    const m = cell.exec(body);
    if (!m) throw new Error("This file isn't valid CSV: a quote is probably missing.");
    table.at(-1).push(m[1] !== undefined ? m[1].replace(/""/g, '"') : m[2] || "");
    if (m[3] !== separator && m[3] !== "") table.push([]);
    else if (m[3] === separator && cell.lastIndex === body.length) table.at(-1).push("");
  }
  const lines = table.filter((r) => r.some((c) => c.trim()));
  const columns = (lines.shift() || []).map((c) => c.trim());
  if (!columns.some(Boolean) || !lines.length) throw new Error("The file needs a first row with column names and at least one row of data.");
  return { columns: columns.filter(Boolean), rows: lines.map((r) => Object.fromEntries(columns.map((c, n) => [c, r[n] ?? ""]).filter(([c]) => c))) };
}
