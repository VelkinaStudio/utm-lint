// index.js — public library API. Import these to embed utm-lint in your own
// scripts (a CI step, a build hook) instead of shelling out to the CLI.
export { loadRules, validateRules, withDefaults, DEFAULT_RULES, parseTemplate, applyCasing, casingOk, normalizeForDedupe } from "./rules.js";
export { parseCsv, parseCsvRecords } from "./parseCsv.js";
export { lintUrl } from "./lintUrl.js";
export { lintName } from "./lintName.js";
export { findDuplicates, findDuplicatesByDimension } from "./dedupe.js";
export { buildUrl } from "./build.js";
export { summarize, renderText, renderJson, exitCodeFor } from "./report.js";
