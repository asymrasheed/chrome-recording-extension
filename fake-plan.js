// Fake Data: works out what each field is and which value it gets. No browser
// APIs, so it can be tested in Node.

import { COUNTRIES } from "./fake-people.js";
import {
  TYPES, TRICKY, random, pick, plain, phoneDigits, intlPhone, dialCode, countryNames,
  formatDate, isoDate, makeText, cutText, makePassword, fillTemplate, fromPattern,
} from "./fake-values.js";

// The browser's own standard names for fields (the autocomplete attribute).
const AUTOCOMPLETE = {
  name: "fullName", "given-name": "firstName", "additional-name": "middleName", "family-name": "lastName", "honorific-prefix": "title",
  nickname: "username", username: "username", email: "email", "new-password": "password", "current-password": "password",
  "one-time-code": "ignore", tel: "phone", "tel-national": "phone", "tel-country-code": "dialCode", organization: "company",
  "organization-title": "jobTitle", "street-address": "fullAddress", "address-line1": "street", "address-line2": "address2",
  "address-level1": "state", "address-level2": "city", "postal-code": "zip", country: "country", "country-name": "country",
  "cc-name": "cardName", "cc-number": "cardNumber", "cc-exp": "cardExpiry", "cc-exp-month": "cardMonth", "cc-exp-year": "cardYear",
  "cc-csc": "cardCvc", bday: "birthDate", "bday-day": "birthDay", "bday-month": "birthMonth", "bday-year": "birthYear", sex: "gender", url: "website",
};

// Tried in order against the simplified field text, so specific ones go first.
const GUESSES = [
  ["ignore", /captcha|\botp\b|one time (?:code|password)|verification code|\b2fa\b|coupon|promo(?:tion)? ?code|voucher|gift card|honeypot/],
  ["cardNumber", /(?:card|cc) ?(?:number|num|no)\b|kartennummer|numero de (?:carte|tarjeta)/],
  ["cardCvc", /\b(?:cvc|cvv|csc|cvn)\d?\b|security code|card code/],
  ["cardMonth", /(?:exp|card|cc)\w* (?:date )?(?:month|mm)\b(?! ?\/)/],
  ["cardYear", /(?:exp|card|cc)\w* (?:date )?(?:year|yy(?:yy)?)\b/],
  ["cardExpiry", /\bexp(?:iry|iration|ires)?\b(?! ?(?:erience|ect))|valid (?:thru|until)|\bmm ?\/ ?yy/],
  ["cardName", /(?:name (?:on|of) (?:the )?card|card ?holder|(?:card|cc) name)/],
  ["iban", /\biban\b/],
  ["email", /\be ?mail\b|courriel|correo/],
  ["password", /pass ?(?:word|code|wd)|\bpwd\b|passwort|mot de passe|contrasena|\bsenha\b|wachtwoord/],
  ["dialCode", /(?:country|dial(?:ing)?|phone|calling) (?:country )?(?:code|prefix)|\bisd\b/],
  ["phone", /phone|mobile|\btel\b|\bcell\b|whats ?app|\bfax\b|telefon|handynummer|telefono|\bcelular\b|contact (?:number|no)\b/],
  ["username", /user ?(?:name|id)|\blogin\b|nick ?name|screen name|\bhandle\b|benutzername|usuario/],
  ["birthDay", /(?:birth|dob)\w* day\b|day of (?:your )?birth/],
  ["birthMonth", /(?:birth|dob)\w* month|month of (?:your )?birth/],
  ["birthYear", /(?:birth|dob)\w* year|year of (?:your )?birth/],
  ["birthDate", /birth|\bdob\b|\bbday\b|geburtsdatum|naissance|nacimiento|nascita|geboortedatum/],
  ["company", /company|organi[sz]ation|business(?: name)?\b|employer|\bfirma\b|entreprise|empresa|azienda|bedrijf/],
  ["jobTitle", /job|occupation|profession|position|designation|\brole\b|\bberuf\b/],
  ["department", /department|\bdept\b/],
  ["firstName", /first ?name|given ?name|fore ?name|\bfname\b|\bvorname\b|prenom|\bnombre\b|voornaam/],
  ["middleName", /middle ?(?:name|initial)|\bmname\b/],
  ["lastName", /last ?name|sur ?name|family ?name|\blname\b|nachname|nom de famille|apellido|cognome|achternaam|sobrenome/],
  ["website", /web ?site|\burl\b|home ?page|\blink\b|\bdomain\b|portfolio/],
  ["address2", /address ?(?:line ?)?2|line 2|apartment|\bapt\b|\bsuite\b|\bunit\b|\bflat\b|floor/],
  ["zip", /\bzip|post(?:al)? ?code|\bplz\b|postleitzahl|code postal|codigo postal|\bcap\b|\bcep\b|\bpin ?code\b|postcode/],
  ["city", /\bcity\b|\btown\b|\bstadt\b|\bville\b|ciudad|\bcidade\b|\bcitta\b|\bwoonplaats\b|suburb|\bort\b/],
  ["state", /\bstate\b|province|\bregion\b|county|bundesland|provincia|\bestado\b|emirate/],
  ["country", /country|nationality|\bland\b|\bpays\b|\bpais\b|\bpaese\b/],
  ["street", /address|street|\bstrasse\b|\brue\b|direccion|indirizzo|endereco|\badres\b|house (?:number|no)/],
  ["title", /salutation|honorific|\bname title\b|\bprefix\b|\banrede\b/],
  ["gender", /gender|\bsex\b|geschlecht|\bgenre\b|\bgenero\b/],
  ["fullName", /full ?name|your name|contact (?:name|person)|recipient|^name\b|\bnom\b|\bnaam\b/],
  ["product", /product|item name/],
  ["age", /\bage\b|how old/],
  ["price", /price|amount|\bcost\b|budget|salary|\btotal\b|income|revenue|\brate\b/],
  ["number", /quantity|\bqty\b|how many|number of|\bcount\b|\bguests\b|\badults\b|\bchildren\b|weight|height|\bsize\b/],
  ["endDate", /(?:end|return|to|until|check ?out|departure|due) date|\bcheck ?out\b|deadline/],
  ["date", /\bdate\b|\bdatum\b|\bfecha\b|check ?in\b|arrival/],
  ["time", /\btime\b|\buhrzeit\b/],
  ["color", /colou?r/],
  ["paragraph", /message|comment|description|\bbio\b|about|notes?\b|feedback|details|review|cover letter|nachricht|mensaje/],
  ["subject", /subject|\btopic\b|headline|\btitle\b|\bbetreff\b/],
  ["fullName", /\bname$/],
];

