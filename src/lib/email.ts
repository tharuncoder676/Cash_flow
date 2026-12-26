import "server-only";
import { randomUUID } from "node:crypto";
import nodemailer from "nodemailer";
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
  escapeHtml,
  rateLimit,
  sanitizeHtmlFragment,
  stripCrlf,
} from "@/lib/security";
import { getSiteUrl } from "@/lib/stripe";

/**
 * Email, sent through Carl's own Google Workspace mailbox over SMTP.
 *
 * The only setting is `SMTP_PASSWORD`: a Google app password, never the
 * password Carl signs in with. The connection is always encrypted, every
 * dynamic field is HTML-escaped and CRLF-stripped, and addresses are passed as
 * data rather than as text to be parsed.
 */

const SMTP_TIMEOUT_MS = 10_000;
/**
 * Sign-up emails in a day, per server. Google allows 2,000 a day and then
 * blocks the mailbox, which would stop Carl's ordinary email as well, so a
 * flood of sign-ups must not get near it. Paid customers are never counted.
 */
const LEAD_EMAILS_PER_DAY = 300;

type Message = {
  to: string;
  replyTo?: string;
  subject: string;
  html?: string;
  text?: string;
  headers?: Record<string, string>;
  attachments?: { filename: string; content: Buffer; contentType: string }[];
};

/** Google shows app passwords in groups of four; the spaces are not part of it. */
function smtpPassword(): string | null {
  return process.env.SMTP_PASSWORD?.replace(/\s+/g, "") || null;
}

/** The mailbox that signs in, and so the address every email comes from. */
function mailbox(): string {
  return stripCrlf(process.env.SMTP_USER ?? "") || contact.email;
}

function openMailer(pass: string) {
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST || "smtp.gmail.com",
    port: Number(process.env.SMTP_PORT) || 465,
    secure: true,
    auth: { user: mailbox(), pass },
    tls: { minVersion: "TLSv1.2" },
    connectionTimeout: SMTP_TIMEOUT_MS,
    greetingTimeout: SMTP_TIMEOUT_MS,
    socketTimeout: SMTP_TIMEOUT_MS,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
}

/** What went wrong, without the server's reply: that can repeat addresses. */
function smtpReason(err: unknown): string {
  const { code, responseCode, command } = err as Record<string, unknown>;
  if (code === "EAUTH") return "sign-in refused, check SMTP_PASSWORD (EAUTH)";
  return [code, responseCode, command].filter(Boolean).join(" ") || "unknown error";
}

/** Emails already sent by this server, so a repeat request sends nothing new. */
const alreadySent = new Set<string>();

/** Sends one email. `key` names it: the same key is never sent twice. */
async function send(key: string, message: Message): Promise<boolean> {
  const pass = smtpPassword();
  if (!pass) return false;
  if (alreadySent.has(key)) return true;
  if (alreadySent.size > 2_000) alreadySent.clear();
  alreadySent.add(key);

  const { to, ...rest } = message;
  for (let attempt = 1; ; attempt++) {
    try {
      await openMailer(pass).sendMail({
        ...rest,
        from: { name: carl.name, address: mailbox() },
        to: { name: "", address: stripCrlf(to) },
        subject: stripCrlf(message.subject),
      });
      return true;
    } catch (err) {
      // Try again only if it never connected: anything later may have gone out.
      const { code, syscall } = err as { code?: string; syscall?: string };
      if (attempt === 1 && (code === "EDNS" || syscall === "connect")) continue;
      alreadySent.delete(key);
      console.error("[email] send failed —", smtpReason(err));
      return false;
    }
  }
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
): Promise<{ success: boolean; error?: string }> {
  if (!emailConfigured()) {
    console.warn("[email] SMTP_PASSWORD is not configured — skipping automated welcome email.");
    return { success: false, error: "SMTP_PASSWORD not set" };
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
    // "USD 550.00", as on the site: a bare $ is ambiguous outside the US.
    currencyDisplay: "code",
  });

  const name = props.name?.trim();
  const reference = stripCrlf(props.enrolmentId);
  const heading = name ? `Welcome, ${name}.` : "Welcome.";
  const intro = `Your payment has gone through and your place in the ${site.name} founding cohort is confirmed.`;
  const details: [string, string][] = [
    ["Paid", amountFormatted],
    ["Your reference", reference],
  ];
  const sessions = cohort.liveSession.startsAt.map((iso, i): [string, string] => [
    `Week ${i + 1}`,
    `${new Date(iso).toLocaleDateString("en-GB", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "Asia/Dubai",
    })}, 7:00 PM GST`,
  ]);
  const times = [
    `Each session starts at ${cohort.liveSession.times} and runs ${cohort.liveSession.duration}.`,
    cohort.liveSession.clockChange,
    "Open the calendar file attached to this email to add all four to your diary. The joining link comes in a separate email before the first session.",
  ];
  const diagnosticUrl = `${getSiteUrl()}/diagnostic`;
  const curriculumUrl = `${getSiteUrl()}${curriculumPdf.href}`;
  const before = [
    "Take the free diagnostic. It takes about four minutes and gives you a starting point to measure against.",
    "Have your bank balance, sales ledger and supplier balances to hand. The course works on real figures.",
  ];
  const closing =
    "If you have a question before we start, reply to this email and it comes straight to me.";
  const reason = `You are getting this because you bought a place on ${site.name}. Terms and refunds: ${getSiteUrl()}/legal`;

  const h2 = (text: string) =>
    `<h2 style="margin:28px 0 12px;font-size:18px;color:#050e24">${escapeHtml(text)}</h2>`;
  const table = (rows: [string, string][]) =>
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin:0 0 16px">${rows
      .map(
        ([k, v]) =>
          `<tr><td style="padding:10px 12px 10px 0;border-top:1px solid #ddd0b4;font-size:15px;color:#5b6788;white-space:nowrap;vertical-align:top">${escapeHtml(k)}</td><td style="padding:10px 0;border-top:1px solid #ddd0b4;font-size:15px;line-height:1.5;color:#152246;font-weight:bold">${escapeHtml(v)}</td></tr>`,
      )
      .join("")}</table>`;

  const html = emailShell({
    title: `Welcome to ${site.name}`,
    heading,
    body: `${paragraphs([intro]).html}${table(details)}
