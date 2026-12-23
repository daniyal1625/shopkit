import { NextResponse, type NextRequest } from "next/server";
import { isSameOrigin, jsonError } from "@/lib/api";
import {
  ADMIN_SESSION_COOKIE,
  destroyAdminSession,
  getAdminCookieOptions,
} from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return jsonError("Cross-origin request rejected.", 403);
  const raw = request.cookies.get(ADMIN_SESSION_COOKIE)?.value;
  await destroyAdminSession(raw).catch(() => undefined);

  const response = NextResponse.json({ ok: true });
  response.cookies.set(ADMIN_SESSION_COOKIE, "", {
    ...getAdminCookieOptions(),
    maxAge: 0,
  });
  return response;
}
