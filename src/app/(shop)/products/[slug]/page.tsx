import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, PackageCheck, RotateCcw, ShieldCheck, Truck } from "lucide-react";
import { AddToCart } from "@/components/add-to-cart";
import { ProductCard } from "@/components/product-card";
import { ProductImage } from "@/components/product-image";
import { formatMoney } from "@/lib/money";
import { getProductBySlug, getProductsWithCategories } from "@/lib/orders/queries";
import { availableStock, stockLabel, stockLevel } from "@/lib/products";

type ProductPageProps = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: ProductPageProps): Promise<Metadata> {
  const { slug } = await params;
  const row = await getProductBySlug(slug);
  if (!row || !row.product.active) return { title: "Product not found" };
  return {
    title: row.product.name,
    description: row.product.description.slice(0, 160),
  };
}

const STOCK_PILL = {
  in_stock: "bg-sage text-moss-deep",
  low: "bg-clay-soft text-clay",
  sold_out: "bg-stone-200 text-stone-700",
} as const;

const DETAIL_PERKS = [
  { Icon: Truck, title: "Ships in 2–3 business days", text: "Free over $75, flat $6.99 otherwise." },
  { Icon: RotateCcw, title: "30-day demo returns", text: "Refunds run through the mock provider and are logged." },
  { Icon: ShieldCheck, title: "Demo payment only", text: "No real card details are ever accepted or stored." },
  { Icon: PackageCheck, title: "Stock is honest", text: "Availability reflects paid orders and live reservations." },
];

export default async function ProductDetailPage({ params }: ProductPageProps) {
  const { slug } = await params;
  const row = await getProductBySlug(slug);
  if (!row || !row.product.active) notFound();

  const { product, category } = row;
  const available = availableStock(product);
  const level = stockLevel(available);

  const relatedRows = (await getProductsWithCategories({ category: category.slug }))
    .filter((item) => item.product.id !== product.id)
    .slice(0, 3);

  return (
    <div className="container-page py-8 lg:py-12">
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-ink-soft">
        <Link href="/" className="focus-ring rounded hover:text-ink">Home</Link>
        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        <Link href="/products" className="focus-ring rounded hover:text-ink">Shop all</Link>
        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        <Link href={`/products?category=${category.slug}`} className="focus-ring rounded hover:text-ink">
          {category.name}
        </Link>
        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="text-ink">{product.name}</span>
      </nav>

      <div className="mt-8 grid gap-10 lg:grid-cols-12 lg:gap-14">
        <div className="lg:col-span-7">
          <div className="relative overflow-hidden rounded-[2.5rem] border border-line bg-cream p-3 shadow-[0_30px_60px_-45px_rgba(27,42,34,0.45)] sm:p-4">
            <div className="aspect-square overflow-hidden rounded-[2rem] bg-mist sm:aspect-[5/4]">
              <ProductImage
                src={product.imageUrl}
                alt={product.name}
                eager
                className="h-full w-full object-cover"
              />
            </div>
            <span className={`absolute left-7 top-7 rounded-full px-3 py-1.5 text-xs font-bold ${STOCK_PILL[level]}`}>
              {stockLabel(available)}
            </span>
          </div>

          <div className="mt-6 hidden grid-cols-2 gap-4 sm:grid lg:grid-cols-4">
            {DETAIL_PERKS.map(({ Icon, title, text }) => (
              <div key={title} className="rounded-2xl border border-line/80 bg-cream/70 p-4">
                <Icon className="h-5 w-5 text-clay" aria-hidden="true" />
                <p className="mt-3 text-sm font-extrabold leading-snug">{title}</p>
                <p className="mt-1 text-xs leading-relaxed text-ink-soft">{text}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5">
          <div className="lg:sticky lg:top-36">
            <Link
              href={`/products?category=${category.slug}`}
              className="eyebrow inline-flex rounded-full bg-sage px-3 py-1.5 text-moss-deep transition hover:bg-clay-soft hover:text-clay"
            >
              {category.name}
            </Link>
            <h1 className="mt-4 font-display text-5xl font-semibold leading-[1.02] tracking-tight sm:text-[3.4rem]">
              {product.name}
            </h1>
            <div className="mt-4 flex items-center gap-4">
              <p className="text-2xl font-extrabold">{formatMoney(product.priceMinor, product.currency)}</p>
              <span className="h-1 w-1 rounded-full bg-ink/25" />
              <p className="text-sm font-semibold text-ink-soft">
                {level === "in_stock"
                  ? `${available} ready to ship`
                  : level === "low"
                    ? `Low stock — ${available} left`
                    : "Currently sold out"}
              </p>
            </div>

            <p className="mt-6 text-[15px] leading-[1.8] text-ink-soft">{product.description}</p>

            <div className="mt-8 rounded-[1.75rem] border border-line bg-cream p-5 sm:p-6">
              <AddToCart
                productId={product.id}
                productName={product.name}
                available={available}
                priceMinor={product.priceMinor}
                currency={product.currency}
              />
              <p className="mt-4 border-t border-line/70 pt-4 text-xs leading-relaxed text-ink-soft">
                SKU <span className="font-mono font-semibold text-ink">{product.sku}</span>.
                Prices and totals are recomputed on the server at checkout. Free
                shipping unlocks at $75.
              </p>
            </div>

            <ul className="mt-7 space-y-3">
              {DETAIL_PERKS.map(({ Icon, title, text }) => (
                <li key={title} className="flex items-start gap-3">
                  <Icon className="mt-0.5 h-[18px] w-[18px] shrink-0 text-moss" aria-hidden="true" />
                  <p className="text-sm leading-relaxed text-ink-soft">
                    <span className="font-bold text-ink">{title}.</span> {text}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {relatedRows.length > 0 && (
        <section className="mt-24">
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="eyebrow text-clay">More from {category.name}</p>
              <h2 className="mt-2 font-display text-4xl font-semibold tracking-tight">
                Pairs nicely with
              </h2>
            </div>
            <Link
              href={`/products?category=${category.slug}`}
              className="focus-ring hidden rounded-lg text-sm font-bold underline decoration-clay decoration-2 underline-offset-4 hover:text-clay sm:block"
            >
              See all
            </Link>
          </div>
          <div className="mt-8 grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {relatedRows.map(({ product: related, category: relatedCategory }) => (
              <ProductCard key={related.id} product={related} category={relatedCategory} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
