import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq, gt, lt } from "drizzle-orm";
import { getDb } from "@/db";
import { adminSessions, adminUsers, type AdminUser } from "@/db/schema";
import { getServerEnv } from "@/lib/env";

export const ADMIN_SESSION_COOKIE = "shopkit_admin_session";
export const ADMIN_SESSION_TTL_SECONDS = 60 * 60 * 8;

function signToken(token: string, secret: string): string {
  return createHmac("sha256", secret).update(token).digest("hex");
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function createSignedSessionValue(token: string): string {
  return `${token}.${signToken(token, getServerEnv().SESSION_SECRET)}`;
}

/** Returns the raw token only when the cookie HMAC is valid. */
export function verifySignedSessionValue(value: string | undefined | null): string | null {
  if (!value) return null;
  const parts = value.split(".");
  if (parts.length !== 2) return null;
  const [token, signature] = parts;
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(token)) return null;
  if (!/^[a-f0-9]{64}$/i.test(signature)) return null;

  const expected = Buffer.from(signToken(token, getServerEnv().SESSION_SECRET), "hex");
  const received = Buffer.from(signature.toLowerCase(), "hex");
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
    return null;
  }
  return token;
}

export function getAdminCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ADMIN_SESSION_TTL_SECONDS,
  };
}

export async function createAdminSession(
  adminUserId: string,
): Promise<{ cookieValue: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + ADMIN_SESSION_TTL_SECONDS * 1000);
  await getDb().insert(adminSessions).values({
    adminUserId,
    tokenHash: hashToken(token),
    expiresAt,
  });
  return { cookieValue: createSignedSessionValue(token), expiresAt };
}

export async function validateAdminSessionCookie(
  cookieValue: string | undefined | null,
): Promise<AdminUser | null> {
  const token = verifySignedSessionValue(cookieValue);
  if (!token) return null;

  const now = new Date();
  const [row] = await getDb()
    .select({ admin: adminUsers, expiresAt: adminSessions.expiresAt })
    .from(adminSessions)
    .innerJoin(adminUsers, eq(adminSessions.adminUserId, adminUsers.id))
    .where(and(eq(adminSessions.tokenHash, hashToken(token)), gt(adminSessions.expiresAt, now)))
    .limit(1);
  if (!row) return null;
  if (row.admin.role !== "admin") return null;
  return row.admin;
}

export async function destroyAdminSession(cookieValue: string | undefined | null): Promise<void> {
  const token = verifySignedSessionValue(cookieValue);
  if (!token) return;
  await getDb()
    .delete(adminSessions)
    .where(eq(adminSessions.tokenHash, hashToken(token)));
}

/** Opportunistic cleanup, called during login. */
export async function pruneExpiredAdminSessions(): Promise<void> {
  await getDb().delete(adminSessions).where(lt(adminSessions.expiresAt, new Date()));
}
