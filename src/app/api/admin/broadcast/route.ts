import { NextResponse } from "next/server";
import { listLeads, type LeadSource } from "@/lib/leads";
import { listEnrolments } from "@/lib/enrolments";
import { sendEmailBroadcast } from "@/lib/email";
import {
  NO_STORE_HEADERS,
  RequestBodyError,
  clientIp,
  describeError,
  isJsonContentType,
  rateLimit,
  readJsonBody,
  sanitizeHtmlFragment,
  stripCrlf,
  timingSafeBearerCheck,
} from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_TARGETS = new Set(["all", "enrolled", "waitlist", "diagnostic"]);
const MAX_BODY_BYTES = 100_000;
const MAX_SUBJECT_LEN = 200;
const MAX_HTML_LEN = 50_000;

/**
 * Admin Email Broadcast Route.
 *
 * Protected strictly by a dedicated `ADMIN_SECRET_KEY` (>= 32 chars) verified
 * in constant time. Never falls back to database keys.
 */
export async function POST(request: Request) {
  const ip = clientIp(request);
  const limited = rateLimit(`broadcast:${ip}`, 5, 10 * 60_000);
  if (!limited.ok) {
    return NextResponse.json(
      { error: "Too many requests. Please wait before broadcasting again." },
      {
        status: 429,
        headers: {
          ...NO_STORE_HEADERS,
          "Retry-After": String(limited.retryAfterSeconds),
        },
      },
    );
  }

  // Dedicated secret only — never accept SUPABASE_SERVICE_ROLE_KEY as an HTTP token.
  const expectedSecret = process.env.ADMIN_SECRET_KEY;
  const authHeader = request.headers.get("authorization");

  if (!timingSafeBearerCheck(authHeader, expectedSecret)) {
    return NextResponse.json(
      { error: "Unauthorized." },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  if (!isJsonContentType(request)) {
    return NextResponse.json(
      { error: "Unsupported media type." },
      { status: 415, headers: NO_STORE_HEADERS },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(request, MAX_BODY_BYTES);
  } catch (err) {
    const status = err instanceof RequestBodyError ? err.status : 400;
    return NextResponse.json(
      { error: status === 413 ? "Payload too large." : "Invalid JSON body." },
      { status, headers: NO_STORE_HEADERS },
    );
  }

  const rawTarget = typeof body.target === "string" ? body.target : "";
  // No default: forgetting the field must not email everyone.
  if (!ALLOWED_TARGETS.has(rawTarget)) {
    return NextResponse.json(
      { error: "Invalid target audience." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }
  const target = rawTarget as "all" | "enrolled" | "waitlist" | "diagnostic";

  const rawSubject = typeof body.subject === "string" ? stripCrlf(body.subject) : "";
  const rawHtml = typeof body.htmlContent === "string" ? body.htmlContent.trim() : "";

  if (!rawSubject || rawSubject.length > MAX_SUBJECT_LEN || !rawHtml || rawHtml.length > MAX_HTML_LEN) {
    return NextResponse.json(
      { error: "Valid subject (<= 200 chars) and htmlContent (<= 50 KB) are required." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const sanitizedHtml = sanitizeHtmlFragment(rawHtml);
  const recipientEmails = new Set<string>();

  try {
    if (target === "all" || target === "enrolled") {
      const enrolments = await listEnrolments();
      for (const e of enrolments) {
        if (!e.revokedAt && e.email) {
          recipientEmails.add(e.email.trim().toLowerCase());
        }
      }
    }

    if (target === "all" || target === "waitlist" || target === "diagnostic") {
      const leadSource = target === "all" ? undefined : (target as LeadSource);
      const leads = await listLeads(leadSource);
      for (const l of leads) {
        if (l.marketingConsent && l.email) {
          recipientEmails.add(l.email.trim().toLowerCase());
        }
      }
    }

    const recipients = Array.from(recipientEmails);

    if (recipients.length === 0) {
      return NextResponse.json(
        {
          message: "No eligible recipients found with marketing consent.",
          recipientsCount: 0,
        },
        { headers: NO_STORE_HEADERS },
      );
    }

    const result = await sendEmailBroadcast({
      recipients,
      subject: rawSubject,
      htmlContent: sanitizedHtml,
    });

    return NextResponse.json(
      {
        success: true,
        message: `Broadcast processed for ${result.total} recipients.`,
        stats: result,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (err) {
    console.error("[admin/broadcast] failed —", describeError(err));
    return NextResponse.json(
      { error: "Broadcast failed to process." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