const INPUT_TYPES = {
  email: "email", tel: "phone", url: "website", password: "password", number: "number", range: "number",
  date: "date", time: "time", "datetime-local": "date", month: "date", week: "date", color: "color",
};

// "billingFirst_name2" -> "billing first name 2"
export function simplify(text) {
  return plain(text || "").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/([a-zA-Z])(\d)/g, "$1 $2")
    .toLowerCase().replace(/[^\p{L}\p{N}/]+/gu, " ").trim();
}

export function guessType(field) {
  const auto = (field.autocomplete || "").toLowerCase().split(/\s+/).pop();
  if (AUTOCOMPLETE[auto]) return AUTOCOMPLETE[auto];
  if (field.type === "email" || field.type === "password") return field.type;
  const isNumber = field.type === "number" || field.type === "range";
  const isDate = /^(date|datetime-local|month|week)$/.test(field.type);
  for (const text of [field.label, field.name, field.idName, field.placeholder]) {
    const simple = simplify(text);
    if (!simple) continue;
    const found = GUESSES.find(([, pattern]) => pattern.test(simple))?.[0];
    if (!found) continue;
    if (field.type === "tel" && !/^(card|zip|phone|ignore|dialCode)/.test(found)) continue;
    if (isDate && !/date|cardExpiry/i.test(found)) continue;
    if (isNumber && /^(fullName|paragraph|subject|date|endDate|email)$/.test(found)) continue;
    return found;
  }
  if (INPUT_TYPES[field.type]) return INPUT_TYPES[field.type];
  if (field.type === "textarea" || field.kind === "editable") return "paragraph";
  return "words";
}

const norm = (text) => simplify(text).replace(/ /g, "");
const PLACEHOLDER = /^\W*$|^\W*(?:please |-- ?)?(?:select|choose|pick|none|bitte|seleccion|choisi)/i;
const MONTHS = "January February March April May June July August September October November December".split(" ");

function wantedOptions(type, person) {
  const month = (m) => [m, String(+m), MONTHS[m - 1], MONTHS[m - 1].slice(0, 3)];
  const birth = person.birthDate.split("-");
  switch (type) {
    case "country": return countryNames(person);
    case "state": return [person.state, person.stateCode];
    case "dialCode": return [`${person.country} (${dialCode(person)})`, dialCode(person), person.countryCode, person.country];
    case "gender": return [person.gender, person.gender[0], person.gender === "Male" ? "Man" : "Woman"];
    case "title": return [person.title, `${person.title}.`];
    case "cardMonth": return month(person.cardMonth);
    case "birthMonth": return month(birth[1]);
    case "cardYear": return [person.cardYear, person.cardYear.slice(2)];
    case "birthYear": return [birth[0]];
    case "birthDay": return [birth[2], String(+birth[2])];
    default: return TYPES[type] ? [TYPES[type][1](person)] : [];
  }
}

