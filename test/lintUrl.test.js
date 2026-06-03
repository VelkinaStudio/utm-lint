import { test } from "node:test";
import assert from "node:assert/strict";
import { validateRules } from "../src/rules.js";
import { lintUrl } from "../src/lintUrl.js";
import { lintName } from "../src/lintName.js";
import { buildUrl } from "../src/build.js";
import { parseCsv, parseCsvRecords } from "../src/parseCsv.js";

const rules = validateRules({
  allowed: {
    source: ["facebook", "google", "linkedin"],
    medium: ["cpc", "paid_social", "email"],
  },
  segments: { quarter: ["q1", "q2", "q3", "q4"] },
  length: { min: 2, max: 60 },
});

function codes(violations) {
  return violations.map((v) => v.code).sort();
}

test("lintUrl passes a fully compliant URL", () => {
  const res = lintUrl(
    "https://velkina.com/?utm_source=facebook&utm_medium=paid_social&utm_campaign=acme_smb_q3",
    rules
  );
  assert.equal(res.ok, true);
  assert.deepEqual(res.violations, []);
  assert.equal(res.fixedUrl, null);
});

test("lintUrl flags uppercase utm_medium as CASING and suggests a fix", () => {
  const res = lintUrl(
    "https://velkina.com/?utm_source=facebook&utm_medium=CPC&utm_campaign=acme_smb_q3",
    rules
  );
  assert.equal(res.ok, false);
  const casing = res.violations.find((v) => v.code === "CASING" && v.param === "utm_medium");
  assert.ok(casing, "expected a CASING violation on utm_medium");
  assert.equal(casing.fix, "cpc");
  assert.match(res.fixedUrl, /utm_medium=cpc/);
});

test("lintUrl flags Title-cased source as CASING (the GA4 split cause)", () => {
  const res = lintUrl(
    "https://velkina.com/?utm_source=Facebook&utm_medium=cpc&utm_campaign=acme_smb_q3",
    rules
  );
  const casing = res.violations.find((v) => v.code === "CASING" && v.param === "utm_source");
  assert.ok(casing);
  assert.equal(casing.fix, "facebook");
});

test("lintUrl flags spaces/hyphens in a value as DELIMITER and normalizes", () => {
  const res = lintUrl(
    "https://velkina.com/?utm_source=facebook&utm_medium=paid_social&utm_campaign=black-friday-blowout",
    rules
  );
  const delim = res.violations.find((v) => v.code === "DELIMITER");
  assert.ok(delim, "expected a DELIMITER violation");
  assert.equal(delim.fix, "black_friday_blowout");
  assert.match(res.fixedUrl, /utm_campaign=black_friday_blowout/);
});

test("lintUrl flags a value outside the allowed set as NOT_ALLOWED", () => {
  const res = lintUrl(
    "https://velkina.com/?utm_source=facebook&utm_medium=video&utm_campaign=acme_smb_q3",
    rules
  );
  const notAllowed = res.violations.find((v) => v.code === "NOT_ALLOWED");
  assert.ok(notAllowed, "expected NOT_ALLOWED for medium=video");
  assert.equal(notAllowed.param, "utm_medium");
});

test("lintUrl flags missing required params", () => {
  const res = lintUrl("https://velkina.com/?utm_source=facebook", rules);
  const codeSet = codes(res.violations);
  assert.ok(codeSet.includes("MISSING_REQUIRED"));
  const missing = res.violations
    .filter((v) => v.code === "MISSING_REQUIRED")
    .map((v) => v.param)
    .sort();
  assert.deepEqual(missing, ["utm_campaign", "utm_medium"]);
});

test("lintUrl reports BAD_URL on garbage input", () => {
  const res = lintUrl("not a url at all", rules);
  assert.equal(res.ok, false);
  assert.equal(res.violations[0].code, "BAD_URL");
});

