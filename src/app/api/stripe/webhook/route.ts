import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { getStripe, isLiveDeployment, stripeMode } from "@/lib/stripe";
import {
  countEnrolments,
  recordEnrolment,
  revokeEnrolmentByPaymentIntent,
} from "@/lib/enrolments";
import { sendEnrolmentConfirmationEmail, sendPaymentAlert } from "@/lib/email";
import { isValidEmail } from "@/lib/leads";
import { toMinorUnits, type Tier } from "@/lib/pricing";
import { pricing } from "@/content/course";
import {
  NO_STORE_HEADERS,
  RequestBodyError,
  describeError,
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

function idOf(ref: string | { id: string } | null | undefined): string | null {
  return typeof ref === "string" ? ref : (ref?.id ?? null);
}

/**
 * Whether the money has already gone back, asked of Stripe directly.
 *
 * Stripe does not deliver events in order, and retries can arrive days later.
 * If `charge.refunded` lands first there is no enrolment to revoke yet, and
 * the late "completed" event would then grant a place that was refunded.
 */
async function isAlreadyReversed(paymentIntentId: string): Promise<boolean> {
  try {
    const intent = await getStripe().paymentIntents.retrieve(paymentIntentId, {
      expand: ["latest_charge"],
    });
    const charge = intent.latest_charge;
    return Boolean(charge && typeof charge !== "string" && charge.refunded);
  } catch (err) {
    // A restricted key may lack read access here. The event is signed and says
    // paid, so honour it rather than lock out every buyer. Anything else
    // (network, Stripe outage) is thrown so that Stripe retries.
    if ((err as { type?: string }).type === "StripePermissionError") {
      console.warn(
        "[webhook] key cannot read PaymentIntents/Charges — refund check skipped",
      );
      return false;
    }
    throw err;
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
    console.error("[webhook] signature verification failed —", (err as Error).name);
    return NextResponse.json(
      { error: "invalid signature" },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  // A test-mode event must never create or revoke a real place.
  const expectedLive = isLiveDeployment() || stripeMode() === "live";
  if (event.livemode !== expectedLive) {
    console.warn(`[webhook] ignoring ${event.type}: wrong Stripe mode`);
    return NextResponse.json({ received: true }, { headers: NO_STORE_HEADERS });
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
          await sendPaymentAlert("Paid in an unexpected currency; no place granted", session.id);
          break;
        }

        const rawTier = session.metadata?.tier as Tier | undefined;
        const tier: Tier =
          rawTier && ALLOWED_TIERS.has(rawTier) ? rawTier : "founding_cohort";

        const amountMinor = session.amount_total ?? 0;
        const minAmount = minExpectedMinorForTier(tier);
        if (!Number.isInteger(amountMinor) || amountMinor < minAmount) {
          await sendPaymentAlert("Paid less than the price; no place granted", session.id);
          break;
        }

        const rawEmail =
          session.customer_details?.email ?? session.customer_email ?? "";
        if (!isValidEmail(rawEmail)) {
          await sendPaymentAlert("Paid without a usable email; no place granted", session.id);
          break;
        }

        const paymentIntentId = idOf(session.payment_intent);
        if (paymentIntentId && (await isAlreadyReversed(paymentIntentId))) {
          console.warn(
            `[webhook] session ${session.id} was already refunded — no access granted`,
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
          stripePaymentIntentId: paymentIntentId,
        });

        if (created) {
          console.info(
            `[webhook] enrolled ${enrolment.id} (${enrolment.tier}, ${enrolment.currency} ${enrolment.amountMinor / 100})`,
          );

          // Two people can be paying for the last place at once. Whoever paid
          // keeps the record; a person decides who to refund.
          try {
            if ((await countEnrolments()) > pricing.cohortCapacity) {
              await sendPaymentAlert("Cohort oversold; refund or move this buyer", session.id);
            }
          } catch (countErr) {
            console.error("[webhook] oversell check failed —", describeError(countErr));
          }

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
              "[webhook] Failed to dispatch welcome email —",
              describeError(emailErr),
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

        const paymentIntentId = idOf(charge.payment_intent);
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
        await sendPaymentAlert("Card dispute opened; reply in Stripe before the deadline", dispute.id);
        break;
      }

      case "charge.dispute.closed": {
        const dispute = event.data.object;
        if (dispute.status === "lost") {
          const paymentIntentId = idOf(dispute.payment_intent);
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
    console.error(`[webhook] handler failed for ${event.type} —`, describeError(err));
    return NextResponse.json(
      { error: "handler failed" },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }

  return NextResponse.json({ received: true }, { headers: NO_STORE_HEADERS });
}
