import type { Metadata } from "next";
import Link from "next/link";
import { CatalogToolbar } from "@/components/catalog-toolbar";
import { ProductCard } from "@/components/product-card";
import { getCategories, getProductsWithCategories } from "@/lib/orders/queries";

export const metadata: Metadata = {
  title: "Shop all goods",
  description: "Browse the full ShopKit shelf: considered essentials for home, desk and the road.",
};

const ALLOWED_SORTS = new Set(["featured", "price-asc", "price-desc", "newest"]);

type CatalogPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function single(value: string | string[] | undefined, maxLength = 80): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

export default async function ProductsPage({ searchParams }: CatalogPageProps) {
  const params = await searchParams;
  const search = single(params.search);
  const category = single(params.category, 60);
  const requestedSort = single(params.sort, 30);
  const sort = ALLOWED_SORTS.has(requestedSort) ? requestedSort : "featured";

  const [categories, rows] = await Promise.all([
    getCategories(),
    getProductsWithCategories({ search, category, sort }),
  ]);
  const activeCategory = categories.find((item) => item.slug === category);

  return (
    <div className="container-page py-12 lg:py-16">
      <div className="max-w-3xl">
        <p className="eyebrow text-clay">The full shelf</p>
        <h1 className="mt-2 font-display text-5xl font-semibold leading-[1.02] tracking-tight sm:text-6xl">
          {activeCategory ? activeCategory.name : "Everyday goods, well made."}
        </h1>
        <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-ink-soft">
          {activeCategory
            ? activeCategory.description
            : "A small, deliberate collection — nothing filler, nothing branded, everything useful. Stock counts update live as orders are paid."}
        </p>
      </div>

      <div className="mt-9 rounded-[1.75rem] border border-line/80 bg-cream/70 p-4 sm:p-5">
        <CatalogToolbar
          key={`${search}|${activeCategory?.slug ?? ""}|${sort}`}
          categories={categories.map((item) => ({ name: item.name, slug: item.slug }))}
          initialSearch={search}
          initialCategory={activeCategory?.slug ?? ""}
          initialSort={sort}
        />
      </div>

      <div className="mt-8 flex items-center justify-between gap-4">
        <p className="text-sm font-semibold text-ink-soft" aria-live="polite">
          {rows.length} {rows.length === 1 ? "item" : "items"}
          {search ? (
            <>
              {" "}for <span className="text-ink">“{search}”</span>
            </>
          ) : null}
        </p>
        {(search || category || sort !== "featured") && (
          <Link
            href="/products"
            className="focus-ring rounded-lg text-sm font-bold text-clay underline underline-offset-4 hover:text-ink"
          >
            Clear filters
          </Link>
        )}
      </div>

      {rows.length === 0 ? (
        <div className="card-surface mt-8 flex flex-col items-center px-6 py-20 text-center">
          <p className="font-display text-3xl font-semibold">Nothing on that shelf yet.</p>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-ink-soft">
            Try a different search term or browse the whole collection. Our demo
            catalog has twelve generic essentials across four categories.
          </p>
          <Link href="/products" className="btn-primary focus-ring mt-6">
            Browse all goods
          </Link>
        </div>
      ) : (
        <div className="mt-8 grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map(({ product, category: productCategory }, index) => (
            <ProductCard
              key={product.id}
              product={product}
              category={productCategory}
              priority={index < 3}
            />
          ))}
        </div>
      )}
    </div>
  );
}
