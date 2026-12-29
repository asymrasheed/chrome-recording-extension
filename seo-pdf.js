// Turns the SEO report into a PDF. Pages are drawn on a canvas and stored as
// images, so every language prints correctly without bundling fonts.

import { SECTIONS } from "./seo-analyze.js";

const PAGE = { width: 595, height: 842, margin: 44 }; // A4, in points
const SCALE = 2;
const MAX_ITEMS = 50;
const MAX_ROWS = 100;
const FONT = '"Segoe UI", Roboto, Arial, sans-serif';
const COLORS = { fail: "#d92d3a", warn: "#b7791f", pass: "#1f8a5b", info: "#5a67d8", text: "#1d1f27", muted: "#666a78", line: "#d9dbe3" };
const LABELS = { fail: "To fix", warn: "To improve", pass: "Passed", info: "Info" };

export async function createPdf(report, keyword, date) {
  const canvas = document.createElement("canvas");
  canvas.width = PAGE.width * SCALE;
  canvas.height = PAGE.height * SCALE;
  const ctx = canvas.getContext("2d");
  const right = PAGE.width - PAGE.margin;
  const bottom = PAGE.height - PAGE.margin;
  const pages = [];
  let y = 0;

  function startPage() {
    ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, PAGE.width, PAGE.height);
    ctx.textBaseline = "top";
    y = PAGE.margin;
  }

  async function finishPage() {
    ctx.font = `8px ${FONT}`;
    ctx.fillStyle = COLORS.muted;
    ctx.fillText(`Page ${pages.length + 1}`, PAGE.margin, PAGE.height - 28);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    if (!blob) throw new Error("A page could not be drawn.");
    pages.push(new Uint8Array(await blob.arrayBuffer()));
  }

  async function need(height) {
    if (y + height <= bottom) return;
    await finishPage();
    startPage();
  }

  // Splits text into lines that fit, breaking inside long words and addresses.
  function wrap(text, width) {
    const lines = [];
    let line = "";
    for (const word of String(text).replace(/\s+/g, " ").trim().split(" ")) {
      const joined = line ? `${line} ${word}` : word;
      if (ctx.measureText(joined).width <= width) {
        line = joined;
        continue;
      }
      if (line) lines.push(line);
      line = "";
      for (const char of word) {
        if (line && ctx.measureText(line + char).width > width) {
          lines.push(line);
          line = "";
        }
        line += char;
      }
    }
    if (line) lines.push(line);
    return lines;
  }

  async function write(text, { size = 10, bold = false, color = COLORS.text, x = PAGE.margin, gap = 0, max = 600 } = {}) {
    const font = `${bold ? "600 " : ""}${size}px ${FONT}`;
    const chars = [...String(text)];
    const shown = chars.length > max ? `${chars.slice(0, max).join("")}…` : text;
    ctx.font = font;
    for (const line of wrap(shown, right - x)) {
      await need(size * 1.45);
      ctx.font = font; // a new page resets it
      ctx.fillStyle = color;
      ctx.fillText(line, x, y);
      y += size * 1.45;
    }
    y += gap;
  }

  startPage();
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
  y += 6;

  const order = ["fail", "warn", "info", "pass"];
  for (const section of SECTIONS) {
    const checks = report.checks.filter((c) => c.section === section).sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
    if (!checks.length) continue;
    await need(70); // keep a heading with its first check
    y += 8;
    await write(section, { size: 14, bold: true, gap: 2 });
    ctx.fillStyle = COLORS.line;
    ctx.fillRect(PAGE.margin, y, right - PAGE.margin, 1);
    y += 7;

    for (const check of checks) {
      await need(32);
      await write(`${LABELS[check.status]}: ${check.title}`, { bold: true, color: COLORS[check.status] });
      await write(check.detail, { gap: 1 });
      const items = check.items || [];
      const small = { size: 8.5, color: COLORS.muted, x: PAGE.margin + 12, max: 240 };
      for (const item of items.slice(0, MAX_ITEMS)) await write(`• ${item.text}${item.note ? ` (${item.note})` : ""}`, small);
      if (items.length > MAX_ITEMS) await write(`…and ${items.length - MAX_ITEMS} more`, small);
      if (check.table) {
        const { columns, rows } = check.table;
        await write(columns.join("  |  "), { ...small, bold: true });
        for (const row of rows.slice(0, MAX_ROWS)) await write(row.cells.map((c) => c.text ?? c).join("  |  "), small);
        if (rows.length > MAX_ROWS) await write(`…and ${rows.length - MAX_ROWS} more. Download the CSV for the full list.`, small);
      }
      y += 6;
    }
  }
  await finishPage();
  return buildPdf(pages, canvas.width, canvas.height);
}

// The smallest valid PDF that shows one JPEG per page.
function buildPdf(images, width, height) {
  const encoder = new TextEncoder();
  const parts = [];
  const offsets = [];
  let length = 0;
  const push = (part) => {
    const bytes = typeof part === "string" ? encoder.encode(part) : part;
    parts.push(bytes);
    length += bytes.length;
  };
  const object = (id, ...body) => {
    offsets[id] = length;
    push(`${id} 0 obj\n`);
    body.forEach(push);
    push("\nendobj\n");
  };

  push("%PDF-1.4\n");
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])); // marks the file as binary
  const pageId = (i) => 3 + i * 3;
  object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  object(2, `<< /Type /Pages /Count ${images.length} /Kids [${images.map((_, i) => `${pageId(i)} 0 R`).join(" ")}] >>`);
  images.forEach((image, i) => {
    const id = pageId(i);
    const draw = `q ${PAGE.width} 0 0 ${PAGE.height} 0 0 cm /Im Do Q`;
    object(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] /Resources << /XObject << /Im ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`);
    object(id + 1, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
    object(
      id + 2,
      `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.length} >>\nstream\n`,
      image,
      "\nendstream"
    );
  });
  const start = length;
  push(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (let id = 1; id < offsets.length; id++) push(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
  push(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  return new Blob(parts, { type: "application/pdf" });
}
