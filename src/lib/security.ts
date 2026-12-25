import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Shared server-side security primitives.
 *
 * Covers:
 * - Origin / CSRF / Content-Type enforcement
 * - Anti-spoofing client IP extraction & sliding-window rate limiting
 * - Constant-time bearer secret verification
 * - Stream-capped JSON & raw body readers (memory-exhaustion protection)
 * - HTML escaping, CRLF header-injection stripping, broadcast HTML sanitizing,
 *   prototype-pollution-safe JSON context sanitizing, and Stripe ID validation
 */

export const NO_STORE_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
  Pragma: "no-cache",
  Expires: "0",
};

/* ------------------------------------------------------------------ */
/* Origin & Content-Type checks (CSRF defense-in-depth)                */
/* ------------------------------------------------------------------ */

function normalizeHost(raw: string | null): string {
  if (!raw) return "";
  // Proxy chains can append comma-separated hosts; use the first value only.
  const first = raw.split(",")[0]?.trim().toLowerCase() ?? "";
  // Reject whitespace or control characters in Host header.
  if (!first || /[\s\u0000-\u001F\u007F]/.test(first)) return "";
  return first;
}

function isLocalHost(host: string): boolean {
  return (
    host === "localhost" ||
    host.startsWith("localhost:") ||
    host === "127.0.0.1" ||
    host.startsWith("127.0.0.1:") ||
    host === "[::1]" ||
    host.startsWith("[::1]:")
  );
}

/**
 * Rejects browser requests initiated by another site or sandboxed iframe.
 *
 * Checks Sec-Fetch-Site (must be "same-origin" when supplied by a browser),
 * rejects Origin: null, validates protocol (HTTPS in production), and matches
 * Origin/Referer host strictly against the request host.
 */
export function isSameOrigin(request: Request): boolean {
  const secFetchSite = request.headers.get("sec-fetch-site")?.toLowerCase().trim();
  if (secFetchSite && secFetchSite !== "same-origin") {
    return false;
  }

  const host = normalizeHost(
    request.headers.get("x-forwarded-host") ?? request.headers.get("host"),
  );
  if (!host) return false;

  const isProd = process.env.NODE_ENV === "production";
  const allowHttp = !isProd || isLocalHost(host);

  const checkUrl = (rawUrl: string): boolean => {
    if (rawUrl.trim().toLowerCase() === "null") return false;
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== "https:" && !(allowHttp && parsed.protocol === "http:")) {
        return false;
      }
      return parsed.host.toLowerCase() === host;
    } catch {
      return false;
    }
  };

  const origin = request.headers.get("origin");
  if (origin) {
    return checkUrl(origin);
  }

  const referer = request.headers.get("referer");
  if (referer) {
    return checkUrl(referer);
  }

  // In production, state-changing requests without Origin or Referer are blocked.
  if (isProd && request.method !== "GET" && request.method !== "HEAD") {
    return false;
  }

  return true;
}

/**
 * Ensures the request declares `application/json`, blocking classic cross-site
 * HTML `<form>` submissions (`application/x-www-form-urlencoded`, `text/plain`,
 * `multipart/form-data`).
 */
export function isJsonContentType(request: Request): boolean {
  const ct = request.headers.get("content-type")?.toLowerCase().trim() ?? "";
  return ct === "application/json" || ct.startsWith("application/json;");
}

/* ------------------------------------------------------------------ */
/* Constant-time Bearer authentication                                 */
/* ------------------------------------------------------------------ */

/**
 * Compares a `Bearer <token>` Authorization header against an expected secret
 * in constant time using SHA-256 digests so neither token length nor character
 * prefixes can be recovered via timing analysis.
 *
 * Requires the configured secret to be at least 32 characters.
 */
export function timingSafeBearerCheck(
  authHeader: string | null,
  expectedSecret: string | undefined,
): boolean {
  if (!expectedSecret || expectedSecret.length < 32) return false;
  if (!authHeader || !authHeader.startsWith("Bearer ")) return false;

  const provided = authHeader.slice(7);
  if (provided.length === 0 || provided.length > 512) return false;

  const a = createHash("sha256").update(provided, "utf8").digest();
  const b = createHash("sha256").update(expectedSecret, "utf8").digest();
  return timingSafeEqual(a, b);
}

/* ------------------------------------------------------------------ */
/* Anti-spoofing client IP & sliding-window rate limiter               */
/* ------------------------------------------------------------------ */

