/**
 * Behavioural security tests: sends hostile requests to a RUNNING local server
 * and checks what it does, rather than what the source says.
 *
 *   node scripts/security-attack.mjs http://localhost:3200 --suite=prod
 *   node scripts/security-attack.mjs http://localhost:3100 --suite=payments
 *
 * prod      — against `next start` with SUPABASE_URL blank. It posts one test
 *             lead, which would otherwise land in the real database.
 * payments  — against `next dev` with SUPABASE_URL blank, so enrolments go to
 *             the .data/ JSON files. Forges and signs Stripe webhooks with
 *             STRIPE_WEBHOOK_SECRET from this process's environment, which must
 *             match the server's. Writes test rows: restore .data/ afterwards.
 *
 * Refuses any host that is not local.
 */
import Stripe from "stripe";

const BASE = process.argv[2] ?? "http://localhost:3100";
const SUITE = /--suite=(\w+)/.exec(process.argv.join(" "))?.[1] ?? "prod";
if (!["localhost", "127.0.0.1"].includes(new URL(BASE).hostname)) {
  console.error("Local servers only.");
  process.exit(1);
}

let passed = 0;
const failures = [];
function check(name, ok, detail = "") {
  if (ok) passed++;
  else failures.push(name);
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  -> ${detail}`}`);
}

let ipCounter = 0;
/** A fresh client address, so one test's rate limit cannot affect another. */
const freshIp = () => `198.51.100.${(ipCounter = (ipCounter % 250) + 1)}`;

const post = (path, body, headers = {}) =>
  fetch(BASE + path, {
    method: "POST",
    redirect: "manual",
    headers: {
      "content-type": "application/json",
      origin: BASE,
      "x-real-ip": freshIp(),
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
const get = (path, init = {}) => fetch(BASE + path, { redirect: "manual", ...init });

async function common() {
  for (const path of ["/", "/course", "/waitlist", "/enrol", "/faq", "/legal/privacy"]) {
    const r = await get(path);
    const h = r.headers;
    check(`${path} renders`, r.status === 200, r.status);
    check(`${path} blocks framing`, h.get("x-frame-options") === "DENY" && /frame-ancestors 'none'/.test(h.get("content-security-policy") ?? ""));
    check(`${path} blocks MIME sniffing`, h.get("x-content-type-options") === "nosniff");
    check(`${path} hides framework`, !h.get("x-powered-by"));
  }

  const enrol = await get("/enrol");
  const csp = enrol.headers.get("content-security-policy") ?? "";
  const scriptSrc = /script-src ([^;]+)/.exec(csp)?.[1] ?? "";
  const nonce = /'nonce-([^']+)'/.exec(scriptSrc)?.[1];
  const html = await enrol.text();
  check("/enrol sends exactly one CSP", !csp.includes(", default-src"), csp);
  check("/enrol script policy has no unsafe-inline", !!scriptSrc && !scriptSrc.includes("unsafe-inline"), scriptSrc);
  check("/enrol script policy uses a nonce", !!nonce);
  const tags = html.match(/<script\b[^>]*>/g) ?? [];
  check("every script on /enrol carries the nonce", tags.length > 0 && tags.every((t) => t.includes(`nonce="${nonce}"`)), tags.find((t) => !t.includes("nonce")));
  const second = /'nonce-([^']+)'/.exec((await get("/enrol")).headers.get("content-security-policy") ?? "")?.[1];
  check("nonce changes per request", second && second !== nonce);
  check("/enrol is never cached", /no-store/.test(enrol.headers.get("cache-control") ?? ""));

  for (const path of ["/.env", "/.env.local", "/.git/config", "/wp-login", "/phpmyadmin", "/backup.sql", "/.data/leads.json", "/index.php"]) {
    check(`probe ${path} -> 404`, (await get(path)).status === 404);
  }
  check("CRLF in URL rejected", (await get("/course?x=%0d%0aSet-Cookie:a=b")).status === 400);
  check("null byte in URL rejected", (await get("/course?x=%00")).status === 400);
  check("oversized URL rejected", (await get(`/course?x=${"a".repeat(3000)}`)).status === 400);

  for (const path of ["/api/checkout", "/api/leads", "/api/stripe/webhook", "/api/admin/broadcast"]) {
    for (const method of ["GET", "PUT", "DELETE"]) {
      check(`${method} ${path} -> 405`, (await get(path, { method })).status === 405);
    }
  }

  const bad = await post("/api/stripe/webhook", {}, { "stripe-signature": "t=1,v1=deadbeef" });
  check("forged webhook signature rejected", bad.status === 400, bad.status);
  check("unsigned webhook rejected", (await post("/api/stripe/webhook", {})).status === 400);
  check("admin endpoint without key -> 401", (await post("/api/admin/broadcast", { target: "all" })).status === 401);
  check("admin endpoint with wrong key -> 401", (await post("/api/admin/broadcast", {}, { authorization: `Bearer ${"x".repeat(40)}` })).status === 401);

  for (const id of ["demo", "test", "cs_test_<script>", "../../etc/passwd", "cs_test_aaaaaaaaaaaaaaaaaaaa"]) {
    const t = await (await get(`/enrol/success?session_id=${encodeURIComponent(id)}`)).text();
    check(`invented receipt id "${id}" shows no confirmation`, !/Place confirmed/.test(t));
  }
  check("receipt page sends no referrer", (await get("/enrol/success")).headers.get("referrer-policy") === "no-referrer");
}

