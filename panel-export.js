// Shared by the side panels: copying text and saving files.

export async function copyText(button, text) {
  const label = button.textContent;
  button.disabled = true;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = "Copied!";
  } catch (err) {
    button.textContent = "Copy failed";
  }
  setTimeout(() => {
    button.textContent = label;
    button.disabled = false;
  }, 1600);
}

export function saveFile(blob, filename) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

// rows: arrays of text, the first being the column names.
export function csvBlob(rows) {
  // A leading = + - or @ would run as a formula in a spreadsheet.
  const quote = (cell) => `"${String(cell).replace(/^(?=[=+\-@\t\r])/, "'").replace(/"/g, '""')}"`;
  return new Blob([`\uFEFF${rows.map((cells) => cells.map(quote).join(",")).join("\r\n")}`], { type: "text/csv" });
}
