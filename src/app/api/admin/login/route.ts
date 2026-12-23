import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/db";
import { adminUsers } from "@/db/schema";
import {
  isSameOrigin,
  jsonError,
  parseJsonSafely,
  safeAdminNextPath,
  tooManyRequests,
} from "@/lib/api";
import {
  fakeVerifyPassword,
  verifyPassword,
} from "@/lib/auth/password";
import {
  ADMIN_SESSION_COOKIE,
  createAdminSession,
  getAdminCookieOptions,
  pruneExpiredAdminSessions,
} from "@/lib/auth/session";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { adminLoginSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const WINDOW_MS = 15 * 60 * 1000;

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return jsonError("Cross-origin request rejected.", 403);

  const body = await parseJsonSafely(request);
  const parsed = adminLoginSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("Enter a valid email and password.", 400, {
      fieldErrors: parsed.error.flatten().fieldErrors,
    });
  }

  const ip = getClientIp(request);
  const perAccount = checkRateLimit(
    `login:${ip}:${parsed.data.email}`,
    5,
    WINDOW_MS,
  );
  const perIp = checkRateLimit(`login-ip:${ip}`, 30, WINDOW_MS);
  if (!perAccount.allowed || !perIp.allowed) {
    return tooManyRequests(Math.max(perAccount.retryAfterSeconds, perIp.retryAfterSeconds));
  }

  const invalidMessage = "Invalid email or password.";
  const [admin] = await getDb()
    .select()
    .from(adminUsers)
    .where(eq(adminUsers.email, parsed.data.email))
    .limit(1);

  if (!admin) {
    // Equalize timing so unknown emails are not distinguishable from wrong passwords.
    await fakeVerifyPassword(parsed.data.password);
    return jsonError(invalidMessage, 401);
  }

  const valid = await verifyPassword(admin.passwordHash, parsed.data.password);
  if (!valid) {
    return jsonError(invalidMessage, 401);
  }
  if (admin.role !== "admin") {
    return jsonError("Admin access required.", 403);
  }

  const session = await createAdminSession(admin.id);
  await getDb()
    .update(adminUsers)
    .set({ lastLoginAt: new Date(), updatedAt: new Date() })
    .where(eq(adminUsers.id, admin.id));
  await pruneExpiredAdminSessions().catch(() => undefined);

  const response = NextResponse.json({
    ok: true,
    redirect: safeAdminNextPath(parsed.data.next),
  });
  response.cookies.set(ADMIN_SESSION_COOKIE, session.cookieValue, {
    ...getAdminCookieOptions(),
    expires: session.expiresAt,
  });
  return response;
}
