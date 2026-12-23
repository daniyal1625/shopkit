import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, desc, eq } from "drizzle-orm";
import { ArrowLeft, ExternalLink, Layers } from "lucide-react";
import { DeleteProductButton } from "@/components/admin/delete-product-button";
import { ProductForm } from "@/components/admin/product-form";
import { StockAdjustForm } from "@/components/admin/stock-adjust-form";
import { getDb } from "@/db";
import { stockAdjustments } from "@/db/schema";
import { formatDateTime } from "@/lib/format";
import { minorToPriceInput } from "@/lib/money";
import { getCategories, getProductById } from "@/lib/orders/queries";
import { availableStock } from "@/lib/products";

export const metadata: Metadata = { title: "Edit product · Admin" };

type PageProps = { params: Promise<{ id: string }> };

export default async function AdminEditProductPage({ params }: PageProps) {
  const { id } = await params;
  const [product, categories] = await Promise.all([getProductById(id), getCategories()]);
  if (!product) notFound();

  const adjustments = await getDb()
    .select()
    .from(stockAdjustments)
    .where(eq(stockAdjustments.productId, product.id))
    .orderBy(desc(stockAdjustments.createdAt), asc(stockAdjustments.id))
    .limit(8);

  const available = availableStock(product);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link
            href="/admin/products"
            className="focus-ring inline-flex items-center gap-1.5 rounded-lg text-xs font-bold uppercase tracking-[0.14em] text-ink-soft transition hover:text-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Products
          </Link>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <h1 className="font-display text-4xl font-semibold tracking-tight sm:text-5xl">{product.name}</h1>
            <span
              className={`rounded-full px-3 py-1 text-xs font-extrabold ${
                product.active ? "bg-sage text-moss-deep" : "bg-stone-200 text-stone-700"
              }`}
            >
              {product.active ? "Active" : "Archived"}
            </span>
          </div>
          <p className="mt-2 font-mono text-xs text-ink-soft">
            {product.sku} · /products/{product.slug}
          </p>
        </div>
        {product.active && (
          <Link
            href={`/products/${product.slug}`}
            target="_blank"
            className="btn-ghost focus-ring border-ink/15 bg-cream"
          >
            View on storefront
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </Link>
        )}
      </div>

      <ProductForm
        mode="edit"
        productId={product.id}
        categories={categories.map((category) => ({ id: category.id, name: category.name }))}
        initial={{
          name: product.name,
          slug: product.slug,
          sku: product.sku,
          description: product.description,
          price: minorToPriceInput(product.priceMinor),
          categoryId: product.categoryId,
          imageUrl: product.imageUrl,
          active: product.active,
          featured: product.featured,
          stock: String(product.stock),
        }}
      />

      <div className="mt-6 grid gap-6 xl:grid-cols-12">
        <section className="rounded-[1.5rem] border border-line/80 bg-cream p-6 xl:col-span-5">
          <h2 className="font-display text-xl font-semibold tracking-tight">Inventory</h2>
          <dl className="mt-5 grid grid-cols-3 gap-3">
            <div className="rounded-2xl bg-paper/70 px-4 py-3.5">
              <dt className="text-[11px] font-bold uppercase tracking-[0.1em] text-ink-soft">On hand</dt>
              <dd className="mt-1 font-display text-3xl font-semibold">{product.stock}</dd>
            </div>
            <div className="rounded-2xl bg-paper/70 px-4 py-3.5">
              <dt className="text-[11px] font-bold uppercase tracking-[0.1em] text-ink-soft">Reserved</dt>
              <dd className="mt-1 font-display text-3xl font-semibold">{product.reserved}</dd>
            </div>
            <div
              className={`rounded-2xl px-4 py-3.5 ${
                available <= 0 ? "bg-stone-200/80" : available <= 5 ? "bg-clay-soft" : "bg-sage/70"
              }`}
            >
              <dt className="text-[11px] font-bold uppercase tracking-[0.1em] text-ink-soft">Available</dt>
              <dd className="mt-1 font-display text-3xl font-semibold">{available}</dd>
            </div>
          </dl>
          <p className="mt-4 text-xs leading-relaxed text-ink-soft">
            Available is what shoppers can add to a cart right now. Reserved units are held by checkouts that are still awaiting payment.
          </p>

          {adjustments.length > 0 && (
            <div className="mt-6">
              <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] text-ink-soft">
                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                Recent adjustments
              </h3>
              <ul className="mt-2.5 divide-y divide-line/60 text-sm">
                {adjustments.map((entry) => (
                  <li key={entry.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{entry.reason}</p>
                      <p className="text-[11px] text-ink-soft">{formatDateTime(entry.createdAt)}</p>
                    </div>
                    <span
                      className={`shrink-0 font-mono text-xs font-extrabold ${
                        entry.delta > 0 ? "text-success" : "text-clay"
                      }`}
                    >
                      {entry.delta > 0 ? `+${entry.delta}` : entry.delta}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section className="rounded-[1.5rem] border border-line/80 bg-cream p-6 xl:col-span-4">
          <h2 className="font-display text-xl font-semibold tracking-tight">Adjust stock</h2>
          <p className="mt-1 text-xs text-ink-soft">Every change is logged with a reason.</p>
          <StockAdjustForm productId={product.id} reserved={product.reserved} />
        </section>

        <section className="rounded-[1.5rem] border border-line/80 bg-cream p-6 xl:col-span-3">
          <h2 className="font-display text-xl font-semibold tracking-tight">Danger zone</h2>
          <p className="mt-1 text-xs leading-relaxed text-ink-soft">
            {product.reserved > 0
              ? "This product has stock reserved by open checkouts. Deleting removes it from the catalog; those checkouts will fail on payment."
              : "Need it gone from the shop? Deleting is instant and cannot be undone."}
          </p>
          <div className="mt-4">
            <DeleteProductButton
              productId={product.id}
              productName={product.name}
              archived={!product.active}
            />
          </div>
        </section>
      </div>
    </div>
  );
}
