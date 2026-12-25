import { NextResponse } from "next/server";
import {
  enrolmentOpen,
  getStripe,
  getSiteUrl,
  paymentsConfigured,
} from "@/lib/stripe";
import { countEnrolments } from "@/lib/enrolments";
import { resolveSeats, toMinorUnits, cohortStartLabel } from "@/lib/pricing";
import { pricing, site, included } from "@/content/course";
import { isValidEmail } from "@/lib/leads";
import {
  NO_STORE_HEADERS,
  RequestBodyError,
  clientIp,
  describeError,
  isJsonContentType,
  isSameOrigin,
  rateLimit,
  readJsonBody,
} from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Stripe Checkout minimum expiration window (30 minutes) limits stale-tier oversell windows. */
const CHECKOUT_EXPIRY_SECONDS = 30 * 60;

/**
 * Create an embedded Checkout Session for one place in the founding cohort.
 *
 * The price is resolved exclusively on the server from live paid enrolments.
 * Client payloads can never influence price, currency, product, or seat count.
 */
export async function POST(request: Request) {
  if (!paymentsConfigured()) {
    return NextResponse.json(
      { error: "Payments are not configured yet." },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  if (!enrolmentOpen()) {
    return NextResponse.json(
      { error: "Enrolment is not open yet." },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  if (!isSameOrigin(request)) {
    return NextResponse.json(
      { error: "Forbidden." },
      { status: 403, headers: NO_STORE_HEADERS },
    );
  }

  if (!isJsonContentType(request)) {
    return NextResponse.json(
      { error: "Unsupported media type." },
      { status: 415, headers: NO_STORE_HEADERS },
    );
  }

  const ip = clientIp(request);
  const ipLimited = rateLimit(`checkout:ip:${ip}`, 10, 10 * 60_000);
  if (!ipLimited.ok) {
    return NextResponse.json(
      { error: "Too many attempts. Please wait a few minutes and try again." },
      {
        status: 429,
        headers: {
          ...NO_STORE_HEADERS,
          "Retry-After": String(ipLimited.retryAfterSeconds),
        },
      },
    );
  }

  // Backstop against distributed session-minting floods. Kept far above real
  // demand: a low ceiling would let a handful of clients shut checkout for all.
  const globalLimited = rateLimit("checkout:global", 300, 10 * 60_000);
  if (!globalLimited.ok) {
    return NextResponse.json(
      { error: "Checkout is temporarily busy. Please try again in a moment." },
      {
        status: 429,
        headers: {
          ...NO_STORE_HEADERS,
          "Retry-After": String(globalLimited.retryAfterSeconds),
        },
      },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(request, 2_000);
  } catch (err) {
    const status = err instanceof RequestBodyError ? err.status : 400;
    return NextResponse.json(
      { error: "Invalid request." },
      { status, headers: NO_STORE_HEADERS },
    );
  }

  // Require explicit terms confirmation from the UI before creating a Stripe session.
  if (body.termsAccepted !== true) {
    return NextResponse.json(
      { error: "Please accept the terms and policies before proceeding to payment." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  let email: string | undefined;
  if (body.email !== undefined && body.email !== null && body.email !== "") {
    if (!isValidEmail(body.email)) {
      return NextResponse.json(
        { error: "Please enter a valid email address." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    email = body.email.trim().toLowerCase();
  }

  // Never sell without a live count: it decides both the price and capacity.
  let taken: number;
  try {
    taken = await countEnrolments();
  } catch (err) {
    console.error("[checkout] seat count unavailable —", describeError(err));
    return NextResponse.json(
      { error: "Checkout is temporarily unavailable. You have not been charged." },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }
  const seats = resolveSeats(taken);

  if (seats.soldOut) {
    return NextResponse.json(
      { error: "sold_out", waitlistUrl: "/waitlist" },
      { status: 409, headers: NO_STORE_HEADERS },
    );
  }

  const stripe = getStripe();
  const siteUrl = getSiteUrl();
  const expectedAmountMinor = toMinorUnits(seats.amount);
  const expiresAt = Math.floor(Date.now() / 1000) + CHECKOUT_EXPIRY_SECONDS;

  const description = [
    `${cohortStartLabel()}.`,
    `${pricing.paymentTerms}`,
    `Includes: ${included.slice(0, 4).map((i) => i.title.toLowerCase()).join(", ")} and more.`,
  ].join(" ");

  try {
    const session = await stripe.checkout.sessions.create({
      ui_mode: "embedded_page",
      mode: "payment",
      expires_at: expiresAt,
      return_url: `${siteUrl}/enrol/success?session_id={CHECKOUT_SESSION_ID}`,
      customer_email: email,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: pricing.currency.toLowerCase(),
            unit_amount: expectedAmountMinor,
            product_data: {
              name: `${site.name} — founding cohort`,
              description,
            },
          },
        },
      ],
      // Verified by the Stripe webhook before granting access.
      metadata: {
        product: "cash-flow-mastery-founding",
        tier: seats.tier,
        seatNumber: String(taken + 1),
        expectedAmountMinor: String(expectedAmountMinor),
        currency: pricing.currency.toUpperCase(),
      },
      payment_intent_data: {
        description: `${site.name} founding cohort — place ${taken + 1}`,
        metadata: {
          product: "cash-flow-mastery-founding",
          tier: seats.tier,
          seatNumber: String(taken + 1),
        },
      },
      consent_collection: { terms_of_service: "required" },
      custom_text: {
        terms_of_service_acceptance: {
          message: `I accept the [course terms of sale](${siteUrl}/legal/terms), [refund policy](${siteUrl}/legal/refunds), [privacy policy](${siteUrl}/legal/privacy), and [training disclaimer](${siteUrl}/legal/disclaimer).`,
        },
        submit: { message: pricing.paymentTerms },
      },
    });

    return NextResponse.json(
      {
        clientSecret: session.client_secret,
        tier: seats.tier,
        amount: seats.amount,
        currency: pricing.currency,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (err) {
    console.error("[checkout] failed to create session —", describeError(err));
    return NextResponse.json(
      { error: "Could not start checkout. Please try again." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
