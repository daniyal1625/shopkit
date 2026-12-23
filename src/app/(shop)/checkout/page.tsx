import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { AlertTriangle, ArrowRight, ShoppingBag } from "lucide-react";
import { CheckoutForm } from "@/components/checkout-form";
import { CART_COOKIE, getCartDetails, parseCartCookie } from "@/lib/cart";
import { expireStaleOrders } from "@/lib/orders/payments";

export const metadata: Metadata = { title: "Checkout" };

export default async function CheckoutPage() {
  await expireStaleOrders();
  const cookieStore = await cookies();
  const items = parseCartCookie(cookieStore.get(CART_COOKIE)?.value);
  const details = await getCartDetails(items);

  if (details.lines.length === 0) {
    return (
      <div className="container-page py-12 lg:py-16">
        <div className="card-surface mx-auto max-w-2xl px-6 py-16 text-center">
          <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-sage text-moss-deep">
            <ShoppingBag className="h-6 w-6" aria-hidden="true" />
          </span>
          <h1 className="mt-5 font-display text-4xl font-semibold tracking-tight">
            Nothing to check out yet.
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-ink-soft">
            Your bag is empty. Add a thing or two, then come back here.
          </p>
          <Link href="/products" className="btn-clay focus-ring mt-7">
            Browse the shelf
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    );
  }

  if (details.hasIssues) {
    return (
      <div className="container-page py-12 lg:py-16">
        <div className="card-surface mx-auto max-w-2xl px-6 py-16 text-center">
          <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-clay-soft text-clay">
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          </span>
          <h1 className="mt-5 font-display text-4xl font-semibold tracking-tight">
            Your bag needs a quick fix.
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-ink-soft">
            One or more items changed availability while you were shopping. Review
            quantities in your bag, then continue.
          </p>
          <Link href="/cart" className="btn-clay focus-ring mt-7">
            Review bag
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="container-page py-12 lg:py-16">
      <div className="max-w-3xl">
        <p className="eyebrow text-clay">Checkout · guest</p>
        <h1 className="mt-2 font-display text-5xl font-semibold leading-[1.02] tracking-tight sm:text-6xl">
          Where should it go?
        </h1>
        <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-ink-soft">
          Tell us who&apos;s ordering and where it&apos;s headed. We&apos;ll hold your
          items, create the order, and hand off to the demo payment page.
        </p>
      </div>

      <CheckoutForm details={details} />
    </div>
  );
}
