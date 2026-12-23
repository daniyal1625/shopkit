import type { NextResponse } from "next/server";
import {
  CART_COOKIE,
  getCartCookieOptions,
  serializeCartCookie,
  type CartCookieItem,
} from "@/lib/cart";

export function applyCartCookie(
  response: NextResponse,
  items: CartCookieItem[],
): NextResponse {
  const options = getCartCookieOptions();
  if (items.length === 0) {
    response.cookies.set(CART_COOKIE, "", { ...options, maxAge: 0 });
  } else {
    response.cookies.set(CART_COOKIE, serializeCartCookie(items), options);
  }
  return response;
}
