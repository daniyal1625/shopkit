"use client";

import {
  ArrowRight,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ProductImage } from "@/components/product-image";
import type { CartDetails, CartLine } from "@/lib/cart";
import { FREE_SHIPPING_THRESHOLD_MINOR, formatMoney, MAX_CART_QUANTITY } from "@/lib/money";

type CartViewProps = {
  initial: CartDetails;
};

const ISSUE_COPY: Record<Exclude<CartLine["status"], "ok">, (line: CartLine) => string> = {
  out_of_stock: () => "Sold out — remove this item to continue.",
  insufficient_stock: (line) => `Only ${line.available} available — reduce the quantity or remove it.`,
  unavailable: () => "No longer available — remove this item to continue.",
};

export function CartView({ initial }: CartViewProps) {
  const router = useRouter();
  const [details, setDetails] = useState<CartDetails>(initial);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function mutate(productId: string, method: "PATCH" | "DELETE", body?: object) {
    setBusyId(productId);
    setError(null);
    try {
      const response = await fetch(`/api/cart/items/${productId}`, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = (await response.json().catch(() => null)) as
        | (CartDetails & { error?: string })
        | null;
      if (!response.ok || !data) {
        setError(data?.error ?? "Could not update your bag.");
        return;
      }
      setDetails(data);
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setBusyId(null);
    }
  }

  if (details.lines.length === 0) {
    return (
      <div className="card-surface mt-10 flex flex-col items-center px-6 py-20 text-center">
        <span className="flex h-20 w-20 items-center justify-center rounded-full bg-sage text-moss-deep">
          <ShoppingBag className="h-8 w-8" aria-hidden="true" />
        </span>
        <h2 className="mt-6 font-display text-4xl font-semibold tracking-tight">
          Your bag is feeling light.
        </h2>
        <p className="mt-3 max-w-md text-sm leading-relaxed text-ink-soft">
          Start with something useful — a pour-over set, a desk riser, or a
          packable blanket for the weekend.
        </p>
        <Link href="/products" className="btn-clay focus-ring mt-7">
          Browse the shelf
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    );
  }

  const freeShippingPercent = Math.min(
    100,
    Math.round((details.subtotalMinor / FREE_SHIPPING_THRESHOLD_MINOR) * 100),
  );

  return (
    <div className="mt-9 grid gap-8 lg:grid-cols-12">
      <div className="lg:col-span-8">
        {error && (
          <div
            role="alert"
            className="mb-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-danger"
          >
            {error}
          </div>
        )}

        <ul className="space-y-4">
          {details.lines.map((line) => {
            const busy = busyId === line.productId;
            const maxQuantity = Math.min(MAX_CART_QUANTITY, Math.max(1, line.available));
            return (
              <li
                key={line.productId}
                className={`rounded-[1.75rem] border bg-cream p-4 transition sm:p-5 ${
                  line.status === "ok" ? "border-line/80" : "border-clay/40"
                }`}
              >
                <div className="flex gap-4 sm:gap-5">
                  <div className="h-24 w-24 shrink-0 overflow-hidden rounded-2xl bg-mist sm:h-28 sm:w-28">
                    {line.slug ? (
                      <Link href={`/products/${line.slug}`} className="focus-ring block h-full w-full">
                        <ProductImage
                          src={line.imageUrl}
                          alt={line.name}
                          className="h-full w-full object-cover"
                        />
                      </Link>
                    ) : (
                      <ProductImage
                        src=""
                        alt={line.name}
                        className="h-full w-full"
                      />
                    )}
                  </div>

                  <div className="flex min-w-0 flex-1 flex-col">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        {line.slug ? (
                          <Link
                            href={`/products/${line.slug}`}
                            className="focus-ring rounded font-display text-xl font-semibold leading-tight hover:text-moss sm:text-2xl"
                          >
                            {line.name}
                          </Link>
                        ) : (
                          <p className="font-display text-xl font-semibold leading-tight sm:text-2xl">
                            {line.name}
                          </p>
                        )}
                        <p className="mt-1 text-sm text-ink-soft">
                          {line.unitPriceMinor > 0
                            ? `${formatMoney(line.unitPriceMinor)} each`
                            : "This item can no longer be ordered"}
                        </p>
                      </div>
                      <p className="shrink-0 text-base font-extrabold">
                        {formatMoney(line.lineTotalMinor)}
                      </p>
                    </div>

                    {line.status !== "ok" && (
                      <p className="mt-2 text-xs font-bold text-clay">
                        {ISSUE_COPY[line.status](line)}
                      </p>
                    )}

                    <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-4">
                      {line.status === "unavailable" ? (
                        <span />
                      ) : (
                        <div className="inline-flex h-10 items-center rounded-full border border-line bg-paper/60 px-1.5">
                          <button
                            type="button"
                            onClick={() => mutate(line.productId, "PATCH", { quantity: line.quantity - 1 })}
                            disabled={busy}
                            aria-label={`Decrease quantity of ${line.name}`}
                            className="focus-ring flex h-7 w-7 items-center justify-center rounded-full hover:bg-cream disabled:opacity-40"
                          >
                            <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <span className="min-w-8 text-center text-sm font-extrabold">
                            {busy ? "…" : line.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => mutate(line.productId, "PATCH", { quantity: line.quantity + 1 })}
                            disabled={busy || line.quantity >= maxQuantity || line.status !== "ok"}
                            aria-label={`Increase quantity of ${line.name}`}
                            className="focus-ring flex h-7 w-7 items-center justify-center rounded-full hover:bg-cream disabled:opacity-40"
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => mutate(line.productId, "DELETE")}
                        disabled={busy}
                        className="focus-ring inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-xs font-bold text-ink-soft transition hover:bg-clay-soft hover:text-clay disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Remove
                      </button>
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>

        <div className="mt-5 flex items-center justify-between">
          <Link
            href="/products"
            className="focus-ring rounded-lg text-sm font-bold text-ink underline decoration-clay decoration-2 underline-offset-4 hover:text-clay"
          >
            ← Keep shopping
          </Link>
          <span className="text-xs font-semibold text-ink-soft">
            Stock checked live from the database
          </span>
        </div>
      </div>

      <aside className="lg:col-span-4">
        <div className="sticky top-36 space-y-4">
          <div className="rounded-[1.75rem] border border-line bg-cream p-6">
            <h2 className="font-display text-2xl font-semibold tracking-tight">Order summary</h2>

            <div className="mt-5 rounded-2xl bg-paper/70 p-4">
              {details.freeShippingRemainingMinor > 0 ? (
                <p className="text-xs font-semibold leading-relaxed text-ink-soft">
                  Add{" "}
                  <span className="font-extrabold text-ink">
                    {formatMoney(details.freeShippingRemainingMinor)}
                  </span>{" "}
                  more to unlock free shipping.
                </p>
              ) : (
                <p className="text-xs font-extrabold text-moss-deep">
                  Free shipping unlocked.
                </p>
              )}
              <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-line/70">
                <div
                  className="h-full rounded-full bg-moss transition-all duration-500"
                  style={{ width: `${freeShippingPercent}%` }}
                />
              </div>
            </div>

            <dl className="mt-5 space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <dt className="text-ink-soft">Subtotal</dt>
                <dd className="font-bold">{formatMoney(details.subtotalMinor)}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-ink-soft">Shipping estimate</dt>
                <dd className="font-bold">
                  {details.shippingMinor === 0 ? "Free" : formatMoney(details.shippingMinor)}
                </dd>
              </div>
              <div className="flex items-center justify-between border-t border-line pt-3 text-base">
                <dt className="font-extrabold">Total</dt>
                <dd className="font-extrabold">{formatMoney(details.totalMinor)}</dd>
              </div>
            </dl>

            {details.hasIssues ? (
              <div className="mt-6">
                <p className="rounded-xl bg-clay-soft px-3.5 py-2.5 text-xs font-bold leading-relaxed text-clay">
                  Fix the highlighted items above before checking out.
                </p>
                <button
                  type="button"
                  disabled
                  className="btn-primary mt-3 w-full opacity-50"
                >
                  Continue to checkout
                </button>
              </div>
            ) : (
              <Link href="/checkout" className="btn-clay focus-ring mt-6 w-full">
                Continue to checkout
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            )}

            <p className="mt-4 text-center text-[11px] leading-relaxed text-ink-soft">
              Prices, stock and totals are always recalculated on the server.
            </p>
          </div>

          <div className="flex items-start gap-2.5 rounded-2xl border border-moss/15 bg-sage/60 px-4 py-3.5 text-xs leading-relaxed text-moss-deep">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>
              <span className="font-extrabold">No real payment.</span> The next step
              opens a clearly labeled DEMO PAY page that accepts test cards only.
            </p>
          </div>
        </div>
      </aside>
    </div>
  );
}
