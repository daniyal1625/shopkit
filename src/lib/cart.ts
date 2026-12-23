import { eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { products } from "@/db/schema";
import { getRequestCookie } from "@/lib/cookies";
import {
  calculateTotals,
  FREE_SHIPPING_THRESHOLD_MINOR,
  MAX_CART_LINES,
  MAX_CART_QUANTITY,
} from "@/lib/money";

export const CART_COOKIE = "shopkit_cart";
export const CART_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

export type CartCookieItem = {
  productId: string;
  quantity: number;
};

export type CartLineStatus =
  | "ok"
  | "out_of_stock"
  | "insufficient_stock"
  | "unavailable";

export type CartLine = {
  productId: string;
  name: string;
  slug: string;
  imageUrl: string;
  unitPriceMinor: number;
  quantity: number;
  available: number;
  lineTotalMinor: number;
  status: CartLineStatus;
};

export type CartDetails = {
  lines: CartLine[];
  itemCount: number;
  subtotalMinor: number;
  shippingMinor: number;
  totalMinor: number;
  hasIssues: boolean;
  freeShippingRemainingMinor: number;
};

export class CartError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(code: string, message: string, status = 400, details?: Record<string, unknown>) {
    super(message);
    this.name = "CartError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseCartCookie(raw: string | null | undefined): CartCookieItem[] {
  if (!raw) return [];
  try {
    const decoded = Buffer.from(raw, "base64url").toString("utf8");
    const parsed: unknown = JSON.parse(decoded);
    if (!Array.isArray(parsed)) return [];

    const merged = new Map<string, number>();
    for (const entry of parsed) {
      if (!entry || typeof entry !== "object") continue;
      const { productId, quantity } = entry as Record<string, unknown>;
      if (typeof productId !== "string" || !UUID_PATTERN.test(productId)) continue;
      if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1) continue;
      const next = Math.min(MAX_CART_QUANTITY, (merged.get(productId) ?? 0) + quantity);
      merged.set(productId, next);
    }
    return [...merged.entries()]
      .slice(0, MAX_CART_LINES)
      .map(([productId, quantity]) => ({ productId, quantity }));
  } catch {
    return [];
  }
}

export function serializeCartCookie(items: CartCookieItem[]): string {
  if (items.length === 0) return "";
  return Buffer.from(JSON.stringify(items)).toString("base64url");
}

export function getCartCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: CART_COOKIE_MAX_AGE_SECONDS,
  };
}

export function getCartItemsFromRequest(request: Request): CartCookieItem[] {
  return parseCartCookie(getRequestCookie(request, CART_COOKIE));
}

export function countCartItems(items: CartCookieItem[]): number {
  return items.reduce((sum, item) => sum + item.quantity, 0);
}

export async function getCartDetails(items: CartCookieItem[]): Promise<CartDetails> {
  if (items.length === 0) {
    return {
      lines: [],
      itemCount: 0,
      subtotalMinor: 0,
      shippingMinor: 0,
      totalMinor: 0,
      hasIssues: false,
      freeShippingRemainingMinor: FREE_SHIPPING_THRESHOLD_MINOR,
    };
  }

  const rows = await getDb()
    .select()
    .from(products)
    .where(
      inArray(
        products.id,
        items.map((item) => item.productId),
      ),
    );
  const byId = new Map(rows.map((row) => [row.id, row]));

  const lines: CartLine[] = [];
  let subtotalMinor = 0;
  let itemCount = 0;

  for (const item of items) {
    itemCount += item.quantity;
    const product = byId.get(item.productId);
    if (!product || !product.active) {
      lines.push({
        productId: item.productId,
        name: "Unavailable item",
        slug: "",
        imageUrl: "",
        unitPriceMinor: 0,
        quantity: item.quantity,
        available: 0,
        lineTotalMinor: 0,
        status: "unavailable",
      });
      continue;
    }

    const available = Math.max(0, product.stock - product.reserved);
    const status: CartLineStatus =
      available <= 0
        ? "out_of_stock"
        : item.quantity > available
          ? "insufficient_stock"
          : "ok";
    const lineTotalMinor = product.priceMinor * item.quantity;
    subtotalMinor += lineTotalMinor;
    lines.push({
      productId: product.id,
      name: product.name,
      slug: product.slug,
      imageUrl: product.imageUrl,
      unitPriceMinor: product.priceMinor,
      quantity: item.quantity,
      available,
      lineTotalMinor,
      status,
    });
  }

  const totals = calculateTotals(subtotalMinor);
  return {
    lines,
    itemCount,
    ...totals,
    hasIssues: lines.some((line) => line.status !== "ok"),
    freeShippingRemainingMinor: Math.max(
      0,
      FREE_SHIPPING_THRESHOLD_MINOR - subtotalMinor,
    ),
  };
}

