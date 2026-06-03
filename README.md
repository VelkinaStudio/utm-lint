# utm-lint

A linter for ad campaign names and tracking URLs. It catches the casing and
delimiter mismatches that quietly split one traffic source into five inside
GA4 — `Facebook` and `facebook` becoming two rows, `CPC` and `cpc` becoming two
mediums, a campaign name that stopped matching your naming convention three
quarters ago.

If you run ad-ops for clients, you cannot eyeball thousands of exported rows.
This is a CI-style check you point at the export: it passes or it fails, it
tells you which row and why, and it suggests the fix.

Zero runtime dependencies. CSV parsing is hand-rolled. Node 20+.

## Why this exists

GA4's Traffic Acquisition report is case-sensitive. The moment one person tags
a link `utm_source=Facebook` and another tags it `utm_source=facebook`, your
"Facebook" traffic is two line items that never add up. Spaces and en-dashes in
values break grouping the same way. `utm_medium` drifts between `cpc`, `CPC`,
and `paid` until nobody trusts the channel report.

utm-lint enforces one house convention defined in a JSON file, then checks every
URL and every structured campaign name against it. The same rules file also
drives the builder, so the links you generate pass the checks you run.

## What it checks

- **Casing** — values must match the configured case (lowercase by default).
- **Delimiter** — spaces and hyphens inside a value are flagged and normalized
  to your delimiter (underscore by default).
- **Allowed sets** — `utm_source` / `utm_medium` values outside your approved
  list are rejected.
- **Name template** — campaign names are parsed against a template like
  `{product}_{audience}_{quarter}`; wrong segment count (arity) and unknown
  token values are flagged.
- **Near-duplicates** — the GA4 source-splitting bug. Values that differ only by
  case or delimiter (`Facebook` / `facebook` / `face-book`) are grouped and you
  get a single recommended spelling.
- **Required params and length bounds.**

It emits a per-row report, a summary by violation class, an autofix suggestion,
and exits non-zero when anything fails — so it drops straight into CI.

## Install

Run it without installing:

```bash
npx utm-lint lint campaigns.csv
```

Or install globally:

```bash
npm install -g utm-lint
utm-lint --help
```

Or add it to a project and call it from a CI step:

```bash
npm install --save-dev utm-lint
```

## Usage

### Lint a CSV export

Point it at an export with a `campaign` column (structured names) and/or a `url`
column (tracking URLs):

```bash
utm-lint lint examples/campaigns.csv --rules utm.rules.example.json
```

Real output against the bundled example (which contains deliberate mistakes so
you can see what catches look like):

```
utm-lint report

  PASS  line 2: acme_smb_q3
  FAIL  line 3: acme_enterprise_q3
        CASING utm_source: utm_source="Facebook" is not lowercase  -> fix: facebook
        autofix url  https://velkina.com/lp?utm_source=facebook&utm_medium=paid_social&utm_campaign=acme_enterprise_q3
  FAIL  line 4: acme_smb_q4
        CASING utm_medium: utm_medium="CPC" is not lowercase  -> fix: cpc
        autofix url  https://velkina.com/lp?utm_source=linkedin&utm_medium=cpc&utm_campaign=acme_smb_q4
  FAIL  line 5: black-friday-blowout
        DELIMITER utm_campaign: utm_campaign="black-friday-blowout" contains spaces or hyphens; use "_" as the delimiter  -> fix: black_friday_blowout
        ARITY (name): name "black-friday-blowout" has 1 segment(s) split by "_", but template {product}_{audience}_{quarter} expects 3 (product, audience, quarter)
        autofix url  https://velkina.com/lp?utm_source=newsletter&utm_medium=email&utm_campaign=black_friday_blowout
  PASS  line 6: beta_devs_q2
  FAIL  line 7: acme_smb_q5
        UNKNOWN_TOKEN quarter: segment {quarter}="q5" is not in the allowed set [q1, q2, q3, q4]
  FAIL  line 8: referral_partners_q1
        NOT_ALLOWED utm_medium: utm_medium="video" is not in the allowed medium set [cpc, paid_social, email, organic_social, display, affiliate]

near-duplicate values (these split one source into many in GA4):
  DUPLICATE source: "facebook"(1) / "Facebook"(1)  -> use "facebook"
  DUPLICATE medium: "CPC"(1) / "cpc"(1)  -> use "cpc"

summary
  ARITY            1
  CASING           2
  DELIMITER        1
  NOT_ALLOWED      1
  UNKNOWN_TOKEN    1
  DUPLICATE        2

FAIL — 6 violation(s) across 5 row(s), 2 duplicate group(s)
```

