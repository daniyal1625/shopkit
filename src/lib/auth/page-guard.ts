import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { AdminUser } from "@/db/schema";
import { safeAdminNextPath } from "@/lib/api";
import { ADMIN_SESSION_COOKIE, validateAdminSessionCookie } from "./session";

export async function getAdminFromCookies(): Promise<AdminUser | null> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(ADMIN_SESSION_COOKIE)?.value;
  if (!raw) return null;
  return validateAdminSessionCookie(raw);
}

/** Page-level guard. Redirects anonymous visitors to the login screen. */
export async function requireAdminPage(nextPath = "/admin"): Promise<AdminUser> {
  const admin = await getAdminFromCookies();
  if (!admin) {
    const safeNext = safeAdminNextPath(nextPath);
    redirect(`/admin/login?next=${encodeURIComponent(safeNext)}`);
  }
  return admin;
}
