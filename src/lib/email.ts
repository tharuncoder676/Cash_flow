import "server-only";
import { carl, cohort, contact, curriculumPdf, site } from "@/content/course";
import {
  MAX_SCORE,
  answerOptions,
  focusCopy,
  questions,
  scoreDiagnostic,
} from "@/content/diagnostic";
import { isValidEmail, type LeadSource } from "@/lib/leads";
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

/* ------------------------------------------------------------------ */
/* Sign-up emails                                                      */
/* ------------------------------------------------------------------ */

/** Whether sign-up emails can go out at all, so forms never promise one. */
export function emailConfigured(): boolean {
  return Boolean(getApiKey());
}

export type LeadEmailProps = {
  leadId: string;
  to: string;
  source: LeadSource;
  /** Shown to Carl only. Never placed in the visitor's email. */
  name: string | null;
  company: string | null;
  marketingConsent: boolean;
  /** Diagnostic answers by question id, already checked by the caller. */
  answers: Record<string, number> | null;
  /** Forecast figures, already sanitised JSON. */
  context: string | null;
};

type Copy = { subject: string; heading: string; html: string; text: string };

const P = 'style="margin:0 0 16px;font-size:16px;line-height:1.6;color:#35425f"';

function paragraphs(lines: string[]): Pick<Copy, "html" | "text"> {
  return {
    html: lines.map((l) => `<p ${P}>${escapeHtml(l)}</p>`).join(""),
    text: lines.join("\n\n"),
  };
}

function waitlistCopy(): Copy {
  return {
    subject: `You’re on the ${site.name} waitlist`,
    heading: "You’re on the priority list.",
    ...paragraphs([
      "Thank you for joining the founding cohort waitlist. You will get the payment link before enrolment opens publicly.",
      `The four live sessions with Carl are on Tuesdays: 23 February, 2 March, 9 March and 16 March 2027, at ${cohort.liveSession.times}.`,
      cohort.liveSession.clockChange,
      "Joining the waitlist does not reserve a place and costs nothing. If you have a question, just reply to this email.",
    ]),
  };
}

