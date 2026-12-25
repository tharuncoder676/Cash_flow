import { NextResponse } from "next/server";
import { databaseConfigured, getDb } from "@/lib/db";
import { NO_STORE_HEADERS, clientIp, rateLimit } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Lightweight uptime & Supabase keep-alive health check endpoint.
 *
 * - Read-only, side-effect-free query (`SELECT id FROM enrolments LIMIT 1`)
 *   that registers real Postgres activity so Supabase Free-tier projects never
 *   auto-pause from 7-day inactivity.
 * - Rate-limited per IP and globally to prevent DB exhaustion abuse.
 * - Exposes zero secrets, zero row data, zero counts, and zero stack traces.
 */
async function runHealthCheck(request: Request, isHead: boolean) {
  const ip = clientIp(request);
  const ipLimited = rateLimit(`health:ip:${ip}`, 30, 60_000);
  if (!ipLimited.ok) {
    return new NextResponse(isHead ? null : JSON.stringify({ status: "rate_limited" }), {
      status: 429,
      headers: {
        ...NO_STORE_HEADERS,
        "Content-Type": "application/json",
        "Retry-After": String(ipLimited.retryAfterSeconds),
      },
    });
  }

  const globalLimited = rateLimit("health:global", 120, 60_000);
  if (!globalLimited.ok) {
    return new NextResponse(isHead ? null : JSON.stringify({ status: "rate_limited" }), {
      status: 429,
      headers: {
        ...NO_STORE_HEADERS,
        "Content-Type": "application/json",
        "Retry-After": String(globalLimited.retryAfterSeconds),
      },
    });
  }

  const checkedAt = new Date().toISOString();

  if (!databaseConfigured()) {
    const body = { status: "ok", database: "local_fallback", checkedAt };
    return new NextResponse(isHead ? null : JSON.stringify(body), {
      status: 200,
      headers: { ...NO_STORE_HEADERS, "Content-Type": "application/json" },
    });
  }

  try {
    const db = getDb();
    if (!db) {
      const body = { status: "ok", database: "local_fallback", checkedAt };
      return new NextResponse(isHead ? null : JSON.stringify(body), {
        status: 200,
        headers: { ...NO_STORE_HEADERS, "Content-Type": "application/json" },
      });
    }

    const { error } = await db.from("enrolments").select("id").limit(1);
    if (error) {
      console.error("[health] Supabase ping failed:", error.message);
      const body = { status: "degraded", database: "unreachable", checkedAt };
      return new NextResponse(isHead ? null : JSON.stringify(body), {
        status: 503,
        headers: { ...NO_STORE_HEADERS, "Content-Type": "application/json" },
      });
    }

    const body = { status: "ok", database: "connected", checkedAt };
    return new NextResponse(isHead ? null : JSON.stringify(body), {
      status: 200,
      headers: { ...NO_STORE_HEADERS, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error(
      "[health] Supabase ping exception:",
      err instanceof Error ? err.message : "unknown",
    );
    const body = { status: "degraded", database: "unreachable", checkedAt };
    return new NextResponse(isHead ? null : JSON.stringify(body), {
      status: 503,
      headers: { ...NO_STORE_HEADERS, "Content-Type": "application/json" },
    });
  }
}

export async function GET(request: Request) {
  return runHealthCheck(request, false);
}

export async function HEAD(request: Request) {
  return runHealthCheck(request, true);
}
