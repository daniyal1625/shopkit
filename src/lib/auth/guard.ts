import { NextResponse, type NextRequest } from "next/server";
import type { AdminUser } from "@/db/schema";
import { isSameOrigin } from "@/lib/api";
import { ADMIN_SESSION_COOKIE, validateAdminSessionCookie } from "./session";

export async function getAdminFromRequest(request: NextRequest): Promise<AdminUser | null> {
  const raw = request.cookies.get(ADMIN_SESSION_COOKIE)?.value;
  if (!raw) return null;
  return validateAdminSessionCookie(raw);
}

export type AdminGuardResult =
  | { ok: true; admin: AdminUser }
  | { ok: false; response: NextResponse };

/**
 * Server-side authorization for every `/api/admin/*` handler. Anonymous,
 * forged and non-admin-role sessions get 401 (session validation only accepts
 * the admin role); cross-origin cookie-authenticated mutations get 403.
 */
export async function requireAdminApi(request: NextRequest): Promise<AdminGuardResult> {
  const admin = await getAdminFromRequest(request);
  if (!admin) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Authentication required." }, { status: 401 }),
    };
  }
  if (admin.role !== "admin") {
    return {
      ok: false,
      response: NextResponse.json({ error: "Admin access required." }, { status: 403 }),
    };
  }
  if (!isSameOrigin(request)) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 }),
    };
  }
  return { ok: true, admin };
}
