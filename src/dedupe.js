// dedupe.js — the GA4 source-splitting detector.
//
// GA4 is case-sensitive: "Facebook", "facebook", and "face-book" become three
// distinct rows in the Traffic Acquisition report, splitting what is really
// one source. This pass groups values by their normalized form (lowercased,
// non-alphanumerics stripped) and flags any group that contains more than one
// distinct raw spelling.

import { normalizeForDedupe } from "./rules.js";

/**
 * Find near-duplicate values that differ only by case or delimiter.
 *
 * @param {string[]} values raw values for one dimension (e.g. every utm_source)
 * @returns {Array<{ canonical: string, variants: string[], counts: Record<string,number> }>}
 *   one entry per collision group (only groups with 2+ distinct spellings)
 */
export function findDuplicates(values) {
  /** @type {Map<string, Map<string, number>>} normalized -> (raw -> count) */
  const groups = new Map();

  for (const raw of values) {
    if (raw == null || raw === "") continue;
    const norm = normalizeForDedupe(raw);
    if (norm === "") continue;
    if (!groups.has(norm)) groups.set(norm, new Map());
    const variantCounts = groups.get(norm);
    variantCounts.set(raw, (variantCounts.get(raw) ?? 0) + 1);
  }

  const collisions = [];
  for (const [, variantCounts] of groups) {
    if (variantCounts.size < 2) continue; // only one spelling: no split
    const variants = [...variantCounts.keys()];
    const counts = {};
    for (const [raw, n] of variantCounts) counts[raw] = n;
    // Pick the suggested canonical spelling. Ranking, in order:
    //   1. highest frequency (the spelling people actually use most),
    //   2. an already-lowercased spelling (GA4-safe; this is the whole point
    //      of the tool, so a tie must NOT resolve to "Facebook"),
    //   3. lexicographic, for fully deterministic output.
    const isLower = (s) => s === s.toLowerCase();
    const canonical = [...variantCounts.entries()].sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      const al = isLower(a[0]) ? 0 : 1;
      const bl = isLower(b[0]) ? 0 : 1;
      if (al !== bl) return al - bl;
      return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;
    })[0][0];
    collisions.push({ canonical, variants, counts });
  }

  // Stable ordering for predictable reports/tests.
  collisions.sort((a, b) => (a.canonical < b.canonical ? -1 : a.canonical > b.canonical ? 1 : 0));
  return collisions;
}

/**
 * Run the dedupe pass across multiple dimensions at once.
 * @param {Record<string, string[]>} byDimension e.g. { source: [...], medium: [...] }
 * @returns {Record<string, ReturnType<typeof findDuplicates>>}
 */
export function findDuplicatesByDimension(byDimension) {
  const out = {};
  for (const [dim, values] of Object.entries(byDimension)) {
    const collisions = findDuplicates(values);
    if (collisions.length > 0) out[dim] = collisions;
  }
  return out;
}
