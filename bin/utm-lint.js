#!/usr/bin/env node
// utm-lint CLI — lint exported campaign CSVs / URLs against a house naming
// convention, or build a compliant tagged URL from parts. Zero dependencies.

import { readFileSync, existsSync } from "node:fs";
import { loadRules, validateRules } from "../src/rules.js";
import { parseCsvRecords } from "../src/parseCsv.js";
import { lintUrl } from "../src/lintUrl.js";
import { lintName } from "../src/lintName.js";
import { findDuplicatesByDimension } from "../src/dedupe.js";
import { buildUrl } from "../src/build.js";
import { summarize, renderText, renderJson, exitCodeFor } from "../src/report.js";

const USAGE = `utm-lint — lint ad campaign names and tracking URLs

USAGE
  utm-lint lint <file.csv> [options]      lint a CSV export
  utm-lint lint --url <url> [--url ...]   lint one or more URLs directly
  utm-lint build [options]                build a compliant tagged URL
  utm-lint --help

LINT OPTIONS
  --rules <path>        rules file (default: utm.rules.json if present, else built-ins)
  --url <url>           a URL to lint (repeatable; bypasses CSV input)
  --url-col <name>      CSV column holding the tracking URL (default: url)
  --name-col <name>    CSV column holding the structured campaign name (default: campaign)
  --json                emit a JSON report instead of text
  --no-color            disable ANSI colors (auto-off when not a TTY)
  --no-dedupe           skip the near-duplicate (GA4 source-split) pass

BUILD OPTIONS
  --base <url>          base/landing URL (required)
  --source <v>          utm_source (required)
  --medium <v>          utm_medium (required)
  --campaign <v>        utm_campaign (required)
  --term <v>            utm_term (optional)
  --content <v>         utm_content (optional)
  --rules <path>        rules file used to validate the result
  --raw                 do NOT normalize values before tagging (lint them as-is)

EXIT CODES
  0  clean
  1  one or more violations or duplicate groups found
  2  usage / input error

EXAMPLES
  utm-lint lint examples/campaigns.csv --rules utm.rules.example.json
  utm-lint lint --url "https://x.com/?utm_source=Facebook&utm_medium=CPC&utm_campaign=x"
  utm-lint build --base https://velkina.com --source linkedin --medium paid_social --campaign acme_retargeting_q3
`;

function parseArgs(argv) {
  const args = { _: [], urls: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") {
      args.help = true;
    } else if (a === "--json") {
      args.json = true;
    } else if (a === "--no-color") {
      args.noColor = true;
    } else if (a === "--no-dedupe") {
      args.noDedupe = true;
    } else if (a === "--raw") {
      args.raw = true;
    } else if (a === "--url") {
      args.urls.push(argv[++i]);
    } else if (a.startsWith("--")) {
      const key = a.slice(2);
      args[key] = argv[++i];
    } else {
      args._.push(a);
    }
  }
  return args;
}

function fail(msg, code = 2) {
  process.stderr.write(`utm-lint: ${msg}\n`);
  process.exit(code);
}

function resolveRules(args) {
  if (args.rules) return loadRules(args.rules);
  if (existsSync("utm.rules.json")) return loadRules("utm.rules.json");
  return validateRules({}); // built-in defaults
}

function runLint(args) {
  const rules = resolveRules(args);
  const rows = [];
  const sourceValues = [];
  const mediumValues = [];

  if (args.urls.length > 0) {
    // Direct URL mode.
    for (const u of args.urls) {
      const res = lintUrl(u, rules);
      rows.push({ label: u, violations: res.violations, fixedUrl: res.fixedUrl, fixedName: null });
      try {
        const parsed = new URL(u);
        const s = parsed.searchParams.get("utm_source");
        const m = parsed.searchParams.get("utm_medium");
        if (s) sourceValues.push(s);
        if (m) mediumValues.push(m);
      } catch {
        /* BAD_URL already recorded */
      }
    }
  } else {
    // CSV mode.
    const file = args._[1];
    if (!file) fail("lint needs a CSV file path or one or more --url flags. See --help.");
    if (!existsSync(file)) fail(`file not found: ${file}`);
    const text = readFileSync(file, "utf8");
    const { headers, records } = parseCsvRecords(text);

    const urlCol = args["url-col"] || "url";
    const nameCol = args["name-col"] || "campaign";
    const hasUrl = headers.includes(urlCol);
    const hasName = headers.includes(nameCol);
    if (!hasUrl && !hasName) {
      fail(
        `CSV has neither a "${urlCol}" nor a "${nameCol}" column. ` +
          `Columns found: [${headers.join(", ")}]. Use --url-col / --name-col.`
      );
    }

    for (const rec of records) {
      const violations = [];
      let fixedUrl = null;
      let fixedName = null;

      if (hasUrl && rec[urlCol]) {
        const res = lintUrl(rec[urlCol], rules);
        violations.push(...res.violations);
        fixedUrl = res.fixedUrl;
        try {
          const parsed = new URL(rec[urlCol]);
          const s = parsed.searchParams.get("utm_source");
          const m = parsed.searchParams.get("utm_medium");
          if (s) sourceValues.push(s);
          if (m) mediumValues.push(m);
        } catch {
          /* BAD_URL recorded by lintUrl */
        }
      }

      if (hasName && rec[nameCol] != null) {
        const res = lintName(rec[nameCol], rules);
        violations.push(...res.violations);
        fixedName = res.fix;
      }

      const label = `line ${rec.__line}: ${rec[nameCol] ?? rec[urlCol] ?? ""}`.trim();
      rows.push({ label, violations, fixedUrl, fixedName });
    }
  }

  const dupes = args.noDedupe
    ? {}
    : findDuplicatesByDimension({ source: sourceValues, medium: mediumValues });

  const summary = summarize(rows, dupes);

  if (args.json) {
    process.stdout.write(JSON.stringify(renderJson(summary), null, 2) + "\n");
  } else {
    const useColor = !args.noColor && process.stdout.isTTY;
    process.stdout.write(renderText(summary, { color: useColor }) + "\n");
  }

  process.exit(exitCodeFor(summary));
}

function runBuild(args) {
  const rules = resolveRules(args);
  if (!args.base) fail("build needs --base <url>");
  if (!args.source) fail("build needs --source <v>");
  if (!args.medium) fail("build needs --medium <v>");
  if (!args.campaign) fail("build needs --campaign <v>");

  let result;
  try {
    result = buildUrl(
      {
        url: args.base,
        source: args.source,
        medium: args.medium,
        campaign: args.campaign,
        term: args.term,
        content: args.content,
      },
      rules,
      { normalize: !args.raw }
    );
  } catch (err) {
    fail(err.message);
  }

  if (args.json) {
    process.stdout.write(
      JSON.stringify({ url: result.url, ok: result.lint.ok, violations: result.lint.violations }, null, 2) + "\n"
    );
  } else {
    process.stdout.write(result.url + "\n");
    if (!result.lint.ok) {
      process.stderr.write("\nwarning: the built URL still violates the rules:\n");
      for (const v of result.lint.violations) {
        process.stderr.write(`  ${v.code} ${v.param}: ${v.message}\n`);
      }
    }
  }
  process.exit(result.lint.ok ? 0 : 1);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || args._.length === 0) {
    process.stdout.write(USAGE);
    process.exit(args.help ? 0 : 2);
  }
  const cmd = args._[0];
  try {
    if (cmd === "lint") return runLint(args);
    if (cmd === "build") return runBuild(args);
    fail(`unknown command "${cmd}". See --help.`);
  } catch (err) {
    fail(err.message);
  }
}

main();
