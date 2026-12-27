// Sixways tester intake — request logic.
// Platform wrapper lives in index.js; the page HTML is passed in so
// this file stays testable in plain node (see test/run.mjs).
//
// Security shape (see DESIGN.md):
// - Public surface: the /test page and POST /api/tester/signup only.
// - Signup is fail-closed: honeypot → Turnstile siteverify → strict
//   validation → idempotent insert (ON CONFLICT DO NOTHING; a repeat
//   submission updates nothing and returns the same success).
// - Everything under /api/tester/ other than /signup requires the
//   QUEUE_SECRET bearer. The same bearer may plant flagged test rows
//   (body.test === true) — public callers can never set is_test.

import {
  PLATFORMS,
  isValidEmail,
  emailKeyFor,
  cleanOptionalText,
  cleanLang,
} from "./validate.js";

const CLAIM_LEASE_MS = 30 * 60 * 1000; // a claim older than this is stale
const GATE_TARGET = 12; // production gate: 12 opted-in testers
const TRANSITIONS = {
  received: ["console_added", "closed"],
  console_added: ["invited", "closed"],
  invited: ["opted_in", "closed"],
  opted_in: [],
  closed: [],
};
const STAMP_COLUMN = {
  console_added: "console_added_at",
  invited: "invited_at",
  opted_in: "opted_in_at",
};

function json(status, obj) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function errorJson(status, error, extra = {}) {
  return json(status, { status: "error", error, ...extra });
}