test("lintUrl stacks casing + delimiter fixes into one fixedUrl value", () => {
  const res = lintUrl(
    "https://velkina.com/?utm_source=facebook&utm_medium=paid_social&utm_campaign=Black-Friday",
    rules
  );
  // Black-Friday -> casing -> black-friday -> delimiter -> black_friday
  assert.match(res.fixedUrl, /utm_campaign=black_friday/);
});

test("lintName passes a compliant 3-segment name", () => {
  const res = lintName("acme_smb_q3", rules);
  assert.equal(res.ok, true);
  assert.equal(res.fix, null);
});

test("lintName flags wrong segment count as ARITY", () => {
  const res = lintName("black-friday-blowout", rules);
  assert.equal(res.ok, false);
  assert.equal(res.violations[0].code, "ARITY");
});

test("lintName flags an unknown token value (q5 not in quarter set)", () => {
  const res = lintName("acme_smb_q5", rules);
  const unknown = res.violations.find((v) => v.code === "UNKNOWN_TOKEN");
  assert.ok(unknown);
  assert.equal(unknown.param, "quarter");
});

test("lintName lowercases a Title-cased segment and offers a fix", () => {
  const res = lintName("Acme_SMB_q3", rules);
  const casing = res.violations.filter((v) => v.code === "CASING");
  assert.equal(casing.length, 2);
  assert.equal(res.fix, "acme_smb_q3");
});

test("buildUrl constructs a compliant URL that lints clean", () => {
  const { url, lint } = buildUrl(
    { url: "https://velkina.com/lp", source: "linkedin", medium: "paid_social", campaign: "acme_smb_q3" },
    rules
  );
  assert.equal(lint.ok, true);
  assert.match(url, /utm_source=linkedin/);
  assert.match(url, /utm_medium=paid_social/);
  assert.match(url, /utm_campaign=acme_smb_q3/);
});

test("buildUrl normalizes messy inputs by default", () => {
  const { url } = buildUrl(
    { url: "https://velkina.com/lp", source: "LinkedIn", medium: "Paid-Social", campaign: "Acme SMB q3" },
    rules
  );
  assert.match(url, /utm_source=linkedin/);
  assert.match(url, /utm_medium=paid_social/);
  assert.match(url, /utm_campaign=acme_smb_q3/);
});

test("buildUrl with --raw surfaces the raw problems instead of fixing them", () => {
  const { lint } = buildUrl(
    { url: "https://velkina.com/lp", source: "Facebook", medium: "CPC", campaign: "acme_smb_q3" },
    rules,
    { normalize: false }
  );
  assert.equal(lint.ok, false);
  assert.ok(lint.violations.some((v) => v.code === "CASING"));
});

test("buildUrl throws when a required part is missing", () => {
  assert.throws(
    () => buildUrl({ url: "https://velkina.com", source: "google", medium: "cpc" }, rules),
    /campaign is required/
  );
});

test("parseCsv handles quotes, embedded commas, and escaped quotes", () => {
  const rows = parseCsv('a,b,c\n"x,1","y""2",z\n');
  assert.deepEqual(rows, [
    ["a", "b", "c"],
    ["x,1", 'y"2', "z"],
  ]);
});

test("parseCsv handles embedded newlines inside quotes and CRLF endings", () => {
  const rows = parseCsv('h1,h2\r\n"line\none",v\r\n');
  assert.deepEqual(rows, [
    ["h1", "h2"],
    ["line\none", "v"],
  ]);
});

test("parseCsvRecords maps headers to objects and tracks line numbers", () => {
  const { headers, records } = parseCsvRecords("campaign,url\nacme_smb_q3,https://x.com\n");
  assert.deepEqual(headers, ["campaign", "url"]);
  assert.equal(records.length, 1);
  assert.equal(records[0].campaign, "acme_smb_q3");
  assert.equal(records[0].url, "https://x.com");
  assert.equal(records[0].__line, 2);
});
