// lintName.js — validate a structured campaign name against the template.
// e.g. template "{product}_{audience}_{quarter}" with delimiter "_" expects a
// name like "acme_retargeting_q3". Flags wrong segment count (arity),
// per-segment allowed-value misses, casing, and length.

import { applyCasing, casingOk } from "./rules.js";

/**
 * Lint a structured campaign name.
 * @param {string} name
 * @param {import("./rules.js").DEFAULT_RULES} rules validated rules object
 * @returns {{ ok: boolean, name: string, violations: import("./lintUrl.js").Violation[], fix: string|null }}
 */
export function lintName(name, rules) {
  const violations = [];
  const tokens = rules._tokens; // parsed once in validateRules
  const expected = tokens.length;

  if (name === "" || name == null) {
    violations.push({
      code: "MISSING_NAME",
      param: "(name)",
      value: name ?? "",
      message: "campaign name is empty",
    });
    return { ok: false, name, violations, fix: null };
  }

  const segments = name.split(rules.delimiter);

  // 1. Arity — does the name have the right number of segments?
  if (segments.length !== expected) {
    violations.push({
      code: "ARITY",
      param: "(name)",
      value: name,
      message:
        `name "${name}" has ${segments.length} segment(s) split by "${rules.delimiter}", ` +
        `but template ${rules.campaignTemplate} expects ${expected} (${tokens.join(", ")})`,
    });
    // Arity is fatal for structured checks: without the right segment count we
    // cannot reliably map segments to tokens, so stop here.
    return { ok: false, name, violations, fix: null };
  }

  // 2. Per-segment: casing, allowed set, length. Build a fixed name alongside.
  const fixedSegments = [...segments];
  let changed = false;

  for (let i = 0; i < expected; i++) {
    const token = tokens[i];
    const seg = segments[i];

    if (seg === "") {
      violations.push({
        code: "EMPTY_SEGMENT",
        param: token,
        value: name,
        message: `segment {${token}} is empty in "${name}"`,
      });
      continue;
    }

    let fixedSeg = seg;

    if (!casingOk(seg, rules.casing)) {
      const cased = applyCasing(seg, rules.casing);
      violations.push({
        code: "CASING",
        param: token,
        value: seg,
        message: `segment {${token}}="${seg}" is not ${rules.casing}case`,
        fix: cased,
      });
      fixedSeg = cased;
    }

    const allowed = rules.segments[token];
    if (Array.isArray(allowed) && allowed.length > 0) {
      const canonical = applyCasing(fixedSeg, rules.casing);
      if (!allowed.includes(canonical)) {
        violations.push({
          code: "UNKNOWN_TOKEN",
          param: token,
          value: seg,
          message: `segment {${token}}="${seg}" is not in the allowed set [${allowed.join(", ")}]`,
        });
      }
    }

    if (fixedSeg !== seg) {
      fixedSegments[i] = fixedSeg;
      changed = true;
    }
  }

  // 3. Whole-name length bound.
  const max = rules.length.max;
  if (max > 0 && name.length > max) {
    violations.push({
      code: "LENGTH",
      param: "(name)",
      value: name,
      message: `name "${name}" exceeds the maximum length ${max}`,
    });
  }

  return {
    ok: violations.length === 0,
    name,
    violations,
    fix: changed ? fixedSegments.join(rules.delimiter) : null,
  };
}
