import "server-only";
import Stripe from "stripe";
import { site } from "@/content/course";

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

/** True when payments are configured; lets the UI degrade to the waitlist. */
export function paymentsConfigured(): boolean {
  return Boolean(
    process.env.STRIPE_SECRET_KEY &&
      process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY,
  );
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

  const vercel = process.env.VERCEL_URL
    ? validate(`https://${process.env.VERCEL_URL.replace(/^https?:\/\//, "")}`)
    : null;
  if (vercel) return vercel;

  return isProd ? site.url : "http://localhost:3100";
}