const hits = new Map<string, number[]>();
const IP_PATTERN = /^[0-9a-fA-F:.]{3,45}$/;

function sanitizeIp(raw: string | null): string | null {
  if (!raw) return null;
  const candidate = raw.trim();
  return IP_PATTERN.test(candidate) ? toRateLimitNetwork(candidate) : null;
}

/**
 * Collapses an IPv6 address to its /64 network.
 *
 * One home or server connection is normally handed a whole /64, so limiting
 * by full address would let a single client pick a fresh "IP" per request.
 * IPv4 addresses (including IPv4-mapped IPv6) are returned as they are.
 */
export function toRateLimitNetwork(ip: string): string {
  const lower = ip.toLowerCase();
  if (!lower.includes(":")) return lower;
  if (lower.includes(".")) return lower.slice(lower.lastIndexOf(":") + 1);

  const [head = "", tail] = lower.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups =
    tail === undefined
      ? left
      : [
          ...left,
          ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"),
          ...right,
        ];
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}

/**
 * Extracts the client IP without trusting easily spoofed headers.
 *
 * On Vercel, `x-vercel-forwarded-for` and `x-real-ip` are overwritten by the
 * Vercel edge network (whereas `x-vercel-ip` and `cf-connecting-ip` are NOT
 * stripped and could be forged by an attacker to bypass rate limiting).
 */
export function clientIp(request: Request): string {
  if (process.env.VERCEL === "1") {
    const vercelForwarded = request.headers.get("x-vercel-forwarded-for");
    if (vercelForwarded) {
      const first = sanitizeIp(vercelForwarded.split(",")[0] ?? null);
      if (first) return first;
    }
    const realIp = sanitizeIp(request.headers.get("x-real-ip"));
    if (realIp) return realIp;
  }

  const realIp = sanitizeIp(request.headers.get("x-real-ip"));
  if (realIp) return realIp;

  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded.split(",").map((s) => s.trim()).filter(Boolean);
    // Use the first valid IP from the proxy chain.
    const first = sanitizeIp(parts[0] ?? null);
    if (first) return first;
  }

  return "unknown";
}

export function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
): { ok: true } | { ok: false; retryAfterSeconds: number } {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);

  if (recent.length >= limit) {
    hits.set(key, recent);
    return {
      ok: false,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((windowMs - (now - recent[0])) / 1000),
      ),
    };
  }

  recent.push(now);
  hits.set(key, recent);

  // Keep the map bounded on long-lived instances.
  if (hits.size > 5_000) {
    for (const [k, times] of hits) {
      if (times.length === 0 || now - times[times.length - 1] > windowMs) {
        hits.delete(k);
      }
    }
    // Hard eviction fallback if map is still large under an active flood.
    if (hits.size > 10_000) {
      const oldestKey = hits.keys().next().value;
      if (oldestKey) hits.delete(oldestKey);
    }
  }
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Input sanitization & output escaping                                */
/* ------------------------------------------------------------------ */

/** Removes CR/LF/NULL to prevent email & HTTP header injection. */
export function stripCrlf(value: string): string {
  return value.replace(/[\r\n\u0000]/g, " ").trim();
}

/** Escapes HTML special characters for safe interpolation inside HTML emails/markup. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Strips dangerous active HTML constructs (scripts, frames, inline event
 * handlers, javascript:/vbscript:/data:text/html URIs) from admin HTML content.
 */
export function sanitizeHtmlFragment(html: string): string {
  // Removing one tag can splice its neighbours into a new one
  // ("<scr<script>ipt>"), so repeat until a pass changes nothing.
  let current = html;
  for (let i = 0; i < 20; i++) {
    const next = sanitizeHtmlPass(current);
    if (next === current) return current;
    current = next;
  }
  // Still changing after 20 passes is not a real email: drop all markup.
  return escapeHtml(current);
}