function mergeItem(
  items: CartCookieItem[],
  productId: string,
  quantity: number,
): CartCookieItem[] {
  if (quantity <= 0) return items.filter((item) => item.productId !== productId);
  const exists = items.some((item) => item.productId === productId);
  if (exists) {
    return items.map((item) =>
      item.productId === productId ? { ...item, quantity } : item,
    );
  }
  if (items.length >= MAX_CART_LINES) {
    throw new CartError("CART_FULL", "Your bag is full. Remove an item to add another.", 409);
  }
  return [...items, { productId, quantity }];
}

export async function addCartItem(
  current: CartCookieItem[],
  productId: string,
  quantity: number,
): Promise<CartCookieItem[]> {
  return getDb().transaction(async (tx) => {
    const [product] = await tx
      .select()
      .from(products)
      .where(eq(products.id, productId))
      .for("update");
    if (!product || !product.active) {
      throw new CartError("PRODUCT_UNAVAILABLE", "This product is no longer available.", 404);
    }

    const existing = current.find((item) => item.productId === productId);
    const nextQuantity = (existing?.quantity ?? 0) + quantity;
    if (nextQuantity > MAX_CART_QUANTITY) {
      throw new CartError(
        "QUANTITY_LIMIT",
        `You can add up to ${MAX_CART_QUANTITY} of ${product.name} per order.`,
        409,
      );
    }

    const available = product.stock - product.reserved;
    if (available <= 0) {
      throw new CartError("OUT_OF_STOCK", `${product.name} is sold out.`, 409, { available: 0 });
    }
    if (nextQuantity > available) {
      throw new CartError(
        "INSUFFICIENT_STOCK",
        available === 1
          ? `Only 1 of ${product.name} is available.`
          : `Only ${available} of ${product.name} are available.`,
        409,
        { available },
      );
    }

    return mergeItem(current, productId, nextQuantity);
  });
}

export async function updateCartItem(
  current: CartCookieItem[],
  productId: string,
  quantity: number,
): Promise<CartCookieItem[]> {
  if (quantity <= 0) {
    return current.filter((item) => item.productId !== productId);
  }
  if (!current.some((item) => item.productId === productId)) {
    throw new CartError("NOT_IN_CART", "That item is not in your bag.", 404);
  }

  return getDb().transaction(async (tx) => {
    const [product] = await tx
      .select()
      .from(products)
      .where(eq(products.id, productId))
      .for("update");
    if (!product || !product.active) {
      throw new CartError("PRODUCT_UNAVAILABLE", "This product is no longer available.", 404);
    }
    const available = Math.max(0, product.stock - product.reserved);
    if (quantity > available) {
      throw new CartError(
        "INSUFFICIENT_STOCK",
        available === 0
          ? `${product.name} is sold out.`
          : available === 1
            ? `Only 1 of ${product.name} is available.`
            : `Only ${available} of ${product.name} are available.`,
        409,
        { available },
      );
    }
    return mergeItem(current, productId, quantity);
  });
}