// Constant-time string comparison (lengths leak, contents do not) —
// the mailer's helper, same discipline.
function secretMatches(provided, expected) {
  if (typeof provided !== "string" || typeof expected !== "string") return false;
  if (provided.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < provided.length; i++) {
    diff |= provided.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

function bearerOk(request, env) {
  const auth = request.headers.get("authorization") || "";
  const m = /^Bearer\s+(.+)$/i.exec(auth);
  if (!m) return false;
  return secretMatches(m[1], env.QUEUE_SECRET || "");
}

async function verifyTurnstile(env, token, remoteip) {
  // Fail closed: no secret configured means no intake at all.
  if (!env.TURNSTILE_SECRET_KEY) return false;
  try {
    const form = new URLSearchParams();
    form.set("secret", env.TURNSTILE_SECRET_KEY);
    form.set("response", token);
    if (remoteip) form.set("remoteip", remoteip);
    const res = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      { method: "POST", body: form }
    );
    const result = await res.json();
    if (!result || result.success !== true) return false;
    if (
      env.TURNSTILE_EXPECTED_HOSTNAME &&
      result.hostname &&
      result.hostname !== env.TURNSTILE_EXPECTED_HOSTNAME
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function handleSignup(request, env) {
  const raw = await request.text();
  if (raw.length > 8192) return errorJson(413, "body_too_large");
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return errorJson(400, "invalid_json");
  }
  if (!body || typeof body !== "object") return errorJson(400, "invalid_json");

  // Template-brace smuggling guard on every string field.
  for (const v of Object.values(body)) {
    if (typeof v === "string" && (v.includes("{{") || v.includes("}}"))) {
      return errorJson(400, "invalid_field");
    }
  }

  // Honeypot: a filled "website" field means a bot. Return the
  // success shape and write nothing.
  if (typeof body.website === "string" && body.website.trim() !== "") {
    return json(200, { status: "received" });
  }

  // Turnstile (fail closed) before any field is trusted.
  const token = body.turnstile_token;
  if (typeof token !== "string" || token === "" || token.length > 2048) {
    return errorJson(403, "turnstile_failed");
  }
  const remoteip = request.headers.get("cf-connecting-ip") || undefined;
  if (!(await verifyTurnstile(env, token, remoteip))) {
    return errorJson(403, "turnstile_failed");
  }

  const email = typeof body.email === "string" ? body.email.trim() : "";
  if (!isValidEmail(email)) return errorJson(400, "invalid_email");
  const platform =
    typeof body.platform === "string" ? body.platform.trim().toLowerCase() : "";
  if (!PLATFORMS.includes(platform)) return errorJson(400, "invalid_platform");
  const name = cleanOptionalText(body.name, 80);
  if (name === undefined) return errorJson(400, "invalid_name");
  // Country is no longer asked or stored (2026-12-27): ignore any
  // value an old client sends so the privacy copy stays true.
  const country = null;
  // Page language at signup. Null when missing/malformed — unknown,
  // not guessed. ON CONFLICT DO NOTHING below means the FIRST capture
  // stands: a repeat submission in the other language updates nothing,
  // same as every other field (maintainer can rule otherwise later).
  const lang = cleanLang(body.lang);
  // No per-person source word is attached to a signup
  // (2026-12-27): ignore any src an old client sends. Aggregate
  // counters still show which posts bring visitors.
  const src = null;

  // Only a bearer-authed caller may plant test rows or referral rows;
  // the public form always lands as source=form, is_test=0.
  const authed = bearerOk(request, env);
  const isTest = authed && body.test === true ? 1 : 0;
  const source = isTest ? "test" : authed && body.source === "referral" ? "referral" : "form";

  const now = new Date().toISOString();
  const emailKey = emailKeyFor(email);
  const inserted = await env.DB.prepare(
    `INSERT INTO signups
       (email, email_key, name, platform, country, lang, src, source, is_test, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'received', ?, ?)
     ON CONFLICT(email_key) DO NOTHING`
  )
    .bind(email, emailKey, name, platform, country, lang, src, source, isTest, now, now)
    .run();

  if (inserted.meta && inserted.meta.changes === 1) {
    return json(200, { status: "received" });
  }
  // Conflict: this identity is already in the queue. Nothing was
  // updated; return the same success (the page renders both alike).
  const existing = await env.DB.prepare(
    "SELECT id FROM signups WHERE email_key = ?"
  )
    .bind(emailKey)
    .first();
  if (!existing) return errorJson(500, "queue_error");
  return json(200, { status: "received", already_registered: true });
}

async function handleStatus(env) {
  const rows = await env.DB.prepare(
    "SELECT status, COUNT(*) AS n FROM signups WHERE is_test = 0 GROUP BY status"
  ).all();
  const counts = { received: 0, console_added: 0, invited: 0, opted_in: 0, closed: 0 };
  for (const r of rows.results || []) {
    if (r.status in counts) counts[r.status] = r.n;
  }
  const testRow = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM signups WHERE is_test = 1"
  ).first();
  const oldest = await env.DB.prepare(
    "SELECT MIN(created_at) AS oldest FROM signups WHERE status = 'received' AND is_test = 0"
  ).first();
  const oldestAgeS =
    oldest && oldest.oldest
      ? Math.max(0, Math.floor((Date.now() - Date.parse(oldest.oldest)) / 1000))
      : null;
  return json(200, {
    counts,
    gate: { opted_in: counts.opted_in, target: GATE_TARGET },
    test_rows: testRow ? testRow.n : 0,
    oldest_received_age_s: oldestAgeS,
  });
}

async function handleList(url, env) {
  const status = url.searchParams.get("status");
  if (status !== null && !(status in TRANSITIONS)) {
    return errorJson(400, "invalid_status");
  }
  const includeTest = url.searchParams.get("include_test") === "1";
  const rows = await env.DB.prepare(
    `SELECT id, email, name, platform, country, lang, src, source, is_test, status,
            created_at, console_added_at, invited_at, opted_in_at, mailer_message_id
       FROM signups
      WHERE (? IS NULL OR status = ?) AND (? = 1 OR is_test = 0)
      ORDER BY created_at ASC
      LIMIT 200`
  )
    .bind(status, status, includeTest ? 1 : 0)
    .all();
  return json(200, { signups: rows.results || [] });
}

async function handleClaim(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return errorJson(400, "invalid_json");
  }
  const worker = body?.worker;
  if (typeof worker !== "string" || worker === "" || worker.length > 64) {
    return errorJson(400, "invalid_worker");
  }
  const now = new Date();
  const nowIso = now.toISOString();
  const staleBefore = new Date(now.getTime() - CLAIM_LEASE_MS).toISOString();
  const candidate = await env.DB.prepare(
    `SELECT id FROM signups
      WHERE status = 'received' AND is_test = 0
        AND (claimed_at IS NULL OR claimed_at < ?)
      ORDER BY created_at ASC
      LIMIT 1`
  )
    .bind(staleBefore)
    .first();
  if (!candidate) return json(200, { empty: true });
  const claimed = await env.DB.prepare(
    `UPDATE signups SET claimed_by = ?, claimed_at = ?, updated_at = ?
      WHERE id = ? AND status = 'received'
        AND (claimed_at IS NULL OR claimed_at < ?)`
  )
    .bind(worker, nowIso, nowIso, candidate.id, staleBefore)
    .run();
  if (!claimed.meta || claimed.meta.changes !== 1) {
    return json(200, { empty: true, raced: true });
  }
  const row = await env.DB.prepare("SELECT * FROM signups WHERE id = ?")
    .bind(candidate.id)
    .first();
  return json(200, { row });
}

async function handleAdvance(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return errorJson(400, "invalid_json");
  }
  const id = body?.id;
  const to = body?.to;
  if (!Number.isInteger(id) || id <= 0) return errorJson(400, "invalid_id");
  if (typeof to !== "string" || !(to in TRANSITIONS)) {
    return errorJson(400, "invalid_to");
  }
  const note = cleanOptionalText(body?.note, 500);
  if (note === undefined) return errorJson(400, "invalid_note");
  const messageId = cleanOptionalText(body?.mailer_message_id, 200);
  if (messageId === undefined) return errorJson(400, "invalid_message_id");

  const row = await env.DB.prepare("SELECT * FROM signups WHERE id = ?")
    .bind(id)
    .first();
  if (!row) return errorJson(404, "not_found");
  if (!TRANSITIONS[row.status].includes(to)) {
    return errorJson(409, "invalid_transition", { from: row.status, to });
  }
  if (to === "invited" && !messageId && !row.mailer_message_id) {
    return errorJson(400, "message_id_required");
  }
  const nowIso = new Date().toISOString();
  const stamp = STAMP_COLUMN[to] ? nowIso : null;
  const updated = await env.DB.prepare(
    `UPDATE signups SET status = ?,
       console_added_at = CASE WHEN ? = 'console_added' THEN ? ELSE console_added_at END,
       invited_at       = CASE WHEN ? = 'invited'       THEN ? ELSE invited_at END,
       opted_in_at      = CASE WHEN ? = 'opted_in'      THEN ? ELSE opted_in_at END,
       mailer_message_id = COALESCE(?, mailer_message_id),
       notes = COALESCE(?, notes),
       claimed_by = NULL, claimed_at = NULL, updated_at = ?
     WHERE id = ? AND status = ?`
  )
    .bind(
      to,
      to, stamp,
      to, stamp,
      to, stamp,
      messageId,
      note,
      nowIso,
      id,
      row.status
    )
    .run();
  if (!updated.meta || updated.meta.changes !== 1) {
    return errorJson(409, "raced");
  }
  const after = await env.DB.prepare("SELECT * FROM signups WHERE id = ?")
    .bind(id)
    .first();
  return json(200, { row: after });
}

