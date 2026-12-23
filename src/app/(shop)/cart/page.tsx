import type { Metadata } from "next";
import { cookies } from "next/headers";
import { CartView } from "@/components/cart-view";
import { CART_COOKIE, getCartDetails, parseCartCookie } from "@/lib/cart";

export const metadata: Metadata = { title: "Your bag" };

export default async function CartPage() {
  const cookieStore = await cookies();
  const items = parseCartCookie(cookieStore.get(CART_COOKIE)?.value);
  const details = await getCartDetails(items);

  return (
    <div className="container-page py-12 lg:py-16">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow text-clay">Your bag</p>
          <h1 className="mt-2 font-display text-5xl font-semibold leading-[1.02] tracking-tight sm:text-6xl">
            Almost yours.
          </h1>
          <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-ink-soft">
            A quick once-over before checkout. Quantities are capped by live stock
            and the demo 10-per-item limit.
          </p>
        </div>
        <p className="rounded-full border border-line bg-cream px-4 py-2 text-sm font-bold text-ink-soft">
          {details.itemCount} {details.itemCount === 1 ? "item" : "items"} in bag
        </p>
      </div>

      <CartView key={JSON.stringify(details)} initial={details} />
    </div>
  );
}
