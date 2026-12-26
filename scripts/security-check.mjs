/**
 * Static & runtime security verification script for Cash Flow Mastery.
 *
 * Checks critical security invariants across the codebase without requiring
 * external network credentials. Run with: `node scripts/security-check.mjs`
 */
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log(`  PASS  ${name}`);
}

console.log("\nCash Flow Mastery — Security Verification Suite\n");

// 1. No hardcoded secrets or demo payment backdoors in src/
check("No demo/test payment receipt bypass in /enrol/success", () => {
  const src = read("src/app/enrol/success/page.tsx");
  assert.equal(/isDemo|sessionId\s*===\s*["']demo["']|sessionId\s*===\s*["']test["']/.test(src), false);
  assert.match(src, /isValidStripeSessionId/);
  assert.match(src, /EXPECTED_PRODUCT/);
  assert.match(src, /enrolment\.revokedAt/);
});

// 2. Admin broadcast never falls back to SUPABASE_SERVICE_ROLE_KEY and uses constant-time auth
check("Admin broadcast uses dedicated ADMIN_SECRET_KEY + timingSafeBearerCheck", () => {
  const src = read("src/app/api/admin/broadcast/route.ts");
  assert.equal(src.includes("process.env.SUPABASE_SERVICE_ROLE_KEY"), false);
  assert.match(src, /timingSafeBearerCheck/);
  assert.match(src, /readJsonBody/);
  assert.match(src, /isJsonContentType/);
  assert.match(src, /sanitizeHtmlFragment/);
  assert.equal(/details:\s*String\(err\)/.test(src), false);
});

// 3. Stripe webhook enforces raw body cap, signature check, product/currency/amount validation, and disputes
check("Stripe webhook verifies product, currency, minimum amount, and disputes", () => {
  const src = read("src/app/api/stripe/webhook/route.ts");
  assert.match(src, /readRawBody/);
  assert.match(src, /webhooks\.constructEvent/);
  assert.match(src, /EXPECTED_PRODUCT/);
  assert.match(src, /minExpectedMinorForTier/);
  assert.match(src, /charge\.dispute\.closed/);
  assert.match(src, /revokeEnrolmentByPaymentIntent/);
});

// 4. Checkout route enforces server-side pricing, termsAccepted, 30-min expiry, same-origin, JSON CT, no-store
check("Checkout route enforces server pricing, termsAccepted, 30-min expiry, and no-store", () => {
  const src = read("src/app/api/checkout/route.ts");
  assert.match(src, /isSameOrigin/);
  assert.match(src, /isJsonContentType/);
  assert.match(src, /termsAccepted !== true/);
  assert.match(src, /expires_at/);
  assert.match(src, /NO_STORE_HEADERS/);
  assert.match(src, /checkout:global/);
});

// 5. Anti-spoofing clientIp never trusts spoofable x-vercel-ip / cf-connecting-ip
check("clientIp() rejects spoofable headers and uses x-vercel-forwarded-for on Vercel", () => {
  const src = read("src/lib/security.ts");
  assert.equal(src.includes('"x-vercel-ip"'), false);
  assert.equal(src.includes('"cf-connecting-ip"'), false);
  assert.match(src, /x-vercel-forwarded-for/);
  assert.match(src, /timingSafeEqual/);
});

// 6. CSPRNG IDs in enrolments and leads (no Math.random())
check("Enrolment and lead IDs use node:crypto randomBytes (no Math.random)", () => {
  const enrolSrc = read("src/lib/enrolments.ts");
  const leadsSrc = read("src/lib/leads.ts");
  assert.equal(enrolSrc.includes("Math.random"), false);
  assert.equal(leadsSrc.includes("Math.random"), false);
  assert.match(enrolSrc, /randomBytes/);
  assert.match(leadsSrc, /randomBytes/);
});

// 7. Email templates HTML-escape dynamic fields and strip CRLF
check("Email templates escape dynamic fields and enforce fetch timeouts", () => {
  const src = read("src/lib/email.ts");
  assert.match(src, /escapeHtml/);
  assert.match(src, /stripCrlf/);
  assert.match(src, /AbortSignal\.timeout/);
  // SMTP: always encrypted, never waits for ever, never reads files or links.
  assert.match(src, /secure:\s*true/);
  assert.match(src, /minVersion:\s*"TLSv1\.2"/);
  assert.equal(/rejectUnauthorized/.test(src), false);
  assert.match(src, /socketTimeout/);
  assert.match(src, /disableFileAccess:\s*true/);
  assert.match(src, /disableUrlAccess:\s*true/);
  assert.equal(src.includes("Carl Reader"), false);
});

// 8. Next.js config locks down CSP, SVG images, HSTS, X-Frame-Options, and no-store routes
check("next.config.ts enforces hardened CSP, SVG block, and no-store payment routes", () => {
  const src = read("next.config.ts");
  assert.match(src, /dangerouslyAllowSVG:\s*false/);
  assert.match(src, /media-src 'self'/);
  assert.match(src, /frame-ancestors 'none'/);
  assert.match(src, /Strict-Transport-Security/);
  assert.match(src, /no-store, no-cache, must-revalidate, private/);
  assert.match(src, /poweredByHeader:\s*false/);
  assert.match(src, /productionBrowserSourceMaps:\s*false/);
});

// 9. Next.js 16 edge proxy firewall exists and enforces method allowlisting & probe blocking
check("src/proxy.ts blocks probes and enforces POST-only API methods", () => {
  const src = read("src/proxy.ts");
  assert.match(src, /export function proxy/);
  assert.match(src, /POST_ONLY_API_PATHS/);
  assert.match(src, /BLOCKED_PROBE_PATTERNS/);
  assert.match(src, /status:\s*405/);
});

// 10. Database RLS + revoke from public, anon, authenticated
check("supabase/schema.sql enables RLS and revokes access from public, anon, authenticated", () => {
  const src = read("supabase/schema.sql");
  assert.match(src, /enable row level security/i);
  assert.match(src, /revoke all on public\.enrolments from public, anon, authenticated/i);
  assert.match(src, /revoke all on public\.leads\s+from public, anon, authenticated/i);
  assert.match(src, /enrolments_payment_intent_uniq/);
});

// 11. Health & keep-alive endpoint is read-only, rate-limited, no-store, and leaks no secrets
check("/api/health is rate-limited, no-store, and read-only", () => {
  const src = read("src/app/api/health/route.ts");
  assert.match(src, /rateLimit/);
  assert.match(src, /NO_STORE_HEADERS/);
  assert.equal(/export async function POST/.test(src), false);
});

// 12. All target="_blank" anchors/links include rel="noopener noreferrer"
check("Every target=\"_blank\" link in src/ sets rel=\"noopener noreferrer\"", () => {
  const walk = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((ent) => {
      const full = path.join(dir, ent.name);
      return ent.isDirectory() ? walk(full) : full;
    });
  const files = walk(path.join(ROOT, "src")).filter((f) => /\.(tsx|ts|jsx|js)$/.test(f));
  const missing = [];
  for (const file of files) {
    const content = fs.readFileSync(file, "utf8");
    const matches = content.matchAll(/<(?:a|Link)\b[^>]*target="_blank"[^>]*>/gs);
    for (const m of matches) {
      if (!/noopener/.test(m[0])) {
        missing.push(path.relative(ROOT, file));
      }
    }
  }
  assert.deepEqual(missing, [], `Missing rel="noopener noreferrer" in: ${missing.join(", ")}`);
});

console.log(`\nAll ${passed} security checks passed.\n`);