function sanitizeHtmlPass(html: string): string {
  return html
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/<\s*(script|iframe|object|embed|applet|form|base|meta|link)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, "")
    .replace(/<\s*(script|iframe|object|embed|applet|form|base|meta|link)\b[^>]*\/?>/gi, "")
    .replace(/[\s/"']on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, " ")
    .replace(/(href|src)\s*=\s*(["'])\s*(?:javascript|vbscript|data\s*:\s*text\/html):[\s\S]*?\2/gi, '$1=$2#$2');
}

/** Sanitize user string inputs against control characters, tag brackets, and null bytes. */
export function sanitizeString(value: unknown, maxLen = 250): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g, "")
    .replace(/[<>]/g, "")
    .trim()
    .slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : null;
}

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/**
 * Safely normalizes an untrusted JSON context object: strips prototype-pollution
 * keys, bounds depth and key count, sanitizes strings, and caps total JSON length.
 */
export function sanitizeContextObject(
  value: unknown,
  maxJsonLength = 800,
): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;

  const walk = (node: unknown, depth: number): unknown => {
    if (depth > 3) return undefined;
    if (node === null) return null;
    if (typeof node === "boolean") return node;
    if (typeof node === "number") return Number.isFinite(node) ? node : undefined;
    if (typeof node === "string") return sanitizeString(node, 160) ?? "";
    if (Array.isArray(node)) {
      return node.slice(0, 20).map((item) => walk(item, depth + 1));
    }
    if (typeof node === "object") {
      const out: Record<string, unknown> = Object.create(null);
      let count = 0;
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        if (FORBIDDEN_KEYS.has(k)) continue;
        if (count >= 25) break;
        const safeKey = sanitizeString(k, 40);
        if (!safeKey || FORBIDDEN_KEYS.has(safeKey)) continue;
        const cleanedVal = walk(v, depth + 1);
        if (cleanedVal !== undefined) {
          out[safeKey] = cleanedVal;
          count++;
        }
      }
      return out;
    }
    return undefined;
  };

  try {
    const cleaned = walk(value, 0);
    if (!cleaned || typeof cleaned !== "object") return null;
    const serialized = JSON.stringify(cleaned);
    return serialized.length > 2 ? serialized.slice(0, maxJsonLength) : null;
  } catch {
    return null;
  }
}

/**
 * Neutralises spreadsheet formulas in free-text fields. Leads get exported to
 * Excel, where a "name" of `=HYPERLINK(...)` would run as a formula.
 */
export function stripFormulaPrefix(value: string | null): string | null {
  if (!value) return null;
  return value.replace(/^[\s=+\-@]+/, "") || null;
}

/** "carl@example.com" -> "c•••@example.com", for pages reachable by link. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  return at > 0 ? `${email[0]}•••${email.slice(at)}` : "your email address";
}

/**
 * A log-safe description of an error. Stripe's error objects carry the raw
 * request payload and signature header, which would put customer details in
 * the server logs if the object itself were logged.
 */
export function describeError(err: unknown): string {
  if (!(err instanceof Error)) return "unknown error";
  const code = (err as { code?: unknown }).code;
  return `${err.name}: ${stripCrlf(err.message).slice(0, 300)}${
    typeof code === "string" ? ` (${code})` : ""
  }`;
}

/** Validates Stripe Checkout Session IDs (`cs_test_...` or `cs_live_...`). */
export function isValidStripeSessionId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^cs_(test|live)_[A-Za-z0-9]{10,200}$/.test(value)
  );
}

/* ------------------------------------------------------------------ */
/* Stream-capped body readers                                          */
/* ------------------------------------------------------------------ */

export class RequestBodyError extends Error {
  constructor(
    readonly status: 400 | 413,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Reads a raw UTF-8 request body while strictly enforcing `maxBytes` during
 * streaming. Used for HMAC-verified webhooks (e.g. Stripe) so an attacker
 * cannot exhaust memory with a multi-megabyte POST before signature checking.
 */
export async function readRawBody(
  request: Request,
  maxBytes: number,
): Promise<string> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new RequestBodyError(413, "Request too large.");
  }

  const reader = request.body?.getReader();
  if (!reader) return "";

  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new RequestBodyError(413, "Request too large.");
    }
    chunks.push(value);
  }

  return Buffer.concat(chunks).toString("utf8");
}

/**
 * Reads a JSON object body, refusing anything larger than `maxBytes`.
 * An empty body resolves to `{}`.
 */
export async function readJsonBody(
  request: Request,
  maxBytes: number,
): Promise<Record<string, unknown>> {
  const text = (await readRawBody(request, maxBytes)).trim();
  if (text === "") return {};

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new RequestBodyError(400, "Invalid request.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new RequestBodyError(400, "Invalid request.");
  }
  return parsed as Record<string, unknown>;
}
