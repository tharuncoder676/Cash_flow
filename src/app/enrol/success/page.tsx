import type { Metadata } from "next";
import { Container, Eyebrow, ButtonLink } from "@/components/primitives";
import InteractiveReceipt, {
  type ReceiptData,
} from "@/components/InteractiveReceipt";
import { getStripe, paymentsConfigured } from "@/lib/stripe";
import { findEnrolmentBySession, type Enrolment } from "@/lib/enrolments";
import { cohortStartLabel, formatUSD } from "@/lib/pricing";
import {
  describeError,
  isValidStripeSessionId,
  maskEmail,
} from "@/lib/security";
import { cohort, contact, pricing, site, whatsappUrl } from "@/content/course";

export const metadata: Metadata = {
  title: "Payment confirmation & Member Pass",
  robots: { index: false, follow: false },
  // The address of this page is what unlocks it; never send it anywhere.
  referrer: "no-referrer",
};

export const dynamic = "force-dynamic";

type Status = "paid" | "processing" | "unpaid" | "revoked" | "unknown";

const EXPECTED_PRODUCT = "cash-flow-mastery-founding";

export default async function SuccessPage({
  searchParams,
}: {
  searchParams: Promise<{ session_id?: string }>;
}) {
  const { session_id: rawSessionId } = await searchParams;
  const sessionId = isValidStripeSessionId(rawSessionId)
    ? rawSessionId
    : undefined;

  let status: Status = "unknown";
  let email: string | null = null;
  let customerName: string | null = null;
  let amountLabel: string | null = null;
  let seatNumber: string | number | undefined = undefined;
  let tierLabel: string = pricing.foundingFive.label;
  let createdTimestampMs: number | null = null;

  if (sessionId && paymentsConfigured()) {
    try {
      const session = await getStripe().checkout.sessions.retrieve(sessionId);

      // Verify this Stripe session belongs to Cash Flow Mastery.
      if (session.metadata?.product === EXPECTED_PRODUCT) {
        email =
          session.customer_details?.email ?? session.customer_email ?? null;
        customerName = session.customer_details?.name ?? null;
        if (typeof session.created === "number") {
          createdTimestampMs = session.created * 1000;
        }

        if (session.payment_status === "paid") {
          status = "paid";
          if (session.amount_total != null) {
            amountLabel = formatUSD(session.amount_total / 100);
            tierLabel =
              session.metadata?.tier === "founding_five" ||
              session.amount_total / 100 === pricing.foundingFive.amount
                ? pricing.foundingFive.label
                : pricing.foundingCohort.label;
          }
          if (session.metadata?.seatNumber) {
            seatNumber = session.metadata.seatNumber;
          }
        } else if (session.status === "complete") {
          // Finished, but the bank has not settled it yet.
          status = "processing";
        } else {
          // Still open, or expired without ever being paid.
          status = "unpaid";
        }
      }
    } catch {
      status = "unknown";
    }
  }

  // Someone who has just paid must not meet an error page because the
  // database is briefly unreachable; the webhook retries on its own.
  let enrolment: Enrolment | null = null;
  if (sessionId) {
    try {
      enrolment = await findEnrolmentBySession(sessionId);
    } catch (err) {
      console.error("[success] enrolment lookup failed —", describeError(err));
    }
  }
  if (enrolment) {
    if (enrolment.revokedAt) {
      status = "revoked";
    } else if (status === "unknown") {
      // Allows viewing an already-recorded receipt if Stripe lookup had a transient hiccup.
      status = "paid";
    }
    if (enrolment.name) customerName = enrolment.name;
    if (enrolment.email) email = enrolment.email;
    if (enrolment.amountMinor) {
      amountLabel = formatUSD(enrolment.amountMinor / 100);
    }
    if (enrolment.createdAt) {
      const parsed = Date.parse(enrolment.createdAt);
      if (Number.isFinite(parsed)) createdTimestampMs = parsed;
    }
  }

  if (status === "revoked") {
    return (
      <Shell eyebrow="Enrolment refunded" title="This place has been refunded">
        <p className="mt-6 text-[17px] leading-relaxed text-ink-400">
          This payment has been refunded in full and the cohort place is no
          longer active. If you believe this is a mistake, reply to Carl
          directly and we will review it the same day.
        </p>
        <div className="mt-9 flex flex-col gap-3 sm:flex-row">
          <ButtonLink href="/course">View the programme</ButtonLink>
          <ButtonLink href={`mailto:${site.contactEmail}`} variant="ghost">
            Email support
          </ButtonLink>
        </div>
      </Shell>
    );
  }

  if (status === "unknown" || status === "unpaid" || !sessionId) {
    return (
      <Shell
        eyebrow="Payment not completed"
        title={
          status === "unpaid"
            ? "That payment wasn’t finished"
            : "We couldn’t find that payment"
        }
      >
        <p className="mt-6 text-[17px] leading-relaxed text-ink-400">
          {status === "unpaid"
            ? "Your place isn’t reserved yet — nothing has been charged. You can pick up where you left off."
            : "This confirmation link isn’t valid. If you have been charged, forward the Stripe receipt and we will sort it out the same day."}
        </p>
        <div className="mt-9 flex flex-col gap-3 sm:flex-row">
          <ButtonLink href="/enrol">Back to checkout</ButtonLink>
          <ButtonLink href={`mailto:${site.contactEmail}`} variant="ghost">
            Email support
          </ButtonLink>
        </div>
      </Shell>
    );
  }

  // Payment not settled: no "place confirmed", and no receipt or member pass.
  if (status === "processing") {
    return (
      <Shell eyebrow="Payment processing" title="Your payment is being confirmed">
        <p className="mt-6 text-[17px] leading-relaxed text-ink-400">
          Your bank is still confirming this payment, which can take a few
          hours. Your place is confirmed once it clears, and we will email you
          then. Please do not pay again.
        </p>
        <div className="mt-9 flex flex-col gap-3 sm:flex-row">
          <ButtonLink href={`mailto:${site.contactEmail}`} variant="ghost">
            Email support
          </ButtonLink>
        </div>
      </Shell>
    );
  }

  const displayDate = createdTimestampMs
    ? new Date(createdTimestampMs).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "Confirmed";

  const receiptData: ReceiptData = {
    orderId: enrolment?.id ?? `CFM-${sessionId.slice(-10).toUpperCase()}`,
    sessionReference: sessionId.slice(-8).toUpperCase(),
    email: email ? maskEmail(email) : null,
    name: customerName,
    tierName: tierLabel,
    amountFormatted: amountLabel ?? formatUSD(pricing.foundingFive.amount),
    dateFormatted: displayDate,
    seatNumber,
    cohortStart: cohortStartLabel(),
    currency: pricing.currency,
  };

  return (
    <Shell
      eyebrow={cohortStartLabel()}
      title={
        <>
          You’re in.
          <br />
          <span className="italic text-gold-600">Place confirmed.</span>
        </>
      }
    >
      <p className="mt-7 text-[17px] leading-relaxed text-ink-400">
        {`Thank you. Your place in the ${site.name} founding cohort is secured${
          amountLabel ? ` (${amountLabel} paid)` : ""
        }.`}
      </p>

      {email && (
        <p className="mt-2 text-[15px] leading-relaxed text-ink-400">
          An official confirmation receipt has also been dispatched to{" "}
          <span className="font-medium text-ink-900">{maskEmail(email)}</span>.
        </p>
      )}

      {/* Interactive Digital Receipt & Member Pass */}
      <InteractiveReceipt data={receiptData} />

      {/* What happens next -------------------------------------------- */}
      <ol className="mt-12 divide-y divide-ink-700/12 border-y border-ink-700/12">
        {[
          {
            t: "Check your inbox",
            b: "Your receipt and a welcome email from Carl arrive within a few minutes. If nothing lands, check spam before emailing us.",
          },
          {
            t: "Take the diagnostic",
            b: "The welcome email has the curriculum, a calendar file and a link to the Cash Visibility Diagnostic. Run the diagnostic before week 1. It sets your baseline.",
          },
          {
            t: "Put the live sessions in your diary",
            b: `${cohort.liveSession.cadence}, ${cohort.liveSession.duration}, Tuesdays 23 February, 2 March, 9 March and 16 March 2027, at ${cohort.liveSession.times}. ${cohort.liveSession.clockChange} Joining links come by email before the cohort starts.`,
          },
          {
            t: "Bring your own numbers",
            b: "The course only works on real figures. Have your bank balance, sales ledger and supplier balances to hand for week 1.",
          },
        ].map((step, i) => (
          <li key={step.t} className="flex gap-6 py-6">
            <span className="font-mono text-[11px] tracking-[0.15em] text-gold-700">
              {String(i + 1).padStart(2, "0")}
            </span>
            <div>
              <h2 className="font-display text-xl text-ink-900">{step.t}</h2>
              <p className="mt-2 text-[15px] leading-relaxed text-ink-400">
                {step.b}
              </p>
            </div>
          </li>
        ))}
      </ol>

      {!enrolment && (
        <p className="mt-8 rounded-xs border border-ink-700/12 bg-paper-200/60 p-5 text-[14px] leading-relaxed text-ink-400">
          Your payment has gone through and your enrolment is being confirmed
          in the background. Nothing more is needed from you — the welcome
          email follows shortly.
        </p>
      )}

      <p className="mt-10 text-[14px] leading-relaxed text-ink-400">
        Anything not right? Email{" "}
        <a
          href={`mailto:${contact.email}`}
          className="text-gold-700 underline underline-offset-4"
        >
          {contact.email}
        </a>{" "}
        or message{" "}
        <a
          href={whatsappUrl(
            `Hi Carl — I've just booked a place on ${site.name}.`,
          )}
          target="_blank"
          rel="noopener noreferrer"
          className="text-gold-700 underline underline-offset-4"
        >
          {contact.phone} on WhatsApp
        </a>
        . {contact.hours}.
      </p>
    </Shell>
  );
}

function Shell({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="bg-paper-200 py-20 sm:py-28">
      <Container width="narrow">
        <Eyebrow className="mb-6">{eyebrow}</Eyebrow>
        <h1 className="font-display text-[2.6rem] leading-[1.12] tracking-[-0.025em] text-ink-900 sm:text-5xl lg:text-[3.4rem]">
          {title}
        </h1>
        {children}
      </Container>
    </div>
  );
}
