// Turns the keyword report into a PDF.

import { openPdf } from "./pdf.js";
import { PLACES } from "./keywords-analyze.js";

const MAX_ROWS = 60; // per phrase length; the CSV has them all

export async function createKeywordPdf(report, targets, compared, date) {
  const { write, heading, finish, muted } = openPdf();
  const small = { size: 9, x: 56 };
  const places = (k) => k.places.map((id) => PLACES.find(([p]) => p === id)[2]).join(", ");
  const line = (k) => `${k.text}: ${k.count === 1 ? "once" : `${k.count} times`}, ${k.density.toFixed(2)}%${k.places.length ? ` (${places(k)})` : ""}`;

  await write("Keyword report", { size: 20, bold: true, gap: 4 });
  await write(report.title || "(no title)", { size: 12, bold: true });
  await write(report.url, { color: muted });
  await write(date, { color: muted, gap: 8 });
  const t = report.totals;
  await write(`${t.words.toLocaleString()} words, ${t.unique.toLocaleString()} different ones, ${t.sentences.toLocaleString()} sentences. Language: ${report.lang || "unknown"}.`);
  await write("Density is the number of times divided by all words. Google has no ideal density.", { size: 9, color: muted });

  const section = async (title, lines) => {
    if (!lines.length) return;
    await heading(title);
    for (const text of lines) await write(text, small);
  };
  await section("Main topics", report.topics.map((k, i) => `${i + 1}. ${line(k)}`));
  await section("My keywords", targets.map((k) => (k.count ? line(k) : `${k.text}: not in the text`)));
  for (let n = 1; n <= 4; n++) {
    const rows = report.keywords.filter((k) => k.length === n);
    const more = rows.length > MAX_ROWS ? [`…and ${rows.length - MAX_ROWS} more. Download the CSV for the full list.`] : [];
    await section(`Phrases of ${n} word${n > 1 ? "s" : ""}`, [...rows.slice(0, MAX_ROWS).map(line), ...more]);
  }
  if (compared) await section("Only on the other page", [compared.url, ...compared.rows.filter((r) => r.group === "there").slice(0, MAX_ROWS).map((r) => `${r.text}: ${r.there} times`)]);
  await section("Questions", report.questions.map((q) => q.text));
  await section("Names and brands", report.names.slice(0, MAX_ROWS).map((n) => `${n.text}${n.count ? `: ${n.count}` : ""}`));
  return finish();
}
