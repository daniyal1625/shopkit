import { ArrowUpRight, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/logo";

export function SiteFooter() {
  return (
    <footer className="mt-24 bg-ink text-cream">
      <div className="container-page grid gap-12 py-14 md:grid-cols-12">
        <div className="md:col-span-5">
          <Logo tone="light" />
          <p className="mt-5 max-w-sm text-sm leading-relaxed text-cream/70">
            Useful, considered goods for home, desk and the road. ShopKit is a
            portfolio demo: the storefront and checkout are real, the payment
            provider is a clearly labeled in-app mock.
          </p>
          <div className="mt-6 inline-flex items-center gap-2 rounded-full border border-cream/15 px-3.5 py-2 text-xs font-semibold text-cream/80">
            <ShieldCheck className="h-4 w-4 text-honey" aria-hidden="true" />
            Signed webhooks · no real card data
          </div>
        </div>

        <div className="md:col-span-3">
          <h2 className="eyebrow text-cream/50">Browse</h2>
          <ul className="mt-4 space-y-2.5 text-sm font-semibold">
            <li><Link className="transition hover:text-honey" href="/products">Shop all</Link></li>
            <li><Link className="transition hover:text-honey" href="/products?sort=price-asc">Under $50</Link></li>
            <li><Link className="transition hover:text-honey" href="/cart">Your bag</Link></li>
            <li><Link className="transition hover:text-honey" href="/admin">Admin back office</Link></li>
          </ul>
        </div>

        <div className="md:col-span-4">
          <h2 className="eyebrow text-cream/50">The demo bit</h2>
          <p className="mt-4 text-sm leading-relaxed text-cream/70">
            Checkout creates a real order and payment session, then hands off to a
            branded <span className="font-semibold text-cream">DEMO PAY</span> page.
            Test card <span className="font-mono text-honey">4242 4242 4242 4242</span> approves;
            <span className="font-mono text-honey"> 4000 0000 0000 0002</span> declines.
          </p>
          <Link
            href="/products"
            className="mt-5 inline-flex items-center gap-1.5 text-sm font-bold text-honey transition hover:text-cream"
          >
            Start a demo order
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </div>

      <div className="border-t border-cream/10">
        <div className="container-page flex flex-col gap-2 py-5 text-xs text-cream/50 sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} ShopKit · MIT licensed demo project</p>
          <p>No real payments. No real customer data. No external PSP account.</p>
        </div>
      </div>
    </footer>
  );
}
