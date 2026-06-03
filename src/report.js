// report.js — turn lint results into human and machine output.
// Two output shapes: a colored text report for terminals, and a JSON object
// for CI pipelines that want to parse findings.

const COLORS = {
  reset: "\x1b[0m",
  red: "\x1b[31m",
  yellow: "\x1b[33m",
  green: "\x1b[32m",
  dim: "\x1b[2m",
  bold: "\x1b[1m",
  cyan: "\x1b[36m",
};

function paint(s, color, useColor) {
  return useColor ? `${COLORS[color]}${s}${COLORS.reset}` : s;
}

/**
 * @typedef {Object} RowResult
 * @property {string} label   row identifier (line number, name, or URL)
 * @property {import("./lintUrl.js").Violation[]} violations
 * @property {string|null} [fixedUrl]
 * @property {string|null} [fixedName]
 */

/**
 * Build the aggregate result object that both renderers consume.
 * @param {RowResult[]} rows
 * @param {Record<string, ReturnType<import("./dedupe.js").findDuplicates>>} dupes
 */
export function summarize(rows, dupes = {}) {
  const byCode = {};
  let totalViolations = 0;
  let rowsWithErrors = 0;

  for (const row of rows) {
    if (row.violations.length > 0) rowsWithErrors++;
    for (const v of row.violations) {
      byCode[v.code] = (byCode[v.code] ?? 0) + 1;
      totalViolations++;
    }
  }

  let dupeGroups = 0;
  for (const groups of Object.values(dupes)) dupeGroups += groups.length;

  const ok = totalViolations === 0 && dupeGroups === 0;
  return { ok, rows, dupes, byCode, totalViolations, rowsWithErrors, dupeGroups };
}

/** Render a colored text report. Returns the string (caller decides where to
 * write it) so it stays testable. */
export function renderText(summary, opts = {}) {
  const useColor = opts.color ?? false;
  const lines = [];

  lines.push(paint("utm-lint report", "bold", useColor));
  lines.push("");

  // Per-row findings.
  for (const row of summary.rows) {
    if (row.violations.length === 0) {
      lines.push(`  ${paint("PASS", "green", useColor)}  ${row.label}`);
      continue;
    }
    lines.push(`  ${paint("FAIL", "red", useColor)}  ${row.label}`);
    for (const v of row.violations) {
      const fixHint = v.fix ? paint(`  -> fix: ${v.fix}`, "cyan", useColor) : "";
      lines.push(`        ${paint(v.code, "yellow", useColor)} ${v.param}: ${v.message}${fixHint}`);
    }
    const fixedUrl = row.fixedUrl;
    const fixedName = row.fixedName;
    if (fixedUrl) lines.push(`        ${paint("autofix url", "dim", useColor)}  ${fixedUrl}`);
    if (fixedName) lines.push(`        ${paint("autofix name", "dim", useColor)} ${fixedName}`);
  }

  // Dedupe groups (the GA4 source-splitting bug).
  const dupeDims = Object.keys(summary.dupes);
  if (dupeDims.length > 0) {
    lines.push("");
    lines.push(paint("near-duplicate values (these split one source into many in GA4):", "bold", useColor));
    for (const dim of dupeDims) {
      for (const group of summary.dupes[dim]) {
        const variants = group.variants
          .map((v) => `"${v}"(${group.counts[v]})`)
          .join(" / ");
        lines.push(
          `  ${paint("DUPLICATE", "yellow", useColor)} ${dim}: ${variants}  ${paint(`-> use "${group.canonical}"`, "cyan", useColor)}`
        );
      }
    }
  }

  // Summary block.
  lines.push("");
  lines.push(paint("summary", "bold", useColor));
  const codes = Object.keys(summary.byCode).sort();
  if (codes.length === 0 && summary.dupeGroups === 0) {
    lines.push(`  ${paint("no violations", "green", useColor)}`);
  } else {
    for (const code of codes) {
      lines.push(`  ${code.padEnd(16)} ${summary.byCode[code]}`);
    }
    if (summary.dupeGroups > 0) {
      lines.push(`  ${"DUPLICATE".padEnd(16)} ${summary.dupeGroups}`);
    }
  }
  lines.push("");
  const verdict = summary.ok
    ? paint("PASS — 0 violations", "green", useColor)
    : paint(
        `FAIL — ${summary.totalViolations} violation(s) across ${summary.rowsWithErrors} row(s), ${summary.dupeGroups} duplicate group(s)`,
        "red",
        useColor
      );
  lines.push(verdict);

  return lines.join("\n");
}

/** Render a JSON-serializable object for CI consumption. */
export function renderJson(summary) {
  return {
    ok: summary.ok,
    totalViolations: summary.totalViolations,
    rowsWithErrors: summary.rowsWithErrors,
    dupeGroups: summary.dupeGroups,
    byCode: summary.byCode,
    rows: summary.rows.map((r) => ({
      label: r.label,
      violations: r.violations,
      fixedUrl: r.fixedUrl ?? null,
      fixedName: r.fixedName ?? null,
    })),
    dupes: summary.dupes,
  };
}

/** Exit code convention: 0 when clean, 1 when any violation or duplicate. */
export function exitCodeFor(summary) {
  return summary.ok ? 0 : 1;
}
