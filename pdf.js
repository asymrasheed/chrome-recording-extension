// Draws a PDF, for the reports. Pages are drawn on a canvas and stored as
// images, so every language prints correctly without bundling fonts.

const PAGE = { width: 595, height: 842, margin: 44 }; // A4, in points
const SCALE = 2;
const FONT = '"Segoe UI", Roboto, Arial, sans-serif';
const TEXT = "#1d1f27";
const MUTED = "#666a78";
const LINE = "#d9dbe3";

export function openPdf() {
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
    ctx.fillStyle = MUTED;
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

  async function write(text, { size = 10, bold = false, color = TEXT, x = PAGE.margin, gap = 0, max = 600 } = {}) {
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

  // Starts a section, kept together with what follows it.
  async function heading(text) {
    await need(70);
    y += 8;
    await write(text, { size: 14, bold: true, gap: 2 });
    ctx.fillStyle = LINE;
    ctx.fillRect(PAGE.margin, y, right - PAGE.margin, 1);
    y += 7;
  }

  async function finish() {
    await finishPage();
    return buildPdf(pages, canvas.width, canvas.height);
  }

  startPage();
  return { write, need, heading, finish, space: (height) => (y += height), margin: PAGE.margin, muted: MUTED };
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