${h2("Your four live sessions with Carl")}${table(sessions)}${paragraphs(times).html}
${h2("Before week 1")}${paragraphs(before).html}`,
    button: { href: diagnosticUrl, label: "Take the diagnostic" },
    after: `<p ${P}><a href="${escapeHtml(curriculumUrl)}" style="color:#7a5617">Download the curriculum (PDF)</a></p>${paragraphs([closing]).html}`,
    reason,
  });
  const rowsText = (rows: [string, string][]) =>
    rows.map(([k, v]) => `${k}: ${v}`).join("\n");
  const text = [
    heading,
    intro,
    rowsText(details),
    "Your four live sessions with Carl",
    rowsText(sessions),
    ...times,
    "Before week 1",
    ...before,
    `Take the diagnostic: ${diagnosticUrl}`,
    `Download the curriculum: ${curriculumUrl}`,
    closing,
    SIGN_OFF,
    reason,
  ].join("\n\n");

  const curriculum = await curriculumAttachment(curriculumUrl);
  const sent = await send(`welcome/${reference}`, {
    to: recipient,
    replyTo: contact.email,
    subject: `Your place on ${site.name} is confirmed`,
    html,
    text,
    attachments: [
      {
        filename: "cash-flow-mastery-sessions.ics",
        content: Buffer.from(sessionsCalendar()),
        contentType: "text/calendar",
      },
      ...(curriculum ? [curriculum] : []),
    ],
  });
  return sent ? { success: true } : { success: false, error: "Dispatch failed" };
}

const SIGN_OFF = `${carl.name}, ${site.parentBrand.name}`;

/** The four live sessions as one calendar file that any calendar app opens. */
function sessionsCalendar(): string {
  const stamp = (date: Date) =>
    date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const events = cohort.liveSession.startsAt.flatMap((iso, i) => {
    const start = new Date(iso);
    return [
      "BEGIN:VEVENT",
      `UID:session-${i + 1}-${stamp(start)}@cash-flow-mastery`,
      `DTSTAMP:${stamp(new Date())}`,
      `DTSTART:${stamp(start)}`,
      `DTEND:${stamp(new Date(start.getTime() + 75 * 60_000))}`,
      `SUMMARY:${site.name}: week ${i + 1} live session`,
      "DESCRIPTION:The joining link is sent by email before the first session.",
      "LOCATION:Online",
      "END:VEVENT",
    ];
  });
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${site.parentBrand.name}//${site.name}//EN`,
    ...events,
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

/**
 * The curriculum as an attachment, or null if it cannot be read. The email
 * links to it as well, so a failure here must never hold up the welcome.
 */
async function curriculumAttachment(
  url: string,
): Promise<NonNullable<Message["attachments"]>[number] | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5_000) });
    if (!res.ok || !res.headers.get("content-type")?.includes("pdf")) return null;
    return {
      filename: "cash-flow-mastery-curriculum.pdf",
      content: Buffer.from(await res.arrayBuffer()),
      contentType: "application/pdf",
    };
  } catch {
    return null;
  }
}

