import { NextResponse, type NextRequest } from "next/server";

/**
 * Next.js 16 Edge Request Firewall (`src/proxy.ts`).
 *
 * Runs before route handlers on matched paths to provide defense-in-depth:
 * - Blocks common automated vulnerability scanners & dotfile/backup probes
 * - Rejects oversized URLs and null-byte / CRLF injection attempts in paths
 * - Enforces strict HTTP method allowlisting on all `/api/*` endpoints
 * - Applies `Cache-Control: no-store` and `X-Robots-Tag: noindex` to
 *   transactional, payment, and API routes
 */

const BLOCKED_PROBE_PATTERNS = [
  /\/\.(?!well-known(?:\/|$))/i,
  /\.(?:env|git|svn|hg|htaccess|htpasswd|ini|log|bak|old|orig|sql|sqlite|db|php|asp|aspx|jsp|cgi)$/i,
  /^\/(?:wp-admin|wp-login|wp-content|wp-includes|xmlrpc\.php|phpmyadmin|pma|adminer|cgi-bin|server-status)(?:\/|$)/i,
];

const isDev = process.env.NODE_ENV !== "production";

/**
 * Script policy for the payment pages.
 *
 * The rest of the site is static HTML, which cannot carry a per-request nonce,
 * so its policy (next.config.ts) has to allow inline scripts. These pages are
 * rendered per request, so here an injected script without the nonce does not
 * run. Buttons to /enrol use a full page load (see SiteLink) because a
 * client-side navigation would keep the previous page's looser policy.
 */
function paymentCsp(nonce: string): string {
  const stripeFrames =
    "https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com https://checkout.stripe.com";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""} https://js.stripe.com`,
    "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://*.stripe.com",
    "font-src 'self' data:",
    `connect-src 'self' https://api.stripe.com https://*.stripe.com${isDev ? " ws: wss:" : ""}`,
    `frame-src ${stripeFrames}`,
    "worker-src 'self' blob:",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

const POST_ONLY_API_PATHS = new Set([
  "/api/checkout",
  "/api/leads",
  "/api/stripe/webhook",
  "/api/admin/broadcast",
]);

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const fullUrlLen = pathname.length + search.length;

  // 1. Reject abnormally long URLs and null-byte / CRLF injection probes
  if (
    fullUrlLen > 2048 ||
    /%00|%0d|%0a|\u0000|\r|\n/i.test(pathname + search) ||
    pathname.includes("..")
  ) {
    return new NextResponse("Bad Request", {
      status: 400,
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, private",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  // 2. Drop automated scanner & sensitive-file probes cleanly
  for (const pattern of BLOCKED_PROBE_PATTERNS) {
    if (pattern.test(pathname)) {
      return new NextResponse("Not Found", {
        status: 404,
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate, private",
          "X-Content-Type-Options": "nosniff",
          "X-Robots-Tag": "noindex, nofollow, noarchive",
        },
      });
    }
  }

  // 3. Enforce strict HTTP method allowlists on API routes
  if (POST_ONLY_API_PATHS.has(pathname) && request.method !== "POST") {
    return NextResponse.json(
      { error: "Method not allowed." },
      {
        status: 405,
        headers: {
          Allow: "POST",
          "Cache-Control": "no-store, no-cache, must-revalidate, private",
          "X-Content-Type-Options": "nosniff",
          "X-Robots-Tag": "noindex, nofollow, noarchive",
        },
      },
    );
  }

  if (
    pathname === "/api/health" &&
    request.method !== "GET" &&
    request.method !== "HEAD"
  ) {
    return NextResponse.json(
      { error: "Method not allowed." },
      {
        status: 405,
        headers: {
          Allow: "GET, HEAD",
          "Cache-Control": "no-store, no-cache, must-revalidate, private",
          "X-Content-Type-Options": "nosniff",
          "X-Robots-Tag": "noindex, nofollow, noarchive",
        },
      },
    );
  }

  let response: NextResponse;
  if (pathname === "/enrol" || pathname.startsWith("/enrol/")) {
    const csp = paymentCsp(btoa(crypto.randomUUID()));
    // Next.js reads the nonce from the request header to stamp its own scripts.
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set("Content-Security-Policy", csp);
    response = NextResponse.next({ request: { headers: requestHeaders } });
    response.headers.set("Content-Security-Policy", csp);
    // The confirmation address is what unlocks the receipt: never send it on.
    if (pathname !== "/enrol") {
      response.headers.set("Referrer-Policy", "no-referrer");
    }
  } else {
    response = NextResponse.next();
  }

  // 4. Prevent caching and indexing of transactional, payment, and API routes
  if (
    pathname.startsWith("/api/") ||
    pathname === "/enrol" ||
    pathname.startsWith("/enrol/") ||
    pathname === "/learn"
  ) {
    response.headers.set(
      "Cache-Control",
      "no-store, no-cache, must-revalidate, private",
    );
    response.headers.set("Pragma", "no-cache");
    response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  }

  return response;
}

export const config = {
  matcher: [
    "/api/:path*",
    "/enrol/:path*",
    "/enrol",
    "/learn",
    "/((?!_next/static|_next/image|videos/|favicon\\.ico|robots\\.txt|sitemap\\.xml|\\.well-known/security\\.txt|.*\\.(?:png|jpg|jpeg|webp|svg|pdf|mp4|vtt|ico)$).*)",
  ],
};
