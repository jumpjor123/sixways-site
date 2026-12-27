// Local tests for the tester intake Worker.
// Runs handler.js in plain node against a real SQLite database (via
// the D1 adapter) with siteverify stubbed: token "good-token" passes,
// anything else fails — the same contract Cloudflare's published
// test keys implement. Run: npm test
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createTestDb } from "./d1-adapter.mjs";
import { handleRequest } from "../src/handler.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const schema = readFileSync(join(root, "schema.sql"), "utf8");
const pageHtml = readFileSync(join(root, "src/page.html"), "utf8");

const QUEUE_SECRET = "queue-secret-for-tests";
const env = {
  DB: createTestDb(schema),
  TURNSTILE_SECRET_KEY: "test-secret",
  QUEUE_SECRET,
  TURNSTILE_SITE_KEY: "test-site-key",
};

// --- stub fetch: siteverify only; anything else is a test bug ---
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input.url;
  if (url.includes("challenges.cloudflare.com/turnstile/v0/siteverify")) {
    const body = init && init.body ? new URLSearchParams(init.body) : null;
    const token = body ? body.get("response") : null;
    return Response.json(
      token === "good-token"
        ? { success: true, hostname: "example.com" }
        : { success: false, "error-codes": ["invalid-input-response"] }
    );
  }
  if (url.includes("/test/qr-optin.png")) {
    return new Response("ORIGIN-ASSET", { status: 200 });
  }
  throw new Error(`unexpected fetch in tests: ${url}`);
};

// --- tiny assertion harness ---
let passed = 0;
const failures = [];
function check(name, cond, detail = "") {
  if (cond) {
    passed++;
    console.log(`  ok  ${name}`);
  } else {
    failures.push(name);
    console.log(`FAIL  ${name} ${detail}`);
  }
}

