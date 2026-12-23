import { NextResponse, type NextRequest } from "next/server";
import { isSameOrigin, jsonError, parseJsonSafely, rateLimitRequest } from "@/lib/api";
import {
  CartError,
  getCartDetails,
  getCartItemsFromRequest,
  updateCartItem,
} from "@/lib/cart";
import { applyCartCookie } from "@/lib/cart-http";
import { isUuid } from "@/lib/ids";
import { cartItemUpdateSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ productId: string }> };

export async function PATCH(request: NextRequest, context: RouteContext) {
  const limited = rateLimitRequest(request, "cart-mutate", 120, 60 * 1000);
  if (limited) return limited;
  if (!isSameOrigin(request)) return jsonError("Cross-origin request rejected.", 403);

  const { productId } = await context.params;
  if (!isUuid(productId)) return jsonError("Invalid product.", 400);

  const body = await parseJsonSafely(request);
  const parsed = cartItemUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("Invalid quantity.", 400, {
      fieldErrors: parsed.error.flatten().fieldErrors,
    });
  }

  try {
    const current = getCartItemsFromRequest(request);
    const items = await updateCartItem(current, productId, parsed.data.quantity);
    const details = await getCartDetails(items);
    return applyCartCookie(NextResponse.json(details), items);
  } catch (error) {
    if (error instanceof CartError) {
      return NextResponse.json(
        { error: error.message, code: error.code, ...(error.details ?? {}) },
        { status: error.status },
      );
    }
    console.error("Cart update failed", error instanceof Error ? error.message : "unknown");
    return jsonError("Could not update your bag. Please try again.", 500);
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  const limited = rateLimitRequest(request, "cart-mutate", 120, 60 * 1000);
  if (limited) return limited;
  if (!isSameOrigin(request)) return jsonError("Cross-origin request rejected.", 403);

  const { productId } = await context.params;
  if (!isUuid(productId)) return jsonError("Invalid product.", 400);

  try {
    const current = getCartItemsFromRequest(request);
    const items = current.filter((item) => item.productId !== productId);
    const details = await getCartDetails(items);
    return applyCartCookie(NextResponse.json(details), items);
  } catch (error) {
    console.error("Cart remove failed", error instanceof Error ? error.message : "unknown");
    return jsonError("Could not update your bag. Please try again.", 500);
  }
}
