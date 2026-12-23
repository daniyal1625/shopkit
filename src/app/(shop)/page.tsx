import {
  ArrowRight,
  Compass,
  CookingPot,
  CreditCard,
  Heart,
  Laptop,
  PackageCheck,
  RotateCcw,
  ShieldCheck,
  Truck,
} from "lucide-react";
import Link from "next/link";
import { ProductCard } from "@/components/product-card";
import { ProductImage } from "@/components/product-image";
import { getCategories, getProductsWithCategories } from "@/lib/orders/queries";
import { formatMoney } from "@/lib/money";

const CATEGORY_META: Record<
  string,
  { Icon: typeof CookingPot; bg: string; ink: string; blurb: string }
> = {
  "home-kitchen": {
    Icon: CookingPot,
    bg: "bg-[#f3d9cb]",
    ink: "text-[#7a3520]",
    blurb: "Slow mornings, set tables, small rituals.",
  },
  "desk-office": {
    Icon: Laptop,
    bg: "bg-[#d9e4da]",
    ink: "text-[#23483c]",
    blurb: "Clear surfaces and better workdays.",
  },
  "on-the-go": {
    Icon: Compass,
    bg: "bg-[#f1e2bd]",
    ink: "text-[#6b4a12]",
    blurb: "Packable things for walks and weekends.",
  },
  "self-care": {
    Icon: Heart,
    bg: "bg-[#dde4ef]",
    ink: "text-[#2f4165]",
    blurb: "Quiet comforts for the end of the day.",
  },
};

const PERKS = [
  { Icon: Truck, title: "Free shipping over $75", text: "Flat $6.99 below that. Calculated on the server, never in the browser." },
  { Icon: RotateCcw, title: "Easy 30-day returns", text: "Demo policy, real order history: every status change is logged." },
  { Icon: ShieldCheck, title: "Mock pay, real webhook", text: "A signed server-to-server event confirms every order." },
];