async function prod() {
  await common();
  const csp = (await get("/")).headers.get("content-security-policy") ?? "";
  check("no unsafe-eval in production", !csp.includes("unsafe-eval"));
  check("HSTS on", /max-age=63072000/.test((await get("/")).headers.get("strict-transport-security") ?? ""));
  const r = await post("/api/checkout", { termsAccepted: true });
  check("checkout refuses when enrolments cannot be recorded", r.status === 503, r.status);
  check("lead failure leaks no internals", !/supabase|SUPABASE|at \w+/.test(await (await post("/api/leads", { email: "a@example.com", elapsedMs: 5000, source: "waitlist" })).text()));
}

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY || "sk_test_unused");
const SECRET = process.env.STRIPE_WEBHOOK_SECRET ?? "";
let n = 0;
const uid = () => `${Date.now().toString(36)}${(n++).toString().padStart(4, "0")}aaaaaa`;

function sendEvent(type, object, { livemode = false, secret = SECRET, timestamp } = {}) {
  const payload = JSON.stringify({ id: `evt_${uid()}`, object: "event", type, livemode, data: { object } });
  const signature = stripe.webhooks.generateTestHeaderString({ payload, secret, ...(timestamp ? { timestamp } : {}) });
  return post("/api/stripe/webhook", payload, { "stripe-signature": signature });
}
const session = (over = {}) => ({
  id: `cs_test_${uid()}`,
  object: "checkout.session",
  mode: "payment",
  payment_status: "paid",
  status: "complete",
  currency: "usd",
  amount_total: 55000,
  payment_intent: null,
  customer_details: { email: "buyer@example.com", name: "Test Buyer" },
  metadata: { product: "cash-flow-mastery-founding", tier: "founding_five" },
  ...over,
});
const enrolled = async (id) => {
  const { readFile } = await import("node:fs/promises");
  const rows = JSON.parse(await readFile(".data/enrolments.json", "utf8"));
  return rows.find((r) => r.stripeSessionId === id);
};

