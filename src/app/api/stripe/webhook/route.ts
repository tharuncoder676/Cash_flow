import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { getStripe } from "@/lib/stripe";
import {
  recordEnrolment,
  revokeEnrolmentByPaymentIntent,
} from "@/lib/enrolments";
import { sendEnrolmentConfirmationEmail } from "@/lib/email";
import { isValidEmail } from "@/lib/leads";
import { toMinorUnits, type Tier } from "@/lib/pricing";
import { pricing } from "@/content/course";
import {
  NO_STORE_HEADERS,
  RequestBodyError,
  isValidStripeSessionId,
  readRawBody,
  sanitizeString,
} from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_WEBHOOK_BYTES = 256 * 1024;
const EXPECTED_PRODUCT = "cash-flow-mastery-founding";
const ALLOWED_TIERS = new Set<Tier>([
  "founding_five",
  "founding_cohort",
  "founding",
  "standard",
]);

function minExpectedMinorForTier(tier: Tier): number {
  switch (tier) {
    case "founding_five":
    case "founding":
      return toMinorUnits(pricing.foundingFive.amount);
    case "founding_cohort":
    case "standard":
      return toMinorUnits(pricing.foundingCohort.amount);
  }
}

/**
 * Stripe webhook — the single authoritative source of truth for course access.
 *
 * Security invariants enforced here:
 * - Stream-capped raw payload reading before HMAC signature verification
 * - Cryptographic `stripe-signature` verification (including timestamp tolerance)
 * - Strict product, mode, currency, tier allowlist, and minimum paid amount checks
 * - Database-enforced idempotency on `stripe_session_id`
 * - Automatic revocation on full refunds and lost chargeback disputes
 */
export async function POST(request: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    console.error("[webhook] STRIPE_WEBHOOK_SECRET is not set");
    return NextResponse.json(
      { error: "not configured" },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature || signature.length > 2048) {
    return NextResponse.json(
      { error: "missing signature" },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  let payload: string;
  try {
    payload = await readRawBody(request, MAX_WEBHOOK_BYTES);
  } catch (err) {
    const status = err instanceof RequestBodyError ? err.status : 400;
    return NextResponse.json(
      { error: status === 413 ? "payload too large" : "invalid payload" },
      { status, headers: NO_STORE_HEADERS },
    );
  }

  let event: Stripe.Event;
  try {
    event = getStripe().webhooks.constructEvent(payload, signature, secret);
  } catch (err) {
    console.error("[webhook] signature verification failed", err);
    return NextResponse.json(
      { error: "invalid signature" },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const session = event.data.object;

        // Ignore Stripe Checkout sessions from unrelated products on the same account.
        if (session.metadata?.product !== EXPECTED_PRODUCT) {
          console.info(
            `[webhook] ignoring session ${session.id} for unrelated product (${session.metadata?.product ?? "none"})`,
          );
          break;
        }

        if (session.mode !== "payment" || session.payment_status !== "paid") {
          console.info(
            `[webhook] session ${session.id} not paid (${session.mode}/${session.payment_status}) — no access granted`,
          );
          break;
        }

        if (!isValidStripeSessionId(session.id)) {
          console.warn(`[webhook] rejected malformed session id`);
          break;
        }

        const currency = (session.currency ?? "").toUpperCase();
        if (currency !== pricing.currency.toUpperCase()) {
          console.error(
            `[webhook] currency mismatch on session ${session.id}: expected ${pricing.currency}, got ${currency}`,
          );
          break;
        }

        const rawTier = session.metadata?.tier as Tier | undefined;
        const tier: Tier =
          rawTier && ALLOWED_TIERS.has(rawTier) ? rawTier : "founding_cohort";

        const amountMinor = session.amount_total ?? 0;
        const minAmount = minExpectedMinorForTier(tier);
        if (!Number.isInteger(amountMinor) || amountMinor < minAmount) {
          console.error(
            `[webhook] underpayment/amount anomaly on session ${session.id}: received ${amountMinor}, expected >= ${minAmount}`,
          );
          break;
        }

        const rawEmail =
          session.customer_details?.email ?? session.customer_email ?? "";
        if (!isValidEmail(rawEmail)) {
          console.error(
            `[webhook] session ${session.id} missing valid customer email — manual review required`,
          );
          break;
        }

        const { created, enrolment } = await recordEnrolment({
          email: rawEmail.trim().toLowerCase(),
          name: sanitizeString(session.customer_details?.name, 120),
          company: null,
          tier,
          amountMinor,
          currency,
          stripeSessionId: session.id,
          stripePaymentIntentId:
            typeof session.payment_intent === "string"
              ? session.payment_intent
              : (session.payment_intent?.id ?? null),
        });

        if (created) {
          console.info(
            `[webhook] enrolled ${enrolment.id} (${enrolment.tier}, ${enrolment.currency} ${enrolment.amountMinor / 100})`,
          );

          try {
            await sendEnrolmentConfirmationEmail({
              to: enrolment.email,
              name: enrolment.name,
              enrolmentId: enrolment.id,
              tier: enrolment.tier,
              amountMinor: enrolment.amountMinor,
              currency: enrolment.currency,
            });
          } catch (emailErr) {
            console.error(
              "[webhook] Failed to dispatch welcome email",
              emailErr,
            );
          }
        }
        break;
      }

      case "checkout.session.async_payment_failed":
      case "checkout.session.expired": {
        const session = event.data.object;
        console.info(
          `[webhook] session ${session.id} ${event.type} — no access granted`,
        );
        break;
      }

      case "charge.refunded": {
        const charge = event.data.object;
        if (!charge.refunded) {
          console.info(`[webhook] partial refund on ${charge.id} — place kept`);
          break;
        }

        const paymentIntentId =
          typeof charge.payment_intent === "string"
            ? charge.payment_intent
            : (charge.payment_intent?.id ?? null);
        if (!paymentIntentId) {
          console.warn(`[webhook] refund ${charge.id} has no payment intent`);
          break;
        }

        const revoked = await revokeEnrolmentByPaymentIntent(paymentIntentId);
        console.info(
          revoked
            ? `[webhook] full refund — place withdrawn for ${revoked.id}`
            : `[webhook] full refund ${charge.id} — no matching enrolment`,
        );
        break;
      }

      case "charge.dispute.created": {
        const dispute = event.data.object;
        console.warn(
          `[webhook] DISPUTE OPENED (${dispute.id}, reason=${dispute.reason}, status=${dispute.status})`,
        );
        break;
      }

      case "charge.dispute.closed": {
        const dispute = event.data.object;
        if (dispute.status === "lost") {
          const paymentIntentId =
            typeof dispute.payment_intent === "string"
              ? dispute.payment_intent
              : (dispute.payment_intent?.id ?? null);
          if (paymentIntentId) {
            const revoked =
              await revokeEnrolmentByPaymentIntent(paymentIntentId);
            console.warn(
              revoked
                ? `[webhook] lost dispute ${dispute.id} — place revoked for ${revoked.id}`
                : `[webhook] lost dispute ${dispute.id} — no matching enrolment`,
            );
          }
        }
        break;
      }

      default:
        break;
    }
  } catch (err) {
    // Return 500 so Stripe retries — recordEnrolment is idempotent on session id.
    console.error(`[webhook] handler failed for ${event.type}`, err);
    return NextResponse.json(
      { error: "handler failed" },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }

  return NextResponse.json({ received: true }, { headers: NO_STORE_HEADERS });
}
