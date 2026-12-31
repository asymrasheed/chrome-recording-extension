// Turns the SEO report into a PDF.

import { SECTIONS } from "./seo-analyze.js";
import { openPdf } from "./pdf.js";

const MAX_ITEMS = 50;
const MAX_ROWS = 100;
const COLORS = { fail: "#d92d3a", warn: "#b7791f", pass: "#1f8a5b", info: "#5a67d8", muted: "#666a78" };
const LABELS = { fail: "To fix", warn: "To improve", pass: "Passed", info: "Info" };

export async function createPdf(report, keyword, date) {
  const { write, need, heading, finish, space, margin } = openPdf();
  await write("On-Page SEO report", { size: 20, bold: true, gap: 4 });
  await write(report.title || "(no title)", { size: 12, bold: true });
  await write(report.url, { color: COLORS.muted });
  await write(date, { color: COLORS.muted, gap: 10 });
  const scoreColor = report.score >= 80 ? COLORS.pass : report.score >= 50 ? COLORS.warn : COLORS.fail;
  await write(`${report.score} / 100`, { size: 28, bold: true, color: scoreColor });
  await write(`${report.counts.fail} to fix, ${report.counts.warn} to improve, ${report.counts.pass} passed`);
  await write("The score is this tool's own guide, not a Google score.", { size: 9, color: COLORS.muted, gap: 4 });
  if (keyword) await write(`Target keyword: ${keyword}`);
  if (!report.indexable) await write("This page can't appear in Google search. Fix this first.", { bold: true, color: COLORS.fail });
  space(6);

  const order = ["fail", "warn", "info", "pass"];
  for (const section of SECTIONS) {
    const checks = report.checks.filter((c) => c.section === section).sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
    if (!checks.length) continue;
    await heading(section);

    for (const check of checks) {
      await need(32);
      await write(`${LABELS[check.status]}: ${check.title}`, { bold: true, color: COLORS[check.status] });
      await write(check.detail, { gap: 1 });
      const items = check.items || [];
      const small = { size: 8.5, color: COLORS.muted, x: margin + 12, max: 240 };
      for (const item of items.slice(0, MAX_ITEMS)) await write(`• ${item.text}${item.note ? ` (${item.note})` : ""}`, small);
      if (items.length > MAX_ITEMS) await write(`…and ${items.length - MAX_ITEMS} more`, small);
      if (check.table) {
        const { columns, rows } = check.table;
        await write(columns.join("  |  "), { ...small, bold: true });
        for (const row of rows.slice(0, MAX_ROWS)) await write(row.cells.map((c) => c.text ?? c).join("  |  "), small);
        if (rows.length > MAX_ROWS) await write(`…and ${rows.length - MAX_ROWS} more. Download the CSV for the full list.`, small);
      }
      space(6);
    }
  }
  return finish();
}
