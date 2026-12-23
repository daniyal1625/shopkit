import { NextResponse, type NextRequest } from "next/server";
import { isSameOrigin, jsonError, parseJsonSafely, rateLimitRequest } from "@/lib/api";
import {
  addCartItem,
  getCartDetails,
  getCartItemsFromRequest,
} from "@/lib/cart";
import { applyCartCookie } from "@/lib/cart-http";
import { CartError } from "@/lib/cart";
import { cartItemAddSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const limited = rateLimitRequest(request, "cart-mutate", 120, 60 * 1000);
  if (limited) return limited;
  if (!isSameOrigin(request)) return jsonError("Cross-origin request rejected.", 403);

  const body = await parseJsonSafely(request);
  const parsed = cartItemAddSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("Invalid cart item.", 400, {
      fieldErrors: parsed.error.flatten().fieldErrors,
    });
  }

  try {
    const current = getCartItemsFromRequest(request);
    const items = await addCartItem(current, parsed.data.productId, parsed.data.quantity);
    const details = await getCartDetails(items);
    return applyCartCookie(NextResponse.json(details), items);
  } catch (error) {
    if (error instanceof CartError) {
      return NextResponse.json(
        { error: error.message, code: error.code, ...(error.details ?? {}) },
        { status: error.status },
      );
    }
    console.error("Cart add failed", error instanceof Error ? error.message : "unknown");
    return jsonError("Could not update your bag. Please try again.", 500);
  }
}
