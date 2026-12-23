import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, KeyRound, ShieldCheck } from "lucide-react";
import { LoginForm } from "@/components/admin/login-form";
import { Logo } from "@/components/logo";
import { safeAdminNextPath } from "@/lib/api";
import { getAdminFromCookies } from "@/lib/auth/page-guard";

export const metadata: Metadata = {
  title: "Admin sign in",
  robots: { index: false, follow: false },
};

type LoginPageProps = {
  searchParams: Promise<{ next?: string | string[] }>;
};

export default async function AdminLoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const next = safeAdminNextPath(typeof params.next === "string" ? params.next : undefined);
  const existing = await getAdminFromCookies();
  if (existing) redirect(next);

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#13221b] text-cream">
      <div className="pointer-events-none absolute -left-24 top-1/4 h-96 w-96 rounded-full bg-clay/25 blur-3xl" />
      <div className="pointer-events-none absolute -right-20 -top-24 h-[28rem] w-[28rem] rounded-full bg-honey/15 blur-3xl" />

      <div className="relative mx-auto grid min-h-screen w-full max-w-6xl items-center gap-12 px-5 py-12 sm:px-8 lg:grid-cols-2 lg:gap-16">
        <div>
          <Logo tone="light" href="/" />
          <p className="eyebrow mt-12 text-honey">ShopKit back office</p>
          <h1 className="mt-3 font-display text-5xl font-semibold leading-[1.02] tracking-tight sm:text-6xl">
            Run the shop, not your patience.
          </h1>
          <p className="mt-5 max-w-md text-[15px] leading-relaxed text-cream/65">
            Manage the catalog, watch stock reservations in real time, move orders
            through their lifecycle and issue demo refunds through the mock provider.
          </p>

          <ul className="mt-9 space-y-4 text-sm text-cream/75">
            <li className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-[18px] w-[18px] shrink-0 text-honey" aria-hidden="true" />
              <span><span className="font-bold text-cream">Argon2id passwords.</span> Admin-only sessions are signed, httpOnly cookies with only a token hash stored.</span>
            </li>
            <li className="flex items-start gap-3">
              <KeyRound className="mt-0.5 h-[18px] w-[18px] shrink-0 text-honey" aria-hidden="true" />
              <span><span className="font-bold text-cream">Every action re-checked.</span> Each admin page and API handler authorizes the session server-side.</span>
            </li>
          </ul>

          <Link
            href="/"
            className="focus-ring mt-10 inline-flex items-center gap-2 rounded-lg text-sm font-bold text-cream/70 transition hover:text-cream"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to storefront
          </Link>
        </div>

        <div className="rounded-[2rem] bg-cream p-7 text-ink shadow-2xl sm:p-9">
          <span className="inline-flex rounded-full bg-sage px-3 py-1.5 text-[11px] font-extrabold uppercase tracking-[0.16em] text-moss-deep">
            Staff only
          </span>
          <h2 className="mt-4 font-display text-4xl font-semibold tracking-tight">Welcome back.</h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-soft">
            Sign in with the seeded admin account. Login attempts are rate-limited.
          </p>
          <div className="mt-7">
            <LoginForm next={next} />
          </div>
        </div>
      </div>
    </div>
  );
}
