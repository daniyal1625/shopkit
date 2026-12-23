import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { ProductForm } from "@/components/admin/product-form";
import { getCategories } from "@/lib/orders/queries";

export const metadata: Metadata = { title: "New product · Admin" };

export default async function AdminNewProductPage() {
  const categories = await getCategories();

  return (
    <div>
      <Link
        href="/admin/products"
        className="focus-ring inline-flex items-center gap-1.5 rounded-lg text-xs font-bold uppercase tracking-[0.14em] text-ink-soft transition hover:text-ink"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        Products
      </Link>
      <h1 className="mt-3 font-display text-4xl font-semibold tracking-tight sm:text-5xl">
        Add a product.
      </h1>
      <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-soft">
        It goes live immediately if marked active. Prices are validated and stored as cents on the server.
      </p>

      {categories.length === 0 ? (
        <div className="mt-8 rounded-[1.5rem] border border-dashed border-line bg-cream px-6 py-10 text-sm text-ink-soft">
          No categories exist yet. Run{" "}
          <code className="rounded bg-paper px-1.5 py-0.5 font-mono text-xs">npm run db:seed</code>{" "}
          to create the demo catalog and categories.
        </div>
      ) : (
        <ProductForm
          mode="create"
          categories={categories.map((category) => ({ id: category.id, name: category.name }))}
          initial={{
            name: "",
            slug: "",
            sku: "",
            description: "",
            price: "",
            categoryId: categories[0].id,
            imageUrl: "",
            active: true,
            featured: false,
            stock: "10",
          }}
        />
      )}
    </div>
  );
}