/** The one layout every email uses. `body` and `after` are ready-made HTML. */
function emailShell(props: {
  title: string;
  heading: string;
  body: string;
  button: { href: string; label: string };
  after?: string;
  reason: string;
}): string {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(props.title)}</title></head>
<body style="margin:0;padding:28px 14px;background:#f5efe2;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<div style="max-width:580px;margin:0 auto;background:#fdfcf8;border-top:4px solid #d4a24c">
<p style="margin:0;padding:20px 28px;background:#050e24;color:#fbf8f1;font-size:18px;font-weight:bold">${escapeHtml(site.name)}</p>
<div style="padding:28px">
<h1 style="margin:0 0 18px;font-family:Georgia,serif;font-size:26px;line-height:1.25;color:#050e24">${escapeHtml(props.heading)}</h1>
${props.body}
<p style="margin:28px 0"><a href="${escapeHtml(props.button.href)}" style="display:inline-block;padding:14px 24px;background:#d4a24c;color:#050e24;font-weight:bold;text-decoration:none">${escapeHtml(props.button.label)}</a></p>
${props.after ?? ""}
<p ${P}>${escapeHtml(SIGN_OFF)}</p>
</div>
<p style="margin:0;padding:18px 28px;border-top:1px solid #ddd0b4;font-size:12px;line-height:1.5;color:#5b6788">${escapeHtml(props.reason)}</p>
</div></body></html>`;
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
  await send(`alert/${reference}/${reason}`, {
    to: contact.email,
    subject: `Payment needs review — ${reason}`,
    text: `${reason}\n\nStripe reference: ${reference}\n\nOpen the Stripe dashboard and search for this reference.`,
  });
}

/**
 * Broadcasts an email to a vetted list of consenting recipients.
 */
export async function sendEmailBroadcast(props: {
  recipients: string[];
  subject: string;
  htmlContent: string;
}): Promise<{ total: number; sent: number; errors: number }> {
  if (!emailConfigured()) throw new Error("SMTP_PASSWORD is not configured.");

  const safeSubject = stripCrlf(props.subject).slice(0, 200);
  // The consent wording promises an unsubscribe in every email.
  const unsubscribe = `mailto:${contact.email}?subject=Unsubscribe`;
  const safeHtml = `${sanitizeHtmlFragment(props.htmlContent)}
<p style="margin-top:32px;font-size:12px;color:#5b6788">${escapeHtml(site.name)} · <a href="${escapeHtml(unsubscribe)}">Unsubscribe</a></p>`;
  const validRecipients = props.recipients.filter((r) => isValidEmail(r));

  let sent = 0;
  let errors = 0;

  const batch = randomUUID();
  for (const recipient of validRecipients) {
    const ok = await send(`broadcast/${batch}/${recipient}`, {
      to: recipient,
      subject: safeSubject,
      html: safeHtml,
      headers: { "List-Unsubscribe": `<${unsubscribe}>` },
    });
    if (ok) sent++;
    else errors++;
  }

  return { total: validRecipients.length, sent, errors };
}

/* ------------------------------------------------------------------ */
/* Sign-up emails                                                      */
/* ------------------------------------------------------------------ */

/** Whether sign-up emails can go out at all, so forms never promise one. */
export function emailConfigured(): boolean {
  return Boolean(smtpPassword());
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
    console.warn("[email] SMTP_PASSWORD is not configured — sign-up saved, no email sent.");
    return;
  }

  if (!rateLimit("email:leads", LEAD_EMAILS_PER_DAY, 24 * 60 * 60_000).ok) {
    console.error("[email] daily sign-up email limit reached — sign-up saved, no email sent.");
    return;
  }

  const copy =
    props.source === "waitlist"
      ? waitlistCopy()
      : props.source === "diagnostic"
        ? diagnosticCopy(props.answers)
        : forecastCopy(props.context);

  const link = `${getSiteUrl()}/course`;
  const reason = `You are getting this because this address was entered at ${site.name}. If that was not you, ignore it and nothing more will be sent.`;
  const html = emailShell({
    title: copy.subject,
    heading: copy.heading,
    body: copy.html,
    button: { href: link, label: "See the programme" },
    reason,
  });

  // The same sign-up sent twice within the hour produces one email.
  const hour = Math.floor(Date.now() / 3_600_000);
  const key = `lead/${props.source}/${props.leadId}/${hour}`;

  await Promise.all([
    send(`${key}/visitor`, {
      to: props.to,
      replyTo: contact.email,
      subject: copy.subject,
      html,
      text: `${copy.heading}\n\n${copy.text}\n\nSee the programme: ${link}\n\n${SIGN_OFF}\n\n${reason}`,
    }),
    send(`${key}/owner`, {
      to: contact.email,
      replyTo: stripCrlf(props.to),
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
