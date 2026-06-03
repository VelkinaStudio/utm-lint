// lintUrl.js — validate a single URL's UTM parameters against a rules object.
// Returns a list of structured violations plus an autofix suggestion: the
// same URL with values normalized to the configured casing/delimiter.

import { applyCasing, casingOk } from "./rules.js";

// Map a utm param name to the rules.allowed dimension that governs it.
const PARAM_TO_DIM = {
  utm_source: "source",
  utm_medium: "medium",
};

/**
 * @typedef {Object} Violation
 * @property {string} code      machine-readable class, e.g. "CASING"
 * @property {string} param     which field, e.g. "utm_source" or "(url)"
 * @property {string} value     the offending value
 * @property {string} message   human-readable explanation
 * @property {string} [fix]     suggested replacement value
 */

/**
 * Lint a single URL string.
 * @param {string} urlString
 * @param {import("./rules.js").DEFAULT_RULES} rules validated rules object
 * @returns {{ ok: boolean, url: string, violations: Violation[], fixedUrl: string|null }}
 */
export function lintUrl(urlString, rules) {
  const violations = [];

  let url;
  try {
    url = new URL(urlString);
  } catch {
    violations.push({
      code: "BAD_URL",
      param: "(url)",
      value: urlString,
      message: "not a parseable absolute URL",
    });
    return { ok: false, url: urlString, violations, fixedUrl: null };
  }

  const params = url.searchParams;

  // 1. Required params present and non-empty.
  for (const req of rules.required) {
    const v = params.get(req);
    if (v === null || v.trim() === "") {
      violations.push({
        code: "MISSING_REQUIRED",
        param: req,
        value: v ?? "",
        message: `required parameter ${req} is missing or empty`,
      });
    }
  }

  // We build the fixed URL alongside validation so the fix always reflects the
  // exact same rules that produced the findings.
  const fixedUrl = new URL(url.toString());
  let changed = false;

  for (const [key, rawValue] of params.entries()) {
    if (!key.startsWith("utm_")) continue;
    const value = rawValue;
    let fixed = value;

    // 2. Casing.
    if (value !== "" && !casingOk(value, rules.casing)) {
      const cased = applyCasing(value, rules.casing);
      violations.push({
        code: "CASING",
        param: key,
        value,
        message: `${key}="${value}" is not ${rules.casing}case`,
        fix: cased,
      });
      fixed = cased;
    }

    // 3. Delimiter inside the value. Spaces and hyphens are the usual culprits
    //    that break GA4 grouping; normalize them to the configured delimiter.
    if (/[\s\-]/.test(fixed) && rules.delimiter !== " ") {
      const normalized = fixed.replace(/[\s\-]+/g, rules.delimiter);
      if (normalized !== fixed) {
        violations.push({
          code: "DELIMITER",
          param: key,
          value,
          message: `${key}="${value}" contains spaces or hyphens; use "${rules.delimiter}" as the delimiter`,
          fix: normalized,
        });
        fixed = normalized;
      }
    }

    // 4. Allowed value set (source/medium).
    const dim = PARAM_TO_DIM[key];
    if (dim && rules.allowed[dim] && rules.allowed[dim].length > 0) {
      const canonical = applyCasing(fixed, rules.casing);
      if (!rules.allowed[dim].includes(canonical)) {
        violations.push({
          code: "NOT_ALLOWED",
          param: key,
          value,
          message: `${key}="${value}" is not in the allowed ${dim} set [${rules.allowed[dim].join(", ")}]`,
        });
      }
    }

    // 5. Length bounds.
    const { min, max } = rules.length;
    if (min > 0 && fixed.length < min) {
      violations.push({
        code: "LENGTH",
        param: key,
        value,
        message: `${key}="${value}" is shorter than the minimum length ${min}`,
      });
    }
    if (max > 0 && fixed.length > max) {
      violations.push({
        code: "LENGTH",
        param: key,
        value,
        message: `${key}="${value}" exceeds the maximum length ${max}`,
      });
    }

    if (fixed !== value) {
      fixedUrl.searchParams.set(key, fixed);
      changed = true;
    }
  }

  return {
    ok: violations.length === 0,
    url: urlString,
    violations,
    fixedUrl: changed ? fixedUrl.toString() : null,
  };
}
