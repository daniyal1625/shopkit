import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { ProductImage } from "@/components/product-image";
import type { Category, Product } from "@/db/schema";
import { formatMoney } from "@/lib/money";
import { availableStock, stockLabel, stockLevel } from "@/lib/products";

const STOCK_STYLES = {
  sold_out: "bg-stone-200 text-stone-700",
  low: "bg-clay-soft text-clay",
  in_stock: "bg-sage text-moss-deep",
} as const;

type ProductCardProps = {
  product: Product;
  category: Category | { name: string };
  priority?: boolean;
};

export function ProductCard({ product, category, priority = false }: ProductCardProps) {
  const available = availableStock(product);
  const level = stockLevel(available);

  return (
    <Link
      href={`/products/${product.slug}`}
      className="group flex h-full flex-col focus-ring rounded-[1.75rem]"
    >
      <div className="relative overflow-hidden rounded-[1.75rem] border border-line/70 bg-mist">
        <div className="aspect-[4/3] w-full overflow-hidden">
          <ProductImage
            src={product.imageUrl}
            alt={product.name}
            eager={priority}
            className="h-full w-full object-cover transition duration-500 ease-out group-hover:scale-[1.04]"
          />
        </div>
        <span
          className={`absolute left-3.5 top-3.5 rounded-full px-2.5 py-1 text-[11px] font-bold ${STOCK_STYLES[level]}`}
        >
          {stockLabel(available)}
        </span>
        <span className="absolute bottom-3.5 right-3.5 flex h-9 w-9 translate-y-2 items-center justify-center rounded-full bg-cream text-ink opacity-0 shadow-sm transition duration-300 group-hover:translate-y-0 group-hover:opacity-100">
          <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
        </span>
      </div>

      <div className="flex flex-1 flex-col px-1 pt-4">
        <p className="eyebrow text-ink-soft/70">{category.name}</p>
        <div className="mt-1.5 flex items-start justify-between gap-3">
          <h3 className="font-display text-[1.35rem] font-semibold leading-tight tracking-tight text-ink">
            {product.name}
          </h3>
          <p className="shrink-0 pt-0.5 text-[15px] font-extrabold text-ink">
            {formatMoney(product.priceMinor, product.currency)}
          </p>
        </div>
        <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-ink-soft">
          {product.description}
        </p>
      </div>
    </Link>
  );
}
