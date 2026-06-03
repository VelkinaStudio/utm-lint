// parseCsv.js — a small, correct CSV parser. Zero dependencies on purpose:
// pulling in csv-parse just to read an ad-export is the kind of dependency
// creep this tool exists to avoid.
//
// Handles the parts of RFC 4180 that real ad-platform exports actually use:
//   - quoted fields:        "Brand, Inc."
//   - escaped quotes:       "She said ""hi"""
//   - embedded commas and newlines inside quotes
//   - both \n and \r\n line endings
//   - a trailing newline at end of file
// It does NOT try to be a streaming parser; ad exports comfortably fit in
// memory and the simplicity is worth more than the throughput here.

/**
 * Parse CSV text into an array of row arrays (each row is an array of string
 * cells). The header row, if any, is just the first array — splitting header
 * from body is the caller's job.
 *
 * @param {string} text
 * @param {{delimiter?: string}} [opts] field delimiter (default ",")
 * @returns {string[][]}
 */
export function parseCsv(text, opts = {}) {
  const delim = opts.delimiter ?? ",";
  if (delim.length !== 1) throw new Error("CSV delimiter must be a single character");

  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  let sawAnyChar = false; // distinguishes a trailing newline from a real empty last row

  for (let i = 0; i < text.length; i++) {
    const c = text[i];

    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"'; // escaped quote
          i++;
        } else {
          inQuotes = false; // closing quote
        }
      } else {
        field += c;
      }
      continue;
    }

    if (c === '"') {
      inQuotes = true;
      sawAnyChar = true;
      continue;
    }
    if (c === delim) {
      row.push(field);
      field = "";
      sawAnyChar = true;
      continue;
    }
    if (c === "\n" || c === "\r") {
      // Normalize \r\n to a single line break; swallow a lone \r too.
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      sawAnyChar = false;
      continue;
    }
    field += c;
    sawAnyChar = true;
  }

  // Flush the final field/row only if the file did not end on a clean newline.
  if (sawAnyChar || field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  if (inQuotes) {
    throw new Error("CSV ended inside a quoted field (unterminated quote)");
  }

  return rows;
}

/**
 * Parse CSV into objects keyed by header. Trims the header names but not the
 * cell values (a leading space in a value is a real lint finding, not noise).
 *
 * @param {string} text
 * @param {{delimiter?: string}} [opts]
 * @returns {{ headers: string[], records: Record<string,string>[] }}
 */
export function parseCsvRecords(text, opts = {}) {
  const rows = parseCsv(text, opts);
  if (rows.length === 0) return { headers: [], records: [] };

  const headers = rows[0].map((h) => h.trim());
  const records = [];
  for (let r = 1; r < rows.length; r++) {
    const cells = rows[r];
    // Skip fully-blank trailing lines.
    if (cells.length === 1 && cells[0] === "") continue;
    const rec = {};
    for (let c = 0; c < headers.length; c++) {
      rec[headers[c]] = cells[c] ?? "";
    }
    rec.__line = r + 1; // 1-based line number in the source file, for reporting
    records.push(rec);
  }
  return { headers, records };
}
