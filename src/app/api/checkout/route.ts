import { NextResponse, type NextRequest } from "next/server";
import { isSameOrigin, jsonError, parseJsonSafely, rateLimitRequest } from "@/lib/api";
import { CART_COOKIE, getCartDetails, getCartItemsFromRequest } from "@/lib/cart";
import { getCartCookieOptions } from "@/lib/cart";
import { CheckoutError, createCheckout } from "@/lib/orders/checkout";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const limited = rateLimitRequest(request, "checkout", 10, 10 * 60 * 1000);
  if (limited) return limited;
  if (!isSameOrigin(request)) return jsonError("Cross-origin request rejected.", 403);

  const body = await parseJsonSafely(request);
  const items = getCartItemsFromRequest(request);
  if (items.length === 0) {
    return jsonError("Your bag is empty.", 400, { code: "CART_EMPTY" });
  }

  // Fail fast on availability issues before touching stock reservations.
  const details = await getCartDetails(items);
  if (details.hasIssues) {
    return jsonError(
      "Some items in your bag are no longer available in the requested quantity. Please review your bag.",
      409,
      { code: "CART_ISSUES" },
    );
  }

  try {
    const result = await createCheckout({ details: body, items });
    const response = NextResponse.json({
      ok: true,
      redirectUrl: result.session.redirectUrl,
      orderToken: result.order.publicToken,
    });
    response.cookies.set(CART_COOKIE, "", { ...getCartCookieOptions(), maxAge: 0 });
    return response;
  } catch (error) {
    if (error instanceof CheckoutError) {
      return NextResponse.json(
        { error: error.message, code: error.code, ...(error.details ?? {}) },
        { status: error.status },
      );
    }
    console.error("Checkout failed", error instanceof Error ? error.message : "unknown");
    return jsonError("Checkout could not be started. Please try again.", 500);
  }
}
