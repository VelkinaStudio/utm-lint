import { test } from "node:test";
import assert from "node:assert/strict";
import { findDuplicates, findDuplicatesByDimension } from "../src/dedupe.js";
import { validateRules } from "../src/rules.js";
import { lintUrl } from "../src/lintUrl.js";
import { summarize, renderText, exitCodeFor } from "../src/report.js";

test("findDuplicates catches a case-only split (Facebook vs facebook)", () => {
  const groups = findDuplicates(["facebook", "Facebook", "facebook", "google"]);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].variants.sort(), ["Facebook", "facebook"]);
  // "facebook" appears twice, "Facebook" once -> canonical is the frequent one.
  assert.equal(groups[0].canonical, "facebook");
  assert.equal(groups[0].counts["facebook"], 2);
  assert.equal(groups[0].counts["Facebook"], 1);
});

test("findDuplicates catches a delimiter-only split (face-book vs facebook)", () => {
  const groups = findDuplicates(["facebook", "face-book", "face_book"]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].variants.length, 3);
});

test("findDuplicates returns nothing when every value is consistent", () => {
  const groups = findDuplicates(["facebook", "facebook", "google", "linkedin"]);
  assert.deepEqual(groups, []);
});

test("findDuplicates ignores empty and whitespace-only values", () => {
  const groups = findDuplicates(["facebook", "", "  ", "Facebook"]);
  // "  " normalizes to "" and is dropped; only the facebook split remains.
  assert.equal(groups.length, 1);
});

test("findDuplicates does NOT merge genuinely different sources", () => {
  const groups = findDuplicates(["facebook", "instagram", "linkedin"]);
  assert.deepEqual(groups, []);
});

test("findDuplicatesByDimension groups per dimension and omits clean dims", () => {
  const out = findDuplicatesByDimension({
    source: ["facebook", "Facebook"],
    medium: ["cpc", "cpc", "email"],
  });
  assert.ok(out.source, "source should have a collision");
  assert.equal(out.medium, undefined, "medium is clean and should be omitted");
});

test("output is deterministic across runs (sorted by canonical)", () => {
  const a = findDuplicates(["Beta", "beta", "Alpha", "alpha"]);
  const b = findDuplicates(["alpha", "Alpha", "beta", "Beta"]);
  assert.deepEqual(
    a.map((g) => g.canonical),
    b.map((g) => g.canonical)
  );
  assert.deepEqual(
    a.map((g) => g.canonical),
    ["alpha", "beta"]
  );
});

test("summarize + exitCodeFor: a duplicate group alone fails the run", () => {
  const rules = validateRules({});
  const cleanRow = lintUrl(
    "https://velkina.com/?utm_source=facebook&utm_medium=cpc&utm_campaign=acme_smb_q3",
    rules
  );
  const rows = [{ label: "row1", violations: cleanRow.violations, fixedUrl: null, fixedName: null }];
  const dupes = findDuplicatesByDimension({ source: ["facebook", "Facebook"], medium: [] });
  const summary = summarize(rows, dupes);
  assert.equal(summary.dupeGroups, 1);
  assert.equal(summary.ok, false);
  assert.equal(exitCodeFor(summary), 1);
});

test("renderText includes the GA4-split explanation and the canonical fix", () => {
  const dupes = findDuplicatesByDimension({ source: ["facebook", "Facebook"], medium: [] });
  const summary = summarize([], dupes);
  const text = renderText(summary, { color: false });
  assert.match(text, /split one source into many in GA4/);
  assert.match(text, /use "facebook"/);
  assert.match(text, /DUPLICATE/);
});

test("a fully clean run exits 0", () => {
  const summary = summarize(
    [{ label: "ok", violations: [], fixedUrl: null, fixedName: null }],
    {}
  );
  assert.equal(summary.ok, true);
  assert.equal(exitCodeFor(summary), 0);
});
