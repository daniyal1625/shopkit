import type { Metadata } from "next";
import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { PackagePlus, Pencil, Plus } from "lucide-react";
import { ProductImage } from "@/components/product-image";
import { getDb } from "@/db";
import { categories, products } from "@/db/schema";
import { formatMoney, minorToPriceInput } from "@/lib/money";
import { availableStock, stockLabel } from "@/lib/products";

export const metadata: Metadata = { title: "Products · Admin" };

export default async function AdminProductsPage() {
  const rows = await getDb()
    .select({ product: products, category: categories })
    .from(products)
    .innerJoin(categories, eq(products.categoryId, categories.id))
    .orderBy(asc(products.name));

  const activeCount = rows.filter((row) => row.product.active).length;
  const outOfStock = rows.filter(
    (row) => row.product.active && availableStock(row.product) <= 0,
  ).length;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div>
          <p className="eyebrow text-clay">Catalog</p>
          <h1 className="mt-2 font-display text-4xl font-semibold tracking-tight sm:text-5xl">Products</h1>
          <p className="mt-2 text-sm text-ink-soft">
            {rows.length} total · {activeCount} active · {outOfStock} out of stock
          </p>
        </div>
        <Link href="/admin/products/new" className="btn-primary focus-ring">
          <Plus className="h-4 w-4" aria-hidden="true" />
          New product
        </Link>
      </div>

      {rows.length === 0 ? (
        <div className="mt-8 rounded-[1.5rem] border border-dashed border-line bg-cream px-6 py-16 text-center">
          <PackagePlus className="mx-auto h-10 w-10 text-ink-soft" aria-hidden="true" />
          <h2 className="mt-4 font-display text-2xl font-semibold">No products yet</h2>
          <p className="mx-auto mt-2 max-w-sm text-sm text-ink-soft">
            Add your first product, or run{" "}
            <code className="rounded bg-paper px-1.5 py-0.5 font-mono text-xs">npm run db:seed</code>{" "}
            to load the demo catalog.
          </p>
          <Link href="/admin/products/new" className="btn-primary focus-ring mt-6">
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add product
          </Link>
        </div>
      ) : (
        <div className="mt-8 overflow-hidden rounded-[1.5rem] border border-line/80 bg-cream">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead className="border-b border-line/70 bg-paper/50 text-[11px] font-bold uppercase tracking-[0.1em] text-ink-soft">
                <tr>
                  <th className="px-6 py-3.5">Product</th>
                  <th className="px-4 py-3.5">Category</th>
                  <th className="px-4 py-3.5 text-right">Price</th>
                  <th className="px-4 py-3.5 text-right">Stock</th>
                  <th className="px-4 py-3.5 text-right">Reserved</th>
                  <th className="px-4 py-3.5 text-right">Available</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-6 py-3.5 text-right">Edit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {rows.map(({ product, category }) => {
                  const available = availableStock(product);
                  const level = stockLabel(available);
                  return (
                    <tr key={product.id} className="transition hover:bg-paper/40">
                      <td className="px-6 py-3.5">
                        <div className="flex items-center gap-3">
                          <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-line/70 bg-paper">
                            <ProductImage
                              src={product.imageUrl}
                              alt={product.name}
                              className="h-full w-full object-cover"
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate font-bold">{product.name}</p>
                            <p className="truncate font-mono text-[11px] text-ink-soft">
                              {product.sku} · /{product.slug}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs font-semibold text-ink-soft">{category.name}</td>
                      <td className="px-4 py-3.5 text-right font-extrabold">
                        {formatMoney(product.priceMinor)}
                        <span className="block text-[11px] font-medium text-ink-soft">
                          ${minorToPriceInput(product.priceMinor)} stored
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right font-bold">{product.stock}</td>
                      <td className="px-4 py-3.5 text-right font-semibold text-ink-soft">{product.reserved}</td>
                      <td className="px-4 py-3.5 text-right font-bold">{available}</td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap gap-1.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${
                              !product.active
                                ? "bg-stone-200 text-stone-700"
                                : level === "sold_out"
                                  ? "bg-stone-200 text-stone-700"
                                  : level === "low"
                                    ? "bg-clay-soft text-clay"
                                    : "bg-sage text-moss-deep"
                            }`}
                          >
                            {!product.active ? "Archived" : level === "sold_out" ? "Out of stock" : level === "low" ? "Low" : "Live"}
                          </span>
                          {product.featured && product.active && (
                            <span className="rounded-full bg-honey/40 px-2 py-0.5 text-[11px] font-extrabold text-ink">
                              Featured
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-3.5 text-right">
                        <Link
                          href={`/admin/products/${product.id}`}
                          aria-label={`Edit ${product.name}`}
                          className="focus-ring inline-flex h-8 w-8 items-center justify-center rounded-full border border-line text-ink-soft transition hover:border-ink hover:text-ink"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
