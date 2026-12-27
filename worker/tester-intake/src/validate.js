// Sixways tester intake — validation + identity normalization.
// The email rules and the identity contract deliberately mirror the
// mailer (~/workspace/sixways-mailer-2026-12-09/src/handler.js) so a
// tester is the same identity in the queue, the console list, the
// ledger and the mailer's dedupe store.

// Same expression as the mailer's EMAIL_RE (post-review tightening):
// no leading/trailing/consecutive local-part dots, hyphen-safe domain
// labels, TLD of at least two letters.
export const EMAIL_RE =
  /^(?!\.)(?!.*\.\.)[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+(?<!\.)@(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/;

export const PLATFORMS = ["android", "iphone", "both"];
export const LANGS = ["en", "fr"];

// Coarse source bucket (2026-12-19). The page derives one of these
// eight words on-device (assets/count.js, from a ?src= tag or the
// referrer's hostname, which it then discards) and sends only the
// word. The Worker accepts nothing else: an unlisted value becomes
// null, meaning "unknown", so no client can smuggle a URL, a
// campaign string or anything identifying into this column.
export const SRC_BUCKETS = ["reddit", "youtube", "instagram", "x",
  "search", "direct", "share", "other"];

export function cleanSrc(value) {
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  return SRC_BUCKETS.includes(v) ? v : null;
}

// The page sends its current UI language ("en"/"fr"). Anything else —
// missing (old clients), malformed, or a language we don't send mail
// in — becomes null, meaning "unknown", never a guessed language.
// The sending lanes default null to English.
export function cleanLang(value) {
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  return LANGS.includes(v) ? v : null;
}

export function isValidEmail(email) {
  return (
    typeof email === "string" &&
    email.length >= 3 &&
    email.length <= 254 &&
    EMAIL_RE.test(email)
  );
}

// Identity key: NFC-normalize and lowercase the WHOLE address — the
// mailer's dedupe-key contract (every major mailbox provider treats
// local parts case-insensitively in practice, and this pipeline's
// priority is never processing/emailing the same tester twice).
export function emailKeyFor(email) {
  return String(email).normalize("NFC").toLowerCase();
}

// Free-text field guard: bounded length, no CR/LF, and no template
// braces (the mailer review's {{…}} smuggling lesson).
export function cleanOptionalText(value, maxLen) {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") return undefined; // invalid marker
  const v = value.trim();
  if (v === "") return null;
  if (v.length > maxLen || /[\r\n]/.test(v) || v.includes("{{") || v.includes("}}")) {
    return undefined;
  }
  return v;
}
