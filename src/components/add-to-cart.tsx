"use client";

import { Check, Minus, Plus, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatMoney, MAX_CART_QUANTITY } from "@/lib/money";

type AddToCartProps = {
  productId: string;
  productName: string;
  available: number;
  priceMinor: number;
  currency: string;
};

export function AddToCart({
  productId,
  productName,
  available,
  priceMinor,
  currency,
}: AddToCartProps) {
  const router = useRouter();
  const soldOut = available <= 0;
  const maxQuantity = Math.min(MAX_CART_QUANTITY, Math.max(1, available));
  const [quantity, setQuantity] = useState(1);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState(false);

  async function addToBag() {
    setPending(true);
    setError(null);
    setAdded(false);
    try {
      const response = await fetch("/api/cart/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId, quantity }),
      });
      const data = (await response.json().catch(() => null)) as
        | { error?: string }
        | null;
      if (!response.ok) {
        setError(data?.error ?? "Could not add this item to your bag.");
        return;
      }
      setAdded(true);
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setPending(false);
    }
  }

  if (soldOut) {
    return (
      <div className="rounded-2xl border border-line bg-paper/70 px-5 py-4 text-sm font-semibold text-ink-soft">
        This piece is sold out right now. Check back soon — or explore something else
        from the shelf.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="inline-flex h-12 items-center justify-between rounded-full border border-line bg-cream px-2 sm:w-36">
          <button
            type="button"
            onClick={() => {
              setQuantity((value) => Math.max(1, value - 1));
              setAdded(false);
            }}
            disabled={pending || quantity <= 1}
            aria-label="Decrease quantity"
            className="focus-ring flex h-9 w-9 items-center justify-center rounded-full transition hover:bg-paper disabled:opacity-35"
          >
            <Minus className="h-4 w-4" aria-hidden="true" />
          </button>
          <span className="min-w-8 text-center text-sm font-extrabold" aria-live="polite">
            {quantity}
          </span>
          <button
            type="button"
            onClick={() => {
              setQuantity((value) => Math.min(maxQuantity, value + 1));
              setAdded(false);
            }}
            disabled={pending || quantity >= maxQuantity}
            aria-label="Increase quantity"
            className="focus-ring flex h-9 w-9 items-center justify-center rounded-full transition hover:bg-paper disabled:opacity-35"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <button
          type="button"
          onClick={addToBag}
          disabled={pending}
          className="btn-clay focus-ring h-12 flex-1 px-8"
        >
          <ShoppingBag className="h-4 w-4" aria-hidden="true" />
          {pending
            ? "Adding…"
            : `Add to bag — ${formatMoney(priceMinor * quantity, currency)}`}
        </button>
      </div>

      <div aria-live="polite" className="min-h-6 text-sm">
        {error && (
          <p className="rounded-xl bg-red-50 px-3.5 py-2.5 font-semibold text-danger ring-1 ring-red-100">
            {error}
          </p>
        )}
        {added && !error && (
          <p className="flex flex-wrap items-center gap-2 rounded-xl bg-sage px-3.5 py-2.5 font-semibold text-moss-deep">
            <Check className="h-4 w-4" aria-hidden="true" />
            Added {productName} to your bag.
            <Link href="/cart" className="underline underline-offset-2 hover:text-ink">
              View bag
            </Link>
          </p>
        )}
      </div>
    </div>
  );
}
