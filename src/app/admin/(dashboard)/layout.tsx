import { Store } from "lucide-react";
import Link from "next/link";
import { AdminNav } from "@/components/admin/admin-nav";
import { LogoutButton } from "@/components/admin/logout-button";
import { Logo } from "@/components/logo";
import { requireAdminPage } from "@/lib/auth/page-guard";

export default async function AdminProtectedLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const admin = await requireAdminPage("/admin");

  return (
    <div className="min-h-screen bg-[#f4f2ed] text-ink">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col bg-ink text-cream lg:flex">
        <div className="px-6 py-7">
          <Logo tone="light" href="/admin" />
          <p className="mt-3 pl-[46px] text-[11px] font-bold uppercase tracking-[0.18em] text-cream/45">
            Back office
          </p>
        </div>

        <AdminNav variant="sidebar" />

        <div className="mt-auto space-y-4 p-4">
          <Link
            href="/"
            target="_blank"
            className="focus-ring flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-bold text-cream/70 transition hover:bg-white/10 hover:text-cream"
          >
            <Store className="h-[18px] w-[18px]" aria-hidden="true" />
            View storefront
          </Link>
          <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-cream/40">
              Signed in as
            </p>
            <p className="mt-1.5 truncate text-sm font-bold" title={admin.email}>
              {admin.email}
            </p>
            <div className="mt-3">
              <LogoutButton variant="sidebar" />
            </div>
          </div>
        </div>
      </aside>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 border-b border-line bg-cream/95 backdrop-blur lg:hidden">
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <Logo href="/admin" />
            <LogoutButton variant="compact" />
          </div>
          <div className="px-3 pb-2.5">
            <AdminNav variant="mobile" />
          </div>
        </header>

        <main className="mx-auto w-full max-w-[86rem] px-4 py-7 sm:px-7 lg:px-10 lg:py-10">
          {children}
        </main>
      </div>
    </div>
  );
}