function signupReq(payload, headers = {}) {
  return new Request("https://sixways.app/api/tester/signup", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(payload),
  });
}
function apiReq(path, { method = "GET", body, auth } = {}) {
  return new Request(`https://sixways.app${path}`, {
    method,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(auth ? { authorization: `Bearer ${auth}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}
const bearer = { authorization: `Bearer ${QUEUE_SECRET}` };

// === 1. valid submission ===
console.log("valid submission");
{
  const res = await handleRequest(
    signupReq({
      email: "New.Tester@Example.com",
      platform: "Android",
      name: "New Tester",
      country: "Canada",
      turnstile_token: "good-token",
    }),
    env,
    pageHtml
  );
  const body = await res.json();
  check("valid submission returns 200", res.status === 200, `got ${res.status}`);
  check("valid submission status received", body.status === "received");
  check("valid submission is not flagged duplicate", !body.already_registered);
  const row = await env.DB.prepare(
    "SELECT * FROM signups WHERE email_key = ?"
  )
    .bind("new.tester@example.com")
    .first();
  check("row stored under normalized key", !!row);
  check("row platform lowercased", row && row.platform === "android");
  check("row status received", row && row.status === "received");
  check("row source form / not test", row && row.source === "form" && row.is_test === 0);
}

// === 2. duplicate submission ===
console.log("duplicate submission");
{
  const before = await env.DB.prepare(
    "SELECT created_at FROM signups WHERE email_key = ?"
  )
    .bind("new.tester@example.com")
    .first();
  const res = await handleRequest(
    signupReq({
      email: "new.tester@example.COM",
      platform: "iphone",
      turnstile_token: "good-token",
    }),
    env,
    pageHtml
  );
  const body = await res.json();
  check("duplicate returns 200", res.status === 200, `got ${res.status}`);
  check("duplicate returns same success", body.status === "received");
  check("duplicate flagged already_registered", body.already_registered === true);
  const all = await env.DB.prepare("SELECT * FROM signups").all();
  check("duplicate wrote no second row", all.results.length === 1);
  const after = await env.DB.prepare(
    "SELECT created_at, platform FROM signups WHERE email_key = ?"
  )
    .bind("new.tester@example.com")
    .first();
  check(
    "duplicate updated nothing",
    after.created_at === before.created_at && after.platform === "android"
  );
}

// === 3. bad Turnstile token ===
console.log("bad turnstile token");
{
  const res = await handleRequest(
    signupReq({
      email: "bot@example.com",
      platform: "android",
      turnstile_token: "bad-token",
    }),
    env,
    pageHtml
  );
  const body = await res.json();
  check("bad token returns 403", res.status === 403, `got ${res.status}`);
  check("bad token error key", body.error === "turnstile_failed");
  const row = await env.DB.prepare(
    "SELECT id FROM signups WHERE email_key = ?"
  )
    .bind("bot@example.com")
    .first();
  check("bad token wrote no row", row === null);
}

// === 4. bad email ===
console.log("bad email");
{
  for (const bad of ["not-an-email", "a@b", "x..y@example.com", "a@ex_ample.com"]) {
    const res = await handleRequest(
      signupReq({ email: bad, platform: "android", turnstile_token: "good-token" }),
      env,
      pageHtml
    );
    const body = await res.json();
    check(`bad email ${bad} returns 400 invalid_email`, res.status === 400 && body.error === "invalid_email", `got ${res.status} ${body.error}`);
  }
  const all = await env.DB.prepare("SELECT id FROM signups").all();
  check("bad emails wrote no rows", all.results.length === 1);
}

// === 5. status endpoint auth + counts ===
console.log("status endpoint");
{
  const noAuth = await handleRequest(apiReq("/api/tester/status"), env, pageHtml);
  check("status without bearer is 401", noAuth.status === 401);
  const res = await handleRequest(
    apiReq("/api/tester/status", { auth: QUEUE_SECRET }),
    env,
    pageHtml
  );
  const body = await res.json();
  check("status returns 200 with bearer", res.status === 200);
  check("status counts received=1", body.counts && body.counts.received === 1, JSON.stringify(body.counts));
  check("status gate target 12", body.gate && body.gate.target === 12 && body.gate.opted_in === 0);
  check("status test_rows=0", body.test_rows === 0);
}

// === 6. claim → advance flow ===
console.log("claim/advance flow");
{
  const claimRes = await handleRequest(
    apiReq("/api/tester/claim", { method: "POST", body: { worker: "test-finisher" }, auth: QUEUE_SECRET }),
    env,
    pageHtml
  );
  const claim = await claimRes.json();
  check("claim returns the received row", !!claim.row && claim.row.email === "New.Tester@Example.com");
  const id = claim.row.id;

  const claim2 = await (
    await handleRequest(
      apiReq("/api/tester/claim", { method: "POST", body: { worker: "other" }, auth: QUEUE_SECRET }),
      env,
      pageHtml
    )
  ).json();
  check("second claim finds nothing (lease held)", claim2.empty === true);

  const adv = (to, extra = {}) =>
    handleRequest(
      apiReq("/api/tester/advance", { method: "POST", body: { id, to, ...extra }, auth: QUEUE_SECRET }),
      env,
      pageHtml
    );
  let res = await adv("console_added");
  check("advance to console_added ok", res.status === 200, `got ${res.status}`);
  res = await adv("invited");
  check("invited without message_id is 400", res.status === 400);
  res = await adv("invited", { mailer_message_id: "msg-test-1" });
  const advBody = await res.json();
  check("advance to invited ok with message_id", res.status === 200 && advBody.row.status === "invited");
  check("invited_at stamped", !!advBody.row.invited_at);
  res = await adv("console_added");
  check("backwards transition is 409", res.status === 409);
  res = await adv("opted_in");
  check("advance to opted_in ok", res.status === 200);

  const status = await (
    await handleRequest(apiReq("/api/tester/status", { auth: QUEUE_SECRET }), env, pageHtml)
  ).json();
  check("gate opted_in=1 after flow", status.gate.opted_in === 1, JSON.stringify(status.gate));
}

// === 7. page serving + build output ===
console.log("page");
{
  check("built page contains the form", pageHtml.includes('id="signup-form"'));
  check(
    "built page preserves the Play opt-in link",
    pageHtml.includes("https://play.google.com/apps/testing/com.sixways.app")
  );
  check(
    // Cutover (2026-12-09): the Google signup form is off
    // the page entirely — replaces the staging-era check that
    // asserted the buttons were preserved.
    "built page has no Google signup-form link (cutover)",
    !pageHtml.includes("https://forms.gle/kE7ckusVPxKmTg7Z7")
  );
  check("built page has the site-key placeholder", pageHtml.includes("__TURNSTILE_SITE_KEY__"));
  check("built page has FR form strings", pageHtml.includes("inscris-toi ici") && pageHtml.includes("Adresse e-mail"));

  const redirect = await handleRequest(new Request("https://sixways.app/test"), env, pageHtml);
  check("GET /test redirects 301", redirect.status === 301);
  check("redirect target is /test/", (redirect.headers.get("location") || "").endsWith("/test/"));

  const res = await handleRequest(new Request("https://sixways.app/test/"), env, pageHtml);
  const html = await res.text();
  check("GET /test/ returns 200 html", res.status === 200 && (res.headers.get("content-type") || "").includes("text/html"));
  check("served page has the form", html.includes('id="signup-form"'));
  check("served page site key substituted", html.includes("test-site-key") && !html.includes("__TURNSTILE_SITE_KEY__"));

  const asset = await handleRequest(new Request("https://sixways.app/test/qr-optin.png"), env, pageHtml);
  check("page asset passes through to origin", (await asset.text()) === "ORIGIN-ASSET");
}

// === 8. bearer-planted test row ===
console.log("test row planting");
{
  const res = await handleRequest(
    signupReq(
      { email: "test-row@example.com", platform: "android", turnstile_token: "good-token", test: true },
      bearer
    ),
    env,
    pageHtml
  );
  check("authed test submission returns 200", res.status === 200, `got ${res.status}`);
  const row = await env.DB.prepare("SELECT * FROM signups WHERE email_key = ?")
    .bind("test-row@example.com")
    .first();
  check("test row flagged is_test=1 source=test", !!row && row.is_test === 1 && row.source === "test");
  const status = await (
    await handleRequest(apiReq("/api/tester/status", { auth: QUEUE_SECRET }), env, pageHtml)
  ).json();
  check("test row excluded from counts, counted separately", status.test_rows === 1 && status.counts.received === 0, JSON.stringify(status));

  // A public caller cannot plant a test row:
  const res2 = await handleRequest(
    signupReq({ email: "sneaky@example.com", platform: "android", turnstile_token: "good-token", test: true }),
    env,
    pageHtml
  );
  const row2 = await env.DB.prepare("SELECT * FROM signups WHERE email_key = ?")
    .bind("sneaky@example.com")
    .first();
  check("public test:true is ignored (is_test=0)", res2.status === 200 && !!row2 && row2.is_test === 0);
}

// === 9. language capture ===
console.log("language capture");
{
  async function rowFor(email){ return env.DB.prepare("SELECT * FROM signups WHERE email_key = ?").bind(email).first(); }
  let res = await handleRequest(signupReq({email:"fr.tester@example.com",platform:"android",lang:"fr",turnstile_token:"good-token"}),env,pageHtml);
  check("fr signup 200", res.status===200);
  check("fr stored", (await rowFor("fr.tester@example.com"))?.lang==="fr");
  res = await handleRequest(signupReq({email:"fr.tester@example.com",platform:"android",lang:"en",turnstile_token:"good-token"}),env,pageHtml);
  check("repeat in other language still success", res.status===200);
  check("first language capture stands", (await rowFor("fr.tester@example.com"))?.lang==="fr");
  await handleRequest(signupReq({email:"en.tester@example.com",platform:"android",lang:"EN",turnstile_token:"good-token"}),env,pageHtml);
  check("EN normalized to en", (await rowFor("en.tester@example.com"))?.lang==="en");
  await handleRequest(signupReq({email:"old.client@example.com",platform:"android",turnstile_token:"good-token"}),env,pageHtml);
  check("missing lang stays null (unknown)", (await rowFor("old.client@example.com"))?.lang===null);
  await handleRequest(signupReq({email:"bad.lang@example.com",platform:"android",lang:"de",turnstile_token:"good-token"}),env,pageHtml);
  check("unsupported lang stays null", (await rowFor("bad.lang@example.com"))?.lang===null);
  const list = await (await handleRequest(apiReq("/api/tester/list",{auth:QUEUE_SECRET}),env,pageHtml)).json();
  check("list exposes lang", list.signups.some(r=>r.email==="fr.tester@example.com" && r.lang==="fr"));
  check("page form sends lang", pageHtml.includes('lang: (window.lang === "fr" ? "fr" : "en")'));
}

// === 10. country/source no longer stored (2026-12-27) ===
console.log("country/source ignored");
{
  async function rowFor(email){ return env.DB.prepare("SELECT * FROM signups WHERE email_key = ?").bind(email).first(); }
  let res = await handleRequest(signupReq({email:"src.reddit@example.com",platform:"android",country:"Canada",src:"reddit",turnstile_token:"good-token"}),env,pageHtml);
  check("old-client signup 200", res.status===200);
  check("country ignored", (await rowFor("src.reddit@example.com"))?.country===null);
  check("src ignored", (await rowFor("src.reddit@example.com"))?.src===null);
  await handleRequest(signupReq({email:"src.url@example.com",platform:"android",src:"https://reddit.com/r/x/comments/abc?u=someone",turnstile_token:"good-token"}),env,pageHtml);
  check("URL-shaped src still null", (await rowFor("src.url@example.com"))?.src===null);
  const list = await (await handleRequest(apiReq("/api/tester/list",{auth:QUEUE_SECRET}),env,pageHtml)).json();
  check("list does not expose new src", !list.signups.some(r=>r.email==="src.reddit@example.com" && r.src==="reddit"));
  check("page form does not send src", !pageHtml.includes("window.SixwaysSrc"));
  check("page form does not ask country", !pageHtml.includes("sf-country") && pageHtml.includes("formNameHint"));
}

globalThis.fetch = realFetch;
console.log(`\n${passed} checks passed, ${failures.length} failed`);
if (failures.length) {
  console.log("FAILURES:", failures.join("; "));
  process.exit(1);
}
console.log("ALL TESTS PASSED");