Exit code is `1`. In CI, the step fails. If every row is clean, the exit code is
`0` and the step passes.

### Lint URLs directly

```bash
utm-lint lint --url "https://x.com/?utm_source=Facebook&utm_medium=CPC&utm_campaign=foo"
```

```
  FAIL  https://x.com/?utm_source=Facebook&utm_medium=CPC&utm_campaign=foo
        CASING utm_source: utm_source="Facebook" is not lowercase  -> fix: facebook
        CASING utm_medium: utm_medium="CPC" is not lowercase  -> fix: cpc
        autofix url  https://x.com/?utm_source=facebook&utm_medium=cpc&utm_campaign=foo
```

### Build a compliant URL

The builder uses the same rules, so what it produces always passes the linter:

```bash
utm-lint build \
  --base https://velkina.com/lp \
  --source linkedin --medium paid_social --campaign acme_smb_q3 \
  --rules utm.rules.example.json
```

```
https://velkina.com/lp?utm_source=linkedin&utm_medium=paid_social&utm_campaign=acme_smb_q3
```

Pass messy values and it normalizes them to your convention before tagging:

```bash
utm-lint build --base https://velkina.com/lp \
  --source "LinkedIn" --medium "Paid-Social" --campaign "Acme SMB q3"
# -> https://velkina.com/lp?utm_source=linkedin&utm_medium=paid_social&utm_campaign=acme_smb_q3
```

Add `--raw` to tag verbatim and let the linter report what is wrong instead of
silently fixing it.

### JSON output

Add `--json` to any command for a machine-readable report you can parse in a
pipeline.

## The rules file

A rules file (`utm.rules.json` is picked up automatically; otherwise pass
`--rules`) defines your convention. See [`utm.rules.example.json`](utm.rules.example.json):

```json
{
  "delimiter": "_",
  "casing": "lower",
  "allowed": {
    "source": ["google", "facebook", "instagram", "linkedin", "newsletter", "tiktok"],
    "medium": ["cpc", "paid_social", "email", "organic_social", "display", "affiliate"]
  },
  "campaignTemplate": "{product}_{audience}_{quarter}",
  "segments": { "quarter": ["q1", "q2", "q3", "q4"] },
  "length": { "min": 2, "max": 60 },
  "required": ["utm_source", "utm_medium", "utm_campaign"]
}
```

Every field is optional — omit one and a sensible default applies. An empty
`allowed.source` array means "any value, as long as casing and delimiter are
correct."

## Use as a library

```js
import { lintUrl, validateRules } from "utm-lint";

const rules = validateRules({ allowed: { medium: ["cpc", "email"] } });
const result = lintUrl("https://x.com/?utm_source=Facebook&utm_medium=cpc&utm_campaign=q3", rules);

console.log(result.ok);          // false
console.log(result.violations);  // [{ code: "CASING", param: "utm_source", ... }]
console.log(result.fixedUrl);    // the same URL with utm_source=facebook
```

## Exit codes

| Code | Meaning |
| ---- | ------- |
| `0`  | clean — no violations or duplicates |
| `1`  | one or more violations or duplicate groups found |
| `2`  | usage or input error |

## Develop

```bash
npm test          # runs the node:test suite (no dev dependencies)
npm run lint:example
```

## License

MIT — see [LICENSE](LICENSE).

---

Built by Velkina — https://velkina.com