// Index of the option to choose, or -1.
export function chooseOption(options, type, person, wantedText) {
  const usable = options.map((o, index) => ({ ...o, index })).filter((o) => !o.disabled && !(PLACEHOLDER.test(o.text) || (o.value === "" && options.length > 1)));
  if (!usable.length) return -1;
  const wanted = wantedText !== undefined ? [wantedText] : wantedOptions(type, person);
  for (const want of wanted) {
    const w = norm(want);
    // "+1" and "1" are different things in a list of phone codes.
    const hit = usable.find((o) => o.text.trim() === want || o.value === want) || (w && usable.find((o) => norm(o.text) === w || norm(o.value) === w));
    if (hit) return hit.index;
  }
  const partial = wanted.map(norm).filter((w) => w.length > 3).map((w) => usable.find((o) => norm(o.text).includes(w))).find(Boolean);
  if (partial) return partial.index;
  if (wantedText !== undefined) return -1;
  // An "Other" answer usually opens one more required field.
  const usual = usable.filter((o) => !/^(other|andere|autre|otro)\b/i.test(o.text.trim()));
  return pick(usual.length ? usual : usable).index;
}

const clampDate = (iso, min, max) => (min && iso < min ? min : max && iso > max ? max : iso);

function numberFor(field, raw) {
  const min = field.min !== "" && isFinite(field.min) ? Number(field.min) : null;
  const max = field.max !== "" && isFinite(field.max) ? Number(field.max) : null;
  const step = Number(field.step) > 0 ? Number(field.step) : 1;
  let n = Number(raw);
  if (!isFinite(n) || (min !== null && n < min) || (max !== null && n > max)) {
    const low = min ?? (max !== null ? Math.min(1, max) : 1);
    n = low + Math.random() * ((max ?? low + 100 * step) - low);
  }
  if (field.step !== "any") {
    const base = min ?? 0;
    n = base + Math.round((n - base) / step) * step;
    if (max !== null && n > max) n -= step;
    if (min !== null && n < min) n = min;
  }
  const decimals = Math.min(10, Math.max(...[step, min ?? 0].map((x) => (String(x).split(".")[1] || "").length), 0));
  return field.step === "any" ? String(+n.toFixed(2)) : n.toFixed(decimals);
}

