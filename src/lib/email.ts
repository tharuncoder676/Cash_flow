import "server-only";
import { carl, contact, curriculumPdf, site } from "@/content/course";
import { isValidEmail } from "@/lib/leads";
import {
  describeError,
  escapeHtml,
  sanitizeHtmlFragment,
  stripCrlf,
} from "@/lib/security";
import { getSiteUrl } from "@/lib/stripe";

/**
 * Resend Email Infrastructure.
 *
 * Uses native fetch with explicit timeouts to interact with the Resend REST API.
 * All dynamic fields are HTML-escaped and CRLF-stripped before dispatch.
 */

const RESEND_API_URL = "https://api.resend.com/emails";
const FETCH_TIMEOUT_MS = 15_000;

function getApiKey(): string | null {
  return process.env.RESEND_API_KEY ?? null;
}

function getFromAddress(): string {
  const configured = process.env.EMAIL_FROM?.trim();
  if (configured) return stripCrlf(configured);
  return `${carl.name} <${contact.email}>`;
}

export type EnrolmentEmailProps = {
  to: string;
  name?: string | null;
  enrolmentId: string;
  tier: string;
  amountMinor: number;
  currency: string;
};

/**
 * Sends a confirmation & onboarding email to a newly enrolled founding student.
 */
export async function sendEnrolmentConfirmationEmail(
  props: EnrolmentEmailProps,
): Promise<{ success: boolean; id?: string; error?: string }> {
  const apiKey = getApiKey();
  if (!apiKey) {
    console.warn(
      "[email] RESEND_API_KEY is not configured — skipping automated welcome email.",
    );
    return { success: false, error: "RESEND_API_KEY not set" };
  }

  const recipient = stripCrlf(props.to).toLowerCase();
  if (!isValidEmail(recipient)) {
    console.warn("[email] Refusing to send welcome email to invalid address");
    return { success: false, error: "Invalid recipient email" };
  }

  const safeCurrency = /^[A-Z]{3}$/.test(props.currency.toUpperCase())
    ? props.currency.toUpperCase()
    : "USD";

  const amountFormatted = (props.amountMinor / 100).toLocaleString("en-US", {
    style: "currency",
    currency: safeCurrency,
  });

  const safeStudentName = escapeHtml(props.name?.trim() || "Founding Member");
  const safeEnrolmentId = escapeHtml(stripCrlf(props.enrolmentId));
  const safeTier = escapeHtml(stripCrlf(props.tier).replace(/_/g, " ").toUpperCase());
  const safeAmount = escapeHtml(amountFormatted);
  const safeCurriculumUrl = escapeHtml(`${getSiteUrl()}${curriculumPdf.href}`);
  const safeContactEmail = escapeHtml(contact.email);
  const safeContactPhone = escapeHtml(contact.phone);
  const safeBrandName = escapeHtml(site.name);
  const safeParentName = escapeHtml(site.parentBrand.name);
  const safeCarlName = escapeHtml(carl.name);

  const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Welcome to ${safeBrandName}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #050e24; color: #fbf8f1; margin: 0; padding: 30px 15px; }
    .card { max-width: 600px; margin: 0 auto; background-color: #0a1631; border: 1px solid rgba(212,162,76,0.3); border-radius: 4px; overflow: hidden; }
    .header { background-color: #050e24; padding: 24px 30px; border-bottom: 1px solid rgba(212,162,76,0.25); text-align: left; }
    .brand { color: #fbf8f1; font-size: 20px; font-weight: bold; }
    .brand-gold { color: #d4a24c; font-style: italic; }
    .content { padding: 32px 30px; line-height: 1.65; color: #ebe2ce; }
    .h1 { color: #fbf8f1; font-size: 24px; margin-top: 0; margin-bottom: 16px; }
    .badge { display: inline-block; background: rgba(212,162,76,0.15); color: #e8bc6c; border: 1px solid rgba(212,162,76,0.3); padding: 4px 10px; font-size: 11px; font-family: monospace; text-transform: uppercase; border-radius: 2px; margin-bottom: 20px; }
    .receipt-box { background: #050e24; border: 1px solid rgba(251,248,241,0.1); padding: 20px; border-radius: 2px; margin: 24px 0; font-family: monospace; font-size: 13px; }
    .receipt-row { display: flex; justify-content: space-between; margin-bottom: 8px; color: #ddd0b4; }
    .receipt-total { border-top: 1px dashed rgba(212,162,76,0.4); padding-top: 10px; margin-top: 10px; font-weight: bold; color: #fbf8f1; }
    .btn { display: inline-block; background: #d4a24c; color: #050e24; font-weight: bold; text-decoration: none; padding: 14px 28px; border-radius: 2px; text-transform: uppercase; font-size: 12px; letter-spacing: 0.1em; margin: 20px 0; }
    .footer { padding: 24px 30px; background: #050e24; border-top: 1px solid rgba(251,248,241,0.08); font-size: 12px; color: #5b6788; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <span class="brand">Cash Flow <span class="brand-gold">Mastery</span></span>
    </div>
    <div class="content">
      <span class="badge">Founding Cohort Confirmed</span>
      <h1 class="h1">Welcome, ${safeStudentName}.</h1>
      <p>Your place in the founding cohort of <strong>${safeBrandName}</strong> is officially secured and recorded on our ledger.</p>

      <div class="receipt-box">
        <div class="receipt-row"><span>MEMBER REF:</span><span>${safeEnrolmentId}</span></div>
        <div class="receipt-row"><span>COHORT TIER:</span><span>${safeTier}</span></div>
        <div class="receipt-row"><span>PAYMENT STATUS:</span><span>PAID IN FULL</span></div>
        <div class="receipt-row receipt-total"><span>TOTAL INVESTMENT:</span><span>${safeAmount}</span></div>
      </div>

      <h3 style="color: #fbf8f1; margin-top: 24px; font-size: 16px;">Next Steps &amp; Preparation:</h3>
      <ol style="padding-left: 20px; color: #ddd0b4;">
        <li style="margin-bottom: 10px;"><strong>Calendar Invitations:</strong> You will receive calendar and live-session links for all 4 weekly sessions prior to our kickoff date.</li>
        <li style="margin-bottom: 10px;"><strong>Course Curriculum:</strong> Download the full four-week programme overview below.</li>
        <li style="margin-bottom: 10px;"><strong>Direct Access:</strong> Reply to this email or message Carl directly with any pre-cohort questions.</li>
      </ol>

      <p style="text-align: center;">
        <a href="${safeCurriculumUrl}" class="btn">Download Programme Curriculum (PDF)</a>
      </p>

      <p style="margin-top: 30px; font-size: 14px; color: #ddd0b4;">
        I look forward to working through your numbers together and giving you complete forward visibility over your cash.
      </p>
      <p style="font-size: 14px; color: #fbf8f1; margin-bottom: 0;">
        <strong>${safeCarlName}</strong><br />
        <span style="color: #d4a24c; font-size: 12px;">${safeParentName} · UAE</span>
      </p>
    </div>
    <div class="footer">
      © ${new Date().getFullYear()} ${safeBrandName} by ${safeParentName}. All rights reserved.<br />
      Need assistance? Contact <a href="mailto:${safeContactEmail}" style="color: #d4a24c;">${safeContactEmail}</a> or WhatsApp ${safeContactPhone}.
    </div>
  </div>
</body>
</html>
  `;

  try {
    const res = await fetch(RESEND_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        // Resend drops a repeat, so a retry cannot send a second welcome.
        "Idempotency-Key": `welcome/${stripCrlf(props.enrolmentId)}`,
      },
      body: JSON.stringify({
        from: getFromAddress(),
        to: [recipient],
        subject: stripCrlf(
          `Welcome to ${site.name} — Founding Cohort Confirmation (${props.enrolmentId})`,
        ),
        html,
      }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });

    if (!res.ok) {
      // Status only: the response body can repeat the recipient's address.
      console.error("[email] Resend API error:", res.status);
      return { success: false, error: `Resend HTTP ${res.status}` };
    }

    const data = (await res.json()) as { id?: string };
    console.info(`[email] Welcome email delivered (ID: ${data.id ?? "unknown"})`);
    return { success: true, id: data.id };
  } catch (err) {
    console.error("[email] Failed to send welcome email —", describeError(err));
    return { success: false, error: "Dispatch failed" };
  }
}

/**
 * Tells the site owner about a payment that needs a person to look at it.
 *
 * Holds Stripe references only, never customer details: those are one click
 * away in the Stripe dashboard, behind its login. Never throws, because an
 * alert that fails must not change how the payment itself is handled.
 */
export async function sendPaymentAlert(
  reason: string,
  reference: string,
): Promise<void> {
  console.error(`[payment-alert] ${reason} — ${reference}`);
  const apiKey = getApiKey();
  if (!apiKey) return;

  try {
    const res = await fetch(RESEND_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `alert/${reference}/${reason}`.slice(0, 256),
      },
      body: JSON.stringify({
        from: getFromAddress(),
        to: [contact.email],
        subject: stripCrlf(`Payment needs review — ${reason}`),
        text: `${reason}\n\nStripe reference: ${reference}\n\nOpen the Stripe dashboard and search for this reference.`,
      }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) console.error("[payment-alert] email failed:", res.status);
  } catch (err) {
    console.error("[payment-alert] email failed —", describeError(err));
  }
}

/**
 * Broadcasts an email to a vetted list of consenting recipients.
 */
export async function sendEmailBroadcast(props: {
  recipients: string[];
  subject: string;
  htmlContent: string;
}): Promise<{ total: number; sent: number; errors: number }> {
  const apiKey = getApiKey();
  if (!apiKey) {
    throw new Error("RESEND_API_KEY is not configured.");
  }

  const safeSubject = stripCrlf(props.subject).slice(0, 200);
  // The consent wording promises an unsubscribe in every email.
  const unsubscribe = `mailto:${contact.email}?subject=Unsubscribe`;
  const safeHtml = `${sanitizeHtmlFragment(props.htmlContent)}
<p style="margin-top:32px;font-size:12px;color:#5b6788">${escapeHtml(site.name)} · <a href="${escapeHtml(unsubscribe)}">Unsubscribe</a></p>`;
  const validRecipients = props.recipients.filter((r) => isValidEmail(r));

  let sent = 0;
  let errors = 0;

  for (const recipient of validRecipients) {
    try {
      const res = await fetch(RESEND_API_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: getFromAddress(),
          to: [recipient],
          subject: safeSubject,
          html: safeHtml,
          headers: { "List-Unsubscribe": `<${unsubscribe}>` },
        }),
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });

      if (res.ok) sent++;
      else errors++;
    } catch {
      errors++;
    }
  }

  return { total: validRecipients.length, sent, errors };
}