function diagnosticCopy(answers: Record<string, number> | null): Copy {
  const result = answers ? scoreDiagnostic(answers) : null;
  const intro = result
    ? paragraphs([
        `You scored ${result.total} out of ${MAX_SCORE}: ${result.band.label.toLowerCase()}. ${result.band.body}`,
        `Start with: ${focusCopy[result.focus].title}. ${focusCopy[result.focus].why}`,
      ])
    : paragraphs(["Thank you for taking the Cash Visibility Diagnostic."]);

  const rows = questions.map((q) => {
    const answer = answerOptions.find((o) => o.value === answers?.[q.id]);
    const good = q.good === "yes" ? 2 : 0;
    return {
      statement: q.statement,
      answer: answer?.label ?? "Not answered",
      warning: answer !== undefined && answer.value !== good,
    };
  });

  return {
    subject: "Your Cash Visibility Diagnostic",
    heading: result ? result.band.headline : "Your diagnostic worksheet.",
    html: `${intro.html}
<h2 style="margin:28px 0 12px;font-size:18px;color:#050e24">Your worksheet</h2>
<p ${P}>Work through the lines marked as a warning sign first, then answer all ten again in a month.</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse">${rows
      .map(
        (r, i) =>
          `<tr><td style="padding:12px 8px 12px 0;border-top:1px solid #ddd0b4;font-size:15px;line-height:1.5;color:#152246">${i + 1}. ${escapeHtml(r.statement)}</td><td style="padding:12px 0;border-top:1px solid #ddd0b4;font-size:14px;text-align:right;white-space:nowrap;color:${r.warning ? "#94351f" : "#2f6d55"}">${escapeHtml(r.answer)}${r.warning ? "<br>Warning sign" : ""}</td></tr>`,
      )
      .join("")}</table>`,
    text: `${intro.text}\n\nYour worksheet\n\n${rows
      .map(
        (r, i) =>
          `${i + 1}. ${r.statement}\n   ${r.answer}${r.warning ? " (warning sign)" : ""}`,
      )
      .join("\n")}`,
  };
}

function forecastCopy(context: string | null): Copy {
  let data: Record<string, unknown> = {};
  try {
    data = context ? (JSON.parse(context) as Record<string, unknown>) : {};
  } catch {
    // Fall through to the general wording.
  }
  const num = (key: string) => {
    const v = data[key];
    return typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null;
  };
  const week = num("lowWeek");
  const low = num("lowCash");
  const usd = (n: number) => `${n < 0 ? "-" : ""}USD ${Math.abs(n).toLocaleString("en-US")}`;

  return {
    subject: "Your 13-week cash forecast",
    heading:
      week !== null ? `Week ${week} is your tightest week.` : "Your forecast.",
    ...paragraphs([
      week !== null && low !== null
        ? `On the figures you entered, cash reaches its lowest point in week ${week}, at ${usd(low)}.`
        : "Thank you for trying the forecast.",
      "This is an illustration from four figures, not advice about your business. The full forecast you build on the programme uses your own receipts, suppliers, payroll and tax dates.",
      "If you want to talk it through, just reply to this email.",
    ]),
  };
}

async function send(
  key: string,
  message: Record<string, unknown>,
): Promise<boolean> {
  const apiKey = getApiKey();
  if (!apiKey) return false;
  try {
    const res = await fetch(RESEND_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": key.slice(0, 256),
      },
      body: JSON.stringify({ from: getFromAddress(), ...message }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) console.error("[email] sign-up email failed:", res.status);
    return res.ok;
  } catch (err) {
    console.error("[email] sign-up email failed —", describeError(err));
    return false;
  }
}

/**
 * One email to the person who signed up, and one to Carl.
 *
 * Anyone can type somebody else's address into a public form, so the visitor's
 * copy contains no free text from the form: it cannot be used to deliver a
 * stranger's message under Carl's name. Never throws; the sign-up is already
 * saved by the time this runs.
 */
export async function sendLeadEmails(props: LeadEmailProps): Promise<void> {
  if (!emailConfigured()) {
    console.warn("[email] RESEND_API_KEY is not configured — sign-up saved, no email sent.");
    return;
  }

  const copy =
    props.source === "waitlist"
      ? waitlistCopy()
      : props.source === "diagnostic"
        ? diagnosticCopy(props.answers)
        : forecastCopy(props.context);

  const link = `${getSiteUrl()}/course`;
  const sign = `${carl.name}, ${site.parentBrand.name}`;
  const reason = `You are getting this because this address was entered at ${site.name}. If that was not you, ignore it and nothing more will be sent.`;
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(copy.subject)}</title></head>
<body style="margin:0;padding:28px 14px;background:#f5efe2;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<div style="max-width:580px;margin:0 auto;background:#fdfcf8;border-top:4px solid #d4a24c">
<p style="margin:0;padding:20px 28px;background:#050e24;color:#fbf8f1;font-size:18px;font-weight:bold">${escapeHtml(site.name)}</p>
<div style="padding:28px">
<h1 style="margin:0 0 18px;font-family:Georgia,serif;font-size:26px;line-height:1.25;color:#050e24">${escapeHtml(copy.heading)}</h1>
${copy.html}
<p style="margin:28px 0"><a href="${escapeHtml(link)}" style="display:inline-block;padding:14px 24px;background:#d4a24c;color:#050e24;font-weight:bold;text-decoration:none">See the programme</a></p>
<p ${P}>${escapeHtml(sign)}</p>
</div>
<p style="margin:0;padding:18px 28px;border-top:1px solid #ddd0b4;font-size:12px;line-height:1.5;color:#5b6788">${escapeHtml(reason)}</p>
</div></body></html>`;

  // The same sign-up sent twice within the hour produces one email.
  const hour = Math.floor(Date.now() / 3_600_000);
  const key = `lead/${props.leadId}/${hour}`;

  await Promise.all([
    send(`${key}/visitor`, {
      to: [stripCrlf(props.to)],
      reply_to: contact.email,
      subject: copy.subject,
      html,
      text: `${copy.heading}\n\n${copy.text}\n\nSee the programme: ${link}\n\n${sign}\n\n${reason}`,
    }),
    send(`${key}/owner`, {
      to: [contact.email],
      reply_to: stripCrlf(props.to),
      subject: `New ${props.source} sign-up`,
      text: [
        `Email: ${props.to}`,
        `Name: ${props.name ?? "not given"}`,
        `Company: ${props.company ?? "not given"}`,
        `Agreed to occasional guidance emails: ${props.marketingConsent ? "yes" : "no"}`,
        props.context ? `Details: ${props.context}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
    }),
  ]);
}
