import { NextResponse, after } from "next/server";
import { questions } from "@/content/diagnostic";
import { emailConfigured, sendLeadEmails } from "@/lib/email";
import { isValidEmail, recordLead, type LeadSource } from "@/lib/leads";
import {
  NO_STORE_HEADERS,
  RequestBodyError,
  clientIp,
  describeError,
  isJsonContentType,
  isSameOrigin,
  rateLimit,
  readJsonBody,
  sanitizeContextObject,
  sanitizeString,
  stripFormulaPrefix,
} from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CONSENT_TEXT =
  "Email me occasional practical cash-flow guidance and news about the founding cohort. Unsubscribe from any email. Details are not shared.";

const SOURCES: LeadSource[] = ["diagnostic", "waitlist", "forecast"];

/** Name, email, company, consent and forecast figures fit well inside this. */
const MAX_BODY_BYTES = 10_000;
/** Faster than any person can read a form and type an address. */
const MIN_FILL_MS = 1_200;
const MAX_FILL_MS = 24 * 60 * 60 * 1000;

function clean(value: unknown, max = 120): string | null {
  return stripFormulaPrefix(sanitizeString(value, max));
}

/** Only a complete set of real answers is used; anything else is ignored. */
function readAnswers(value: unknown): Record<string, number> | null {
  if (!value || typeof value !== "object") return null;
  const given = value as Record<string, unknown>;
  const out: Record<string, number> = {};
  for (const { id } of questions) {
    const answer = Object.hasOwn(given, id) ? given[id] : undefined;
    if (answer !== 0 && answer !== 1 && answer !== 2) return null;
    out[id] = answer;
  }
  return out;
}

export async function POST(request: Request) {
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
  const ipLimited = rateLimit(`leads:ip:${ip}`, 8, 10 * 60_000);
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

  const globalLimited = rateLimit("leads:global", 600, 10 * 60_000);
  if (!globalLimited.ok) {
    return NextResponse.json(
      { error: "We are busy right now. Please try again in a few minutes." },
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
    body = await readJsonBody(request, MAX_BODY_BYTES);
  } catch (err) {
    const status = err instanceof RequestBodyError ? err.status : 400;
    return NextResponse.json(
      {
        error:
          status === 413 ? "That request was too large." : "Invalid request.",
      },
      { status, headers: NO_STORE_HEADERS },
    );
  }

  // Honeypot filled: report success, store nothing.
  if (typeof body.website === "string" && body.website.trim() !== "") {
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  }

  const elapsed = Number(body.elapsedMs);
  if (!Number.isFinite(elapsed) || elapsed < MIN_FILL_MS || elapsed > MAX_FILL_MS) {
    return NextResponse.json(
      { error: "That was very quick — please try again." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  if (!isValidEmail(body.email)) {
    return NextResponse.json(
      { error: "Please enter a valid email address." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const normalizedEmail = body.email.trim().toLowerCase();

  // Per-email rate limit prevents abuse/overwrite spam against another person's email.
  const emailLimited = rateLimit(
    `leads:email:${normalizedEmail}`,
    4,
    10 * 60_000,
  );
  if (!emailLimited.ok) {
    return NextResponse.json(
      { error: "That address was submitted recently. Please wait a few minutes." },
      {
        status: 429,
        headers: {
          ...NO_STORE_HEADERS,
          "Retry-After": String(emailLimited.retryAfterSeconds),
        },
      },
    );
  }

  const source = SOURCES.includes(body.source as LeadSource)
    ? (body.source as LeadSource)
    : "diagnostic";

  const contextPayload =
    body.context && typeof body.context === "object"
      ? sanitizeContextObject(body.context, 800)
      : typeof body.score === "number" &&
          Number.isFinite(body.score) &&
          body.score >= 0 &&
          body.score <= 20
        ? JSON.stringify({ score: Math.round(body.score) })
        : null;

  try {
    const lead = await recordLead({
      email: normalizedEmail,
      name: clean(body.name),
      company: clean(body.company),
      source,
      marketingConsent: body.marketingConsent === true,
      consentText: CONSENT_TEXT,
      context: contextPayload,
    });

    // Sent after the reply, so a slow mail service never slows the form.
    const answers = source === "diagnostic" ? readAnswers(body.answers) : null;
    after(() =>
      sendLeadEmails({
        leadId: lead.id,
        to: lead.email,
        source: lead.source,
        name: lead.name,
        company: lead.company,
        marketingConsent: lead.marketingConsent,
        answers,
        context: lead.context,
      }),
    );

    return NextResponse.json(
      { ok: true, emailed: emailConfigured() },
      { headers: NO_STORE_HEADERS },
    );
  } catch (err) {
    console.error("[leads] failed to record —", describeError(err));
    return NextResponse.json(
      { error: "We couldn’t save that. Please try again." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
