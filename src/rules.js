// rules.js — load, validate, and normalize a utm.rules.json file.
// Zero dependencies. The rules object is the single source of truth for both
// the linter and the builder, so generated URLs always pass the same checks.

import { readFileSync } from "node:fs";

/**
 * The shape of a rules file. All fields are optional in the JSON; missing
 * fields fall back to these defaults so a bare `{}` still lints something
 * sensible (lowercase, underscore-delimited, standard-ish mediums).
 */
export const DEFAULT_RULES = {
  // Delimiter that separates segments inside a structured campaign name.
  delimiter: "_",
  // Required casing for UTM parameter values and name segments.
  // One of: "lower", "upper", "any".
  casing: "lower",
  // Allowed value sets per UTM dimension. An empty array means "any value
  // allowed" (only casing/delimiter rules apply). Values are matched after
  // normalization, so list them in the canonical casing you want.
  allowed: {
    source: [],
    medium: ["cpc", "paid_social", "email", "organic_social", "display", "video", "affiliate", "referral"],
  },
  // Structured campaign-name template. Tokens in braces define the segments.
  // e.g. "{product}_{audience}_{quarter}" expects exactly 3 segments split
  // by the delimiter. Per-token allowed sets live under `segments`.
  campaignTemplate: "{product}_{audience}_{quarter}",
  // Optional allowed value sets per template token (canonical casing).
  segments: {
    quarter: ["q1", "q2", "q3", "q4"],
  },
  // Inclusive length bounds applied to each UTM value and to the whole
  // campaign name. 0 disables a bound.
  length: {
    min: 1,
    max: 80,
  },
  // Which UTM params must be present on every URL.
  required: ["utm_source", "utm_medium", "utm_campaign"],
};

const VALID_CASINGS = new Set(["lower", "upper", "any"]);

/** Deep-merge a partial rules object onto the defaults (one level deep for
 * the nested objects we care about: allowed, segments, length). */
export function withDefaults(partial = {}) {
  const r = { ...DEFAULT_RULES, ...partial };
  r.allowed = { ...DEFAULT_RULES.allowed, ...(partial.allowed || {}) };
  r.segments = { ...DEFAULT_RULES.segments, ...(partial.segments || {}) };
  r.length = { ...DEFAULT_RULES.length, ...(partial.length || {}) };
  r.required = partial.required || DEFAULT_RULES.required;
  return r;
}

/** Validate a rules object, throwing a clear Error on the first problem.
 * Returns the normalized rules (defaults applied) when valid. */
export function validateRules(partial) {
  const r = withDefaults(partial);

  if (typeof r.delimiter !== "string" || r.delimiter.length !== 1) {
    throw new Error(`rules.delimiter must be a single character, got ${JSON.stringify(r.delimiter)}`);
  }
  if (!VALID_CASINGS.has(r.casing)) {
    throw new Error(`rules.casing must be one of lower|upper|any, got ${JSON.stringify(r.casing)}`);
  }
  if (typeof r.campaignTemplate !== "string" || !r.campaignTemplate.includes("{")) {
    throw new Error(`rules.campaignTemplate must be a template string with {tokens}, got ${JSON.stringify(r.campaignTemplate)}`);
  }
  for (const [dim, set] of Object.entries(r.allowed)) {
    if (!Array.isArray(set)) throw new Error(`rules.allowed.${dim} must be an array`);
  }
  for (const [tok, set] of Object.entries(r.segments)) {
    if (!Array.isArray(set)) throw new Error(`rules.segments.${tok} must be an array`);
  }
  const { min, max } = r.length;
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max < 0) {
    throw new Error(`rules.length.min/max must be non-negative integers`);
  }
  if (max !== 0 && min > max) {
    throw new Error(`rules.length.min (${min}) cannot exceed rules.length.max (${max})`);
  }
  if (!Array.isArray(r.required)) throw new Error(`rules.required must be an array`);

  // Parse the template once so callers don't re-parse per row.
  r._tokens = parseTemplate(r.campaignTemplate, r.delimiter);
  return r;
}

/** Load and validate a rules file from disk. */
export function loadRules(path) {
  let raw;
  try {
    raw = readFileSync(path, "utf8");
  } catch (err) {
    throw new Error(`could not read rules file at ${path}: ${err.message}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`rules file ${path} is not valid JSON: ${err.message}`);
  }
  return validateRules(parsed);
}

/** Turn "{product}_{audience}_{quarter}" + delimiter "_" into
 * ["product","audience","quarter"]. Throws if the literal delimiters between
 * tokens do not match the configured delimiter (a misconfigured template). */
export function parseTemplate(template, delimiter) {
  const tokens = [];
  const tokenRe = /\{([a-zA-Z0-9]+)\}/g;
  let m;
  let lastEnd = 0;
  let first = true;
  while ((m = tokenRe.exec(template)) !== null) {
    const between = template.slice(lastEnd, m.index);
    if (!first && between !== delimiter) {
      throw new Error(
        `template "${template}" separates tokens with ${JSON.stringify(between)} but rules.delimiter is ${JSON.stringify(delimiter)}`
      );
    }
    tokens.push(m[1]);
    lastEnd = tokenRe.lastIndex;
    first = false;
  }
  if (tokens.length === 0) {
    throw new Error(`template "${template}" contains no {tokens}`);
  }
  return tokens;
}

/** Apply the configured casing to a value. "any" is a no-op. */
export function applyCasing(value, casing) {
  if (casing === "lower") return value.toLowerCase();
  if (casing === "upper") return value.toUpperCase();
  return value;
}

/** True when `value` already conforms to the configured casing. */
export function casingOk(value, casing) {
  return value === applyCasing(value, casing);
}

/** Normalize a value for case/delimiter-insensitive comparison (used by the
 * dedupe pass to spot "Facebook" vs "facebook" vs "face-book"). Collapses any
 * run of non-alphanumerics to nothing and lowercases. */
export function normalizeForDedupe(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}