export default async function HomePage() {
  const [rows, categories] = await Promise.all([
    getProductsWithCategories({}),
    getCategories(),
  ]);

  const featuredRows = rows.filter((row) => row.product.featured).slice(0, 4);
  const featured = featuredRows.length >= 4 ? featuredRows : rows.slice(0, 4);
  const heroRows = featured.length >= 3 ? featured.slice(0, 3) : rows.slice(0, 3);
  const countByCategory = new Map<string, number>();
  for (const row of rows) {
    countByCategory.set(row.product.categoryId, (countByCategory.get(row.product.categoryId) ?? 0) + 1);
  }

  return (
    <>
      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="pointer-events-none absolute -right-32 -top-24 h-[28rem] w-[28rem] rounded-full bg-clay-soft/70 blur-3xl" />
        <div className="pointer-events-none absolute -left-24 top-64 h-80 w-80 rounded-full bg-sage blur-3xl" />

        <div className="container-page relative grid items-center gap-14 py-14 lg:grid-cols-12 lg:gap-8 lg:py-20">
          <div className="animate-rise lg:col-span-6">
            <span className="inline-flex items-center gap-2 rounded-full border border-ink/10 bg-cream px-4 py-2 text-xs font-bold text-ink-soft">
              <span className="h-1.5 w-1.5 rounded-full bg-clay" />
              Small-batch essentials · demo storefront
            </span>
            <h1 className="mt-6 font-display text-[3.35rem] font-semibold leading-[0.96] tracking-[-0.035em] text-ink sm:text-6xl xl:text-[4.9rem]">
              Good tools for the{" "}
              <span className="relative inline-block italic text-clay">
                everyday.
                <svg
                  viewBox="0 0 240 14"
                  className="absolute -bottom-2 left-0 h-3 w-full text-honey"
                  aria-hidden="true"
                  preserveAspectRatio="none"
                >
                  <path d="M4 9c42-6 94-8 232-3" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
                </svg>
              </span>
            </h1>
            <p className="mt-7 max-w-lg text-[1.05rem] leading-relaxed text-ink-soft">
              Twelve considered pieces for the kitchen, desk, road and evening
              wind-down. Real catalog, real cart, real orders — settled through a
              payment page that is proudly, loudly a demo.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <Link href="/products" className="btn-clay focus-ring group">
                Shop the collection
                <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" aria-hidden="true" />
              </Link>
              <Link href="#how-demo-pay-works" className="btn-ghost focus-ring">
                How demo checkout works
              </Link>
            </div>

            <dl className="mt-11 grid max-w-lg grid-cols-3 gap-6 border-t border-line pt-6">
              <div>
                <dt className="eyebrow text-ink-soft/70">Curated goods</dt>
                <dd className="mt-1 font-display text-3xl font-semibold">{rows.length}</dd>
              </div>
              <div>
                <dt className="eyebrow text-ink-soft/70">Categories</dt>
                <dd className="mt-1 font-display text-3xl font-semibold">{categories.length}</dd>
              </div>
              <div>
                <dt className="eyebrow text-ink-soft/70">Free shipping</dt>
                <dd className="mt-1 font-display text-3xl font-semibold">$75+</dd>
              </div>
            </dl>
          </div>

          <div className="relative mx-auto h-[27rem] w-full max-w-[34rem] animate-rise sm:h-[32rem] lg:col-span-6 lg:h-[36rem]">
            <div className="absolute -left-6 top-10 hidden h-40 w-40 rounded-full border-[20px] border-honey/40 sm:block" />

            {heroRows[0] && (
              <Link
                href={`/products/${heroRows[0].product.slug}`}
                className="focus-ring absolute left-0 top-2 z-10 w-[63%] -rotate-3 rounded-[2rem] border border-line bg-cream p-3.5 shadow-[0_28px_60px_-30px_rgba(27,42,34,0.5)] transition duration-300 hover:-translate-y-1 hover:rotate-[-1.5deg] sm:p-4"
              >
                <div className="aspect-[4/3] overflow-hidden rounded-[1.4rem]">
                  <ProductImage
                    src={heroRows[0].product.imageUrl}
                    alt={heroRows[0].product.name}
                    eager
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 px-1 pt-3.5">
                  <div>
                    <p className="eyebrow text-ink-soft/60">{heroRows[0].category.name}</p>
                    <p className="mt-0.5 font-display text-lg font-semibold leading-tight">
                      {heroRows[0].product.name}
                    </p>
                  </div>
                  <span className="rounded-full bg-ink px-3 py-1.5 text-xs font-extrabold text-cream">
                    {formatMoney(heroRows[0].product.priceMinor)}
                  </span>
                </div>
              </Link>
            )}

            {heroRows[1] && (
              <Link
                href={`/products/${heroRows[1].product.slug}`}
                className="focus-ring absolute right-0 top-8 z-20 w-[45%] rotate-[4deg] rounded-[1.75rem] border border-line bg-cream p-3 shadow-[0_24px_50px_-26px_rgba(27,42,34,0.45)] transition duration-300 hover:-translate-y-1 hover:rotate-[2deg]"
              >
                <div className="aspect-[4/3] overflow-hidden rounded-[1.25rem]">
                  <ProductImage
                    src={heroRows[1].product.imageUrl}
                    alt={heroRows[1].product.name}
                    eager
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="px-1 pb-1 pt-3">
                  <p className="font-display text-base font-semibold leading-tight">
                    {heroRows[1].product.name}
                  </p>
                  <p className="mt-1 text-sm font-extrabold text-clay">
                    {formatMoney(heroRows[1].product.priceMinor)}
                  </p>
                </div>
              </Link>
            )}

            {heroRows[2] && (
              <Link
                href={`/products/${heroRows[2].product.slug}`}
                className="focus-ring absolute bottom-0 right-[10%] z-30 w-[46%] -rotate-2 rounded-[1.75rem] border border-line bg-cream p-3 shadow-[0_26px_55px_-28px_rgba(27,42,34,0.5)] transition duration-300 hover:-translate-y-1 hover:rotate-0"
              >
                <div className="aspect-[4/3] overflow-hidden rounded-[1.25rem]">
                  <ProductImage
                    src={heroRows[2].product.imageUrl}
                    alt={heroRows[2].product.name}
                    eager
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="px-1 pb-1 pt-3">
                  <p className="font-display text-base font-semibold leading-tight">
                    {heroRows[2].product.name}
                  </p>
                  <p className="mt-1 text-sm font-extrabold text-clay">
                    {formatMoney(heroRows[2].product.priceMinor)}
                  </p>
                </div>
              </Link>
            )}

            <div className="absolute bottom-4 left-2 z-40 flex -rotate-2 items-center gap-2.5 rounded-2xl border border-ink/10 bg-ink px-4 py-3 text-cream shadow-lg sm:bottom-10">
              <CreditCard className="h-5 w-5 text-honey" aria-hidden="true" />
              <div className="text-xs leading-tight">
                <p className="font-extrabold">DEMO PAY checkout</p>
                <p className="text-cream/65">Test cards only · no real charge</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Perks strip */}
      <section className="border-y border-line/80 bg-cream/70">
        <div className="container-page grid gap-6 py-8 md:grid-cols-3">
          {PERKS.map(({ Icon, title, text }) => (
            <div key={title} className="flex items-start gap-3.5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sage text-moss-deep">
                <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm font-extrabold">{title}</p>
                <p className="mt-0.5 text-sm leading-relaxed text-ink-soft">{text}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Categories */}
      <section className="container-page py-20">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow text-clay">Browse by room</p>
            <h2 className="mt-2 font-display text-4xl font-semibold tracking-tight sm:text-5xl">
              Four corners of a good day
            </h2>
          </div>
          <Link href="/products" className="focus-ring rounded-lg text-sm font-bold text-ink underline decoration-clay decoration-2 underline-offset-4 hover:text-clay">
            View everything
          </Link>
        </div>

        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {categories.map((category) => {
            const meta = CATEGORY_META[category.slug] ?? {
              Icon: PackageCheck,
              bg: "bg-sage",
              ink: "text-moss-deep",
              blurb: category.description,
            };
            const { Icon } = meta;
            return (
              <Link
                key={category.id}
                href={`/products?category=${category.slug}`}
                className={`focus-ring group relative overflow-hidden rounded-[1.75rem] p-6 transition duration-300 hover:-translate-y-1 ${meta.bg} ${meta.ink}`}
              >
                <div className="flex items-start justify-between">
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/55">
                    <Icon className="h-6 w-6" aria-hidden="true" />
                  </span>
                  <span className="rounded-full bg-white/55 px-2.5 py-1 text-[11px] font-extrabold">
                    {countByCategory.get(category.id) ?? 0} items
                  </span>
                </div>
                <h3 className="mt-10 font-display text-[1.7rem] font-semibold leading-tight tracking-tight">
                  {category.name}
                </h3>
                <p className="mt-2 text-sm leading-relaxed opacity-80">{meta.blurb}</p>
                <span className="mt-6 inline-flex items-center gap-1.5 text-sm font-extrabold">
                  Explore
                  <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" aria-hidden="true" />
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Featured products */}
      <section className="container-page pb-20">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow text-clay">From the shelf</p>
            <h2 className="mt-2 font-display text-4xl font-semibold tracking-tight sm:text-5xl">
              This week&apos;s favourites
            </h2>
          </div>
          <Link href="/products" className="btn-ghost focus-ring hidden sm:inline-flex">
            Shop all goods
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        <div className="mt-10 grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
          {featured.map(({ product, category }, index) => (
            <ProductCard
              key={product.id}
              product={product}
              category={category}
              priority={index < 2}
            />
          ))}
        </div>
      </section>

      {/* Demo payment explanation */}
      <section id="how-demo-pay-works" className="container-page scroll-mt-32 pb-8">
        <div className="relative overflow-hidden rounded-[2.5rem] bg-ink px-6 py-12 text-cream sm:px-10 lg:px-14 lg:py-16">
          <div className="pointer-events-none absolute -right-20 -top-20 h-72 w-72 rounded-full bg-moss/60 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 left-1/3 h-64 w-64 rounded-full bg-clay/30 blur-3xl" />
          <div className="relative grid gap-10 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <p className="eyebrow text-honey">Demo payment, real plumbing</p>
              <h2 className="mt-3 font-display text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
                A checkout you can inspect end to end.
              </h2>
              <p className="mt-5 max-w-md text-[15px] leading-relaxed text-cream/70">
                No PSP account, no webhook tunnel. The mock provider lives inside the
                app, shaped like a real one, and finishes every test payment by
                calling our own signed webhook server-to-server.
              </p>
              <Link href="/products" className="btn-clay focus-ring mt-7">
                Try the demo checkout
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>

            <ol className="grid gap-4 lg:col-span-7">
              {[
                {
                  step: "01",
                  title: "Order + reservation",
                  text: "Checkout recomputes every line from the database, locks product rows, reserves stock and creates a pending_payment order.",
                },
                {
                  step: "02",
                  title: "DEMO PAY page",
                  text: "An unguessable session ID opens a hosted-style page showing the server-stored amount. Test cards approve or decline; cancel and expiry also work.",
                },
                {
                  step: "03",
                  title: "Signed webhook settles it",
                  text: "The mock PSP POSTs an HMAC-SHA256 signed event. Our handler verifies the raw body, dedupes by event ID, then decrements stock or releases it.",
                },
              ].map((item) => (
                <li
                  key={item.step}
                  className="flex gap-5 rounded-3xl border border-cream/10 bg-cream/[0.06] p-5 sm:p-6"
                >
                  <span className="font-display text-2xl font-semibold text-honey">{item.step}</span>
                  <div>
                    <h3 className="text-base font-extrabold">{item.title}</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-cream/70">{item.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>
    </>
  );
}
