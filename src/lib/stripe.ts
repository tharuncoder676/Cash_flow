import "server-only";
import Stripe from "stripe";
import { cohort, site } from "@/content/course";
import { databaseConfigured } from "@/lib/db";

/**
 * Server-side Stripe client.
 *
 * The secret key is read lazily so that pages which do not touch payments
 * still render in an environment without it configured.
 */
let cached: Stripe | null = null;

export function getStripe(): Stripe {
  if (cached) return cached;

  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) {
    throw new Error(
      "STRIPE_SECRET_KEY is not set. Copy .env.example to .env.local and add the keys from the Stripe dashboard.",
    );
  }

  cached = new Stripe(key, {
    typescript: true,
    timeout: 15_000,
    maxNetworkRetries: 2,
  });
  return cached;
}

export type StripeMode = "live" | "test";

function keyMode(key: string | undefined, prefixes: string): StripeMode | null {
  const match = new RegExp(`^(?:${prefixes})_(live|test)_`).exec(key ?? "");
  return match ? (match[1] as StripeMode) : null;
}

/** Whether the server key takes real money. Null when unset or malformed. */
export function stripeMode(): StripeMode | null {
  return keyMode(process.env.STRIPE_SECRET_KEY, "sk|rk");
}

/** True on the public production deployment (not previews, not local). */
export function isLiveDeployment(): boolean {
  return process.env.VERCEL_ENV === "production";
}

/**
 * True only when a payment could be taken AND recorded; otherwise the UI
 * degrades to the waitlist.
 *
 * - The webhook secret and the database are required, because without either
 *   one Stripe would charge the customer and the site would never record it.
 * - Both keys must be in the same mode.
 * - The production site refuses test keys: with them, Stripe's public test
 *   card numbers would buy a real place for nothing.
 */
export function paymentsConfigured(): boolean {
  const mode = stripeMode();
  if (!mode) return false;
  if (keyMode(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY, "pk") !== mode) {
    return false;
  }
  if (!process.env.STRIPE_WEBHOOK_SECRET?.startsWith("whsec_")) return false;
  if (process.env.NODE_ENV === "production" && !databaseConfigured()) return false;
  if (isLiveDeployment() && mode !== "live") return false;
  return true;
}

/**
 * True when a place may be sold now. Real money is never taken before the
 * cohort has a start date: buyers would not know what they are booking, and
 * the refund window is counted from that date. It also waits for the explicit
 * `cohort.enrolmentOpen` switch. Test-mode keys are exempt so the flow can still be tested.
 *
 * The webhook and confirmation page deliberately do not use this, so payments
 * already in progress are still recorded after enrolment closes.
 */
export function enrolmentOpen(): boolean {
  if (!paymentsConfigured()) return false;
  return stripeMode() !== "live" || (cohort.enrolmentOpen && Boolean(cohort.startDate));
}

/**
 * Validates and returns the absolute site origin for Stripe's return_url and
 * transactional email links. Refuses non-HTTP(S) schemes and enforces HTTPS
 * in production to prevent open-redirect or scheme-injection misconfiguration.
 */
export function getSiteUrl(): string {
  const isProd = process.env.NODE_ENV === "production";

  const validate = (raw: string | undefined): string | null => {
    if (!raw) return null;
    try {
      const parsed = new URL(raw.trim());
      // Both the bare domain and www reach the site; links use one of them.
      if (parsed.hostname === site.domain) return site.url;
      const isLocal =
        parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
      if (parsed.protocol === "https:") return parsed.origin;
      if (!isProd && parsed.protocol === "http:" && isLocal) return parsed.origin;
      return null;
    } catch {
      return null;
    }
  };

  const explicit = validate(process.env.NEXT_PUBLIC_SITE_URL);
  if (explicit) return explicit;

  // On production prefer the public domain: VERCEL_URL is the per-deployment
  // address, which sits behind Vercel's login. A buyer returning from payment
  // would land on a sign-in page instead of their confirmation.
  const vercelHost =
    (isLiveDeployment() && process.env.VERCEL_PROJECT_PRODUCTION_URL) ||
    process.env.VERCEL_URL;
  const vercel = vercelHost
    ? validate(`https://${vercelHost.replace(/^https?:\/\//, "")}`)
    : null;
  if (vercel) return vercel;

  return isProd ? site.url : "http://localhost:3100";
}