async function payments() {
  if (!SECRET) throw new Error("STRIPE_WEBHOOK_SECRET must be set");
  await common();

  const good = session();
  check("valid paid event accepted", (await sendEvent("checkout.session.completed", good)).status === 200);
  check("valid paid event creates a place", !!(await enrolled(good.id)));
  await sendEvent("checkout.session.completed", good);
  const { readFile } = await import("node:fs/promises");
  check("replayed event does not take a second place", JSON.parse(await readFile(".data/enrolments.json", "utf8")).filter((r) => r.stripeSessionId === good.id).length === 1);

  const rejects = {
    "unpaid session": { payment_status: "unpaid" },
    "underpaid session": { amount_total: 100 },
    "zero amount": { amount_total: 0 },
    "wrong currency": { currency: "inr" },
    "another product": { metadata: { product: "other", tier: "founding_five" } },
    "no metadata": { metadata: {} },
    "subscription mode": { mode: "subscription" },
    "missing email": { customer_details: { email: null, name: null } },
    "cheap price claimed for dearer tier": { metadata: { product: "cash-flow-mastery-founding", tier: "founding_cohort" } },
    "invented tier at low price": { metadata: { product: "cash-flow-mastery-founding", tier: "free" } },
  };
  for (const [name, over] of Object.entries(rejects)) {
    const s = session(over);
    await sendEvent("checkout.session.completed", s);
    check(`${name} grants nothing`, !(await enrolled(s.id)));
  }

  const live = session();
  await sendEvent("checkout.session.completed", live, { livemode: true });
  check("event from the wrong Stripe mode grants nothing", !(await enrolled(live.id)));
  const forged = session();
  check("event signed with another secret rejected", (await sendEvent("checkout.session.completed", forged, { secret: "whsec_attacker" })).status === 400);
  check("day-old signature rejected (replay)", (await sendEvent("checkout.session.completed", forged, { timestamp: Math.floor(Date.now() / 1000) - 86400 })).status === 400);
  check("oversized webhook rejected", (await post("/api/stripe/webhook", "x".repeat(300 * 1024), { "stripe-signature": "t=1,v1=a" })).status === 413);

  if (process.env.REFUNDED_PI) {
    const late = session({ payment_intent: process.env.REFUNDED_PI });
    await sendEvent("checkout.session.completed", late);
    check("payment refunded before its event arrived grants nothing", !(await enrolled(late.id)));
  }
  if (process.env.PAID_PI) {
    const s = session({ payment_intent: process.env.PAID_PI });
    await sendEvent("checkout.session.completed", s);
    check("genuine paid PaymentIntent is enrolled", !!(await enrolled(s.id)));
    await sendEvent("charge.refunded", { id: "ch_x", refunded: false, payment_intent: process.env.PAID_PI });
    check("partial refund keeps the place", !(await enrolled(s.id))?.revokedAt);
    await sendEvent("charge.refunded", { id: "ch_x", refunded: true, payment_intent: process.env.PAID_PI });
    check("full refund withdraws the place", !!(await enrolled(s.id))?.revokedAt);
    const t = await (await get(`/enrol/success?session_id=${s.id}`)).text();
    check("refunded buyer's receipt is withdrawn", !/Place confirmed/.test(t) && /refunded/.test(t));
  }

  const page = await (await get(`/enrol/success?session_id=${good.id}`)).text();
  check("receipt masks the buyer's email", !page.includes("buyer@example.com"));

  const co = (body, h) => post("/api/checkout", body, h);
  check("checkout from another site -> 403", (await co({ termsAccepted: true }, { origin: "https://evil.example" })).status === 403);
  check("checkout with Origin: null -> 403", (await co({ termsAccepted: true }, { origin: "null" })).status === 403);
  check("checkout cross-site fetch metadata -> 403", (await co({ termsAccepted: true }, { "sec-fetch-site": "cross-site" })).status === 403);
  check("checkout as a form post -> 415", (await co("termsAccepted=true", { "content-type": "application/x-www-form-urlencoded" })).status === 415);
  check("checkout without terms -> 400", (await co({})).status === 400);
  check("checkout with terms as a string -> 400", (await co({ termsAccepted: "true" })).status === 400);
  check("checkout with a bad email -> 400", (await co({ termsAccepted: true, email: "a@b\r\nBcc: x" })).status === 400);
  check("checkout with a huge body -> 413", (await co("x".repeat(5000))).status === 413);
  check("checkout with malformed JSON -> 400", (await co("{")).status === 400);

  const v6 = [];
  for (let i = 0; i < 12; i++) v6.push((await co({}, { "x-real-ip": `2001:db8:1:2::${i + 1}` })).status);
  check("rotating IPv6 addresses does not dodge the rate limit", v6.includes(429), v6.join());

  const lead = (over, h) => post("/api/leads", { email: `l${uid()}@example.com`, elapsedMs: 5000, source: "waitlist", ...over }, h);
  const leads = async () => JSON.parse(await readFile(".data/leads.json", "utf8"));
  const formula = `f${uid()}@example.com`;
  check("lead accepted", (await lead({ email: formula, name: '=HYPERLINK("http://evil")', company: "<b>x</b>" })).status === 200);
  const row = (await leads()).find((l) => l.email === formula);
  check("spreadsheet formula neutralised", row && !/^[=+\-@]/.test(row.name), row?.name);
  check("markup stripped from lead", row && !/[<>]/.test(row.company), row?.company);
  check("marketing consent never assumed", row?.marketingConsent === false);
  const before = (await leads()).length;
  await lead({ website: "http://spam" });
  check("honeypot stores nothing", (await leads()).length === before);
  check("instant bot submission -> 400", (await lead({ elapsedMs: 10 })).status === 400);
  check("lead from another site -> 403", (await lead({}, { origin: "https://evil.example" })).status === 403);
  await lead({ email: `p${uid()}@example.com`, context: JSON.parse('{"__proto__":{"polluted":1},"a":1}') });
  check("prototype pollution keys dropped", !JSON.stringify(await leads()).includes("polluted"));
}

console.log(`\n${SUITE} suite against ${BASE}\n`);
await (SUITE === "payments" ? payments() : prod());
console.log(`\n${passed} passed, ${failures.length} failed\n`);
process.exitCode = failures.length ? 1 : 0;
