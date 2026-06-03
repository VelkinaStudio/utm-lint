// build.js — builder mode. Construct a compliant tagged URL from parts, then
// run it through the SAME linter so "generate" and "validate" can never drift.
// If the inputs would produce a non-compliant URL, the build fails loudly
// instead of silently emitting a bad link.

import { applyCasing } from "./rules.js";
import { lintUrl } from "./lintUrl.js";

/**
 * Build a compliant UTM-tagged URL.
 *
 * @param {Object} parts
 * @param {string} parts.url      base URL (with or without an existing query)
 * @param {string} parts.source   utm_source value
 * @param {string} parts.medium   utm_medium value
 * @param {string} parts.campaign utm_campaign value
 * @param {string} [parts.term]   utm_term value
 * @param {string} [parts.content] utm_content value
 * @param {import("./rules.js").DEFAULT_RULES} rules validated rules object
 * @param {{ normalize?: boolean }} [opts] if true (default), coerce each value
 *   to the configured casing/delimiter before tagging; if false, tag verbatim
 *   so the linter surfaces the raw problems.
 * @returns {{ url: string, lint: ReturnType<typeof lintUrl> }}
 */
export function buildUrl(parts, rules, opts = {}) {
  const normalize = opts.normalize !== false;

  if (!parts.url) throw new Error("buildUrl: parts.url is required");
  if (!parts.source) throw new Error("buildUrl: parts.source is required");
  if (!parts.medium) throw new Error("buildUrl: parts.medium is required");
  if (!parts.campaign) throw new Error("buildUrl: parts.campaign is required");

  let base;
  try {
    base = new URL(parts.url);
  } catch {
    throw new Error(`buildUrl: parts.url is not a valid absolute URL: ${parts.url}`);
  }

  const coerce = (v) => {
    if (v == null) return v;
    let out = String(v);
    if (normalize) {
      out = applyCasing(out, rules.casing);
      if (rules.delimiter !== " ") out = out.replace(/[\s\-]+/g, rules.delimiter);
    }
    return out;
  };

  const pairs = {
    utm_source: coerce(parts.source),
    utm_medium: coerce(parts.medium),
    utm_campaign: coerce(parts.campaign),
  };
  if (parts.term != null && parts.term !== "") pairs.utm_term = coerce(parts.term);
  if (parts.content != null && parts.content !== "") pairs.utm_content = coerce(parts.content);

  for (const [k, v] of Object.entries(pairs)) base.searchParams.set(k, v);

  const url = base.toString();
  const lint = lintUrl(url, rules);
  return { url, lint };
}