export async function handleRequest(request, env, pageHtml) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (path === "/api/tester/health") {
    return json(200, { ok: true });
  }

  // The page: GitHub Pages serves it at /test/ (trailing slash), and
  // its relative assets (../styles.css, qr-optin.png) only resolve
  // correctly from there — so /test redirects, exactly as today.
  if (path === "/test") {
    return Response.redirect(`${url.origin}/test/`, 301);
  }
  if (path === "/test/") {
    if (request.method !== "GET") return errorJson(405, "method_not_allowed");
    const html = pageHtml.replaceAll(
      "__TURNSTILE_SITE_KEY__",
      env.TURNSTILE_SITE_KEY || ""
    );
    return new Response(html, {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-cache",
      },
    });
  }
  // Anything else under /test/ is a page asset (qr-optin.png etc.):
  // pass it through to the GitHub Pages origin untouched.
  if (path.startsWith("/test/")) {
    return fetch(request);
  }

  if (path === "/api/tester/signup") {
    if (request.method !== "POST") return errorJson(405, "method_not_allowed");
    return handleSignup(request, env);
  }

  if (
    path === "/api/tester/status" ||
    path === "/api/tester/list" ||
    path === "/api/tester/claim" ||
    path === "/api/tester/advance"
  ) {
    if (!bearerOk(request, env)) return errorJson(401, "unauthorized");
    if (path === "/api/tester/status") {
      if (request.method !== "GET") return errorJson(405, "method_not_allowed");
      return handleStatus(env);
    }
    if (path === "/api/tester/list") {
      if (request.method !== "GET") return errorJson(405, "method_not_allowed");
      return handleList(url, env);
    }
    if (request.method !== "POST") return errorJson(405, "method_not_allowed");
    return path === "/api/tester/claim"
      ? handleClaim(request, env)
      : handleAdvance(request, env);
  }

  return errorJson(404, "not_found");
}
