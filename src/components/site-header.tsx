import { ShoppingBag } from "lucide-react";
import Link from "next/link";
import { cookies } from "next/headers";
import { Logo } from "@/components/logo";
import { countCartItems, CART_COOKIE, parseCartCookie } from "@/lib/cart";

const NAV_LINKS = [
  { href: "/products", label: "Shop all" },
  { href: "/products?category=home-kitchen", label: "Home & Kitchen" },
  { href: "/products?category=desk-office", label: "Desk & Office" },
  { href: "/products?category=on-the-go", label: "On the Go" },
  { href: "/products?category=self-care", label: "Self Care" },
];

export async function SiteHeader() {
  const cookieStore = await cookies();
  const cartCount = countCartItems(parseCartCookie(cookieStore.get(CART_COOKIE)?.value));

  return (
    <header className="sticky top-0 z-40">
      <div className="bg-ink text-cream">
        <div className="container-page flex h-9 items-center justify-between gap-4 text-[11px] font-semibold tracking-wide sm:text-xs">
          <p className="flex items-center gap-2">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-honey" />
            Demo storefront — no real orders or charges
          </p>
          <p className="hidden sm:block text-cream/80">Free shipping on orders over $75</p>
        </div>
      </div>

      <div className="border-b border-line/80 bg-cream/90 backdrop-blur-md">
        <div className="container-page flex h-[4.5rem] items-center justify-between gap-6">
          <Logo />

          <nav aria-label="Main" className="hidden items-center gap-7 lg:flex">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="focus-ring rounded-lg text-sm font-semibold text-ink-soft transition hover:text-ink"
              >
                {link.label}
              </Link>
            ))}
          </nav>

          <div className="flex items-center gap-2.5">
            <Link
              href="/products"
              className="focus-ring hidden rounded-full px-4 py-2 text-sm font-bold text-ink transition hover:bg-paper sm:inline-flex lg:hidden"
            >
              Shop all
            </Link>
            <Link
              href="/cart"
              className="focus-ring relative inline-flex items-center gap-2 rounded-full bg-ink px-4 py-2.5 text-sm font-bold text-cream transition hover:bg-moss"
              aria-label={`Open bag, ${cartCount} item${cartCount === 1 ? "" : "s"}`}
            >
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Bag</span>
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-honey px-1.5 text-[11px] font-extrabold text-ink">
                {cartCount}
              </span>
            </Link>
          </div>
        </div>

        <nav
          aria-label="Categories"
          className="container-page flex gap-5 overflow-x-auto pb-3 text-sm font-semibold text-ink-soft lg:hidden"
        >
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="focus-ring shrink-0 rounded-lg whitespace-nowrap transition hover:text-ink"
            >
              {link.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