function weekOf(iso) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7)); // the week's Thursday
  const week = Math.ceil(((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

// Turns a type's plain value into one this field accepts.
function fit(field, type, person) {
  const birth = person.birthDate.split("-");
  let value = { birthYear: birth[0], birthMonth: birth[1], birthDay: birth[2] }[type] ?? TYPES[type][1](person);
  const isDateType = /^(date|endDate|pastDate|birthDate)$/.test(type);

  if (/^(date|datetime-local|month|week)$/.test(field.type)) {
    const iso = clampDate(isDateType ? value : isoDate(new Date()), field.min?.slice(0, 10), field.max?.slice(0, 10));
    if (field.type === "date") return iso;
    if (field.type === "month") return clampDate(iso.slice(0, 7), field.min, field.max);
    if (field.type === "week") return clampDate(weekOf(iso), field.min, field.max);
    return clampDate(`${iso}T${TYPES.time[1]()}`, field.min, field.max);
  }
  if (field.type === "time") return clampDate(type === "time" ? value : TYPES.time[1](), field.min, field.max);
  if (field.type === "color") return `#${random(0, 0xffffff).toString(16).padStart(6, "0")}`;
  if (field.type === "number" || field.type === "range") return numberFor(field, type === "phone" ? phoneDigits(person) : value);

  if (isDateType) {
    const format = /(?:dd|mm|yyyy)[ ./-]+(?:dd|mm|yyyy)[ ./-]+(?:dd|mm|yyyy|yy)/i.exec(field.placeholder || "")?.[0];
    value = formatDate(value, format || COUNTRIES[person.countryCode].date);
  }
  if (type === "cardExpiry" && /yyyy/i.test(field.placeholder || "")) value = `${person.cardMonth}/${person.cardYear}`;
  if ((type === "cardYear") && field.maxLength === 2) value = value.slice(2);
  if (type === "state" && field.maxLength > 0 && field.maxLength <= 3) value = person.stateCode;
  if (type === "phone" && /^\s*\+/.test(field.placeholder || "")) value = intlPhone(person);

  const max = field.maxLength > 0 ? field.maxLength : Infinity;
  const min = Math.min(field.minLength > 0 ? field.minLength : 0, 20000);
  if (type === "password" && (value.length > max || value.length < min)) value = makePassword(Math.min(max, Math.max(min, 12)));
  if (type === "phone" && value.length > max) value = phoneDigits(person).slice(0, max);
  if (value.length > max) value = cutText(value, max);
  if (value.length < min) value = /^(words|sentence|paragraph|subject)$/.test(type) ? makeText(min, max) : value.padEnd(min, "x");

  if (field.pattern) {
    try {
      const test = new RegExp(`^(?:${field.pattern})$`, "u");
      if (!test.test(value)) {
        const others = type === "phone" ? [phoneDigits(person), intlPhone(person), intlPhone(person).slice(1)] : [value.replace(/[^\p{L}\p{N}]/gu, ""), plain(value).toLowerCase()];
        value = others.find((o) => o.length <= max && test.test(o)) ?? fromPattern(field.pattern) ?? value;
      }
    } catch (err) {
      // the page's pattern is invalid, so the browser ignores it too
    }
  }
  return value;
}

const describe = (field) => simplify([field.label, field.name, field.idName, field.placeholder].filter(Boolean).join(" "));

// The rule for a field: one saved for this exact field first, then the
// first general rule whose text appears in the field's name or label.
export function ruleFor(field, host, rules) {
  const exact = rules.find((r) => r.key && r.site === host && r.key === field.key);
  if (exact) return exact;
  const text = describe(field);
  return rules.find((r) => !r.key && (!r.site || host === r.site || host.endsWith(`.${r.site}`)) && simplify(r.match) && text.includes(simplify(r.match)));
}

export function typeOf(field, host, rules) {
  const rule = ruleFor(field, host, rules);
  return rule ? rule.use : guessType(field);
}

function csvValue(field, type, row) {
  if (!row) return undefined;
  const names = [field.name, field.idName, field.label, field.placeholder, type, TYPES[type]?.[0]].filter(Boolean).map(norm);
  const column = Object.keys(row).find((c) => norm(c) && names.includes(norm(c)));
  return column && row[column];
}

// context: { person, settings, rules, host, row, onlyEmpty, direct, use }
// direct: the user pointed at these fields, so nothing is held back.
// use: { type } or { tricky } to force one kind of value.
// Returns { plan: [{ id, … }], skipped: [{ id, reason }] }.
export function planFields(fields, context) {
  const { person, settings = {}, rules = [], host = "", row, onlyEmpty, direct, use } = context;
  const plan = [];
  const skipped = [];

  for (const field of fields) {
    const skip = (reason) => skipped.push({ id: field.id, label: field.label || field.name, reason });
    const rule = use ? null : ruleFor(field, host, rules);
    const type = use?.type || rule?.use || guessType(field);
    if (!direct) {
      if (type === "ignore") { skip(rule ? "your rule" : "code or captcha"); continue; }
      if (field.kind === "search") { skip("search box"); continue; }
      if (onlyEmpty && !field.empty) { skip("already filled"); continue; }
      // Never write over a document in a page editor unless pointed at.
      if (field.kind === "editable" && !field.empty) { skip("already has text"); continue; }
    }

    const real = TYPES[type] || /^birth/.test(type) ? type : "words";
    const own = use?.tricky ? TRICKY[use.tricky][1]() : rule?.use === "custom" ? fillTemplate(rule.value, person, row) : use ? undefined : csvValue(field, type, row);

    switch (field.kind) {
      case "checkbox": {
        const must = field.required || /agree|accept|terms|consent|privacy|policy/.test(describe(field));
        const said = own === undefined ? null : !/^(0|no|false|off|)$/i.test(own.trim());
        plan.push({ id: field.id, checked: said ?? (must || direct || Math.random() < 0.5) });
        break;
      }
      case "radio":
      case "select":
      case "combo": {
        if (field.kind === "combo" && !field.options.length) {
          plan.push({ id: field.id, wanted: own !== undefined ? [own] : wantedOptions(real, person), text: field.typed ? own ?? fit(field, real, person) : "" });
          break;
        }
        const index = chooseOption(field.options, real, person, own);
        if (index < 0) skip(own !== undefined ? "no matching choice" : "no choices yet");
        else plan.push({ id: field.id, indexes: [index] });
        break;
      }
      case "file":
        if (settings.files === false && !direct) skip("file upload");
        else plan.push({ id: field.id, file: field.accept });
        break;
      default:
        plan.push({ id: field.id, value: own ?? fit(field, real, person) });
    }
  }
  return { plan, skipped };
}
