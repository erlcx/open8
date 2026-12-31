export type CsvCell = string | number;

/** Rows as a CSV file's text, with the line endings and quotes spreadsheets expect. */
export function toCsv(rows: CsvCell[][]): string {
  return rows.map((row) => `${row.map(cell).join(",")}\r\n`).join("");
}

function cell(value: CsvCell): string {
  if (typeof value === "number") return String(value);
  // Spreadsheets run text that starts like a formula, and people choose their own names.
  const text = /^\s*[=+\-@]|^[\t\r\n]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** Save a CSV file on the reader's device. */
export function downloadCsv(fileName: string, rows: CsvCell[][]): void {
  // Excel only reads accents correctly when the file starts with a byte order mark.
  const url = URL.createObjectURL(new Blob(["\uFEFF", toCsv(rows)], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
