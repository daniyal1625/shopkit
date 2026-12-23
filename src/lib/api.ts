import { NextResponse } from "next/server";
import { getClientIp, checkRateLimit } from "@/lib/rate-limit";
import { getServerEnv } from "@/lib/env";

export function jsonError(
  message: string,
  status: number,
  extra?: Record<string, unknown>,
): NextResponse {
  return NextResponse.json({ error: message, ...extra }, { status });
}

export function tooManyRequests(retryAfterSeconds: number): NextResponse {
  return NextResponse.json(
    { error: "Too many requests. Please slow down and try again shortly." },
    {
      status: 429,
      headers: { "Retry-After": String(retryAfterSeconds) },
    },
  );
}

export function rateLimitRequest(
  request: Request,
  scope: string,
  limit: number,
  windowMs: number,
  discriminator = "",
): NextResponse | null {
  const ip = getClientIp(request);
  const result = checkRateLimit(`rl:${scope}:${ip}:${discriminator}`, limit, windowMs);
  return result.allowed ? null : tooManyRequests(result.retryAfterSeconds);
}

/**
 * Cookie-authenticated mutating routes must be same-origin. Requests without
 * an Origin header (server-to-server, curl, tests) pass; browsers always send
 * Origin on cross-site POST/PATCH/DELETE.
 */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const allowed = new Set([
      new URL(request.url).origin,
      new URL(getServerEnv().APP_URL).origin,
    ]);
    return allowed.has(new URL(origin).origin);
  } catch {
    return false;
  }
}

/** Only allow redirects to admin paths (no protocol-relative or backslash tricks). */
export function safeAdminNextPath(value: string | null | undefined): string {
  if (!value) return "/admin";
  if (!value.startsWith("/admin") || value.startsWith("//") || value.includes("\\")) {
    return "/admin";
  }
  return value;
}

export function parseJsonSafely(request: Request): Promise<unknown> {
  return request.json().catch(() => null);
}
