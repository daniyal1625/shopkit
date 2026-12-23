import { randomBytes } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  orders,
  orderItems,
  orderStatusHistory,
  products,
  type Order,
  type ShippingAddress,
} from "@/db/schema";
import type { CartCookieItem } from "@/lib/cart";
import { getAppUrl, getServerEnv } from "@/lib/env";
import { MAX_CART_LINES, MAX_CART_QUANTITY, calculateTotals } from "@/lib/money";
import { getPaymentProvider, type PaymentProvider, type PaymentSessionResult } from "@/lib/payments";
import { checkoutSchema } from "@/lib/validation";
import { expireStaleOrders } from "./payments";
import { lockProducts, releaseReservedStock } from "./stock";

export class CheckoutError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(code: string, status: number, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "CheckoutError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export type CreateCheckoutInput = {
  details: unknown;
  items: CartCookieItem[];
  provider?: PaymentProvider;
};

export type CreateCheckoutResult = {
  order: Order;
  session: PaymentSessionResult;
};

function aggregateItems(items: CartCookieItem[]): CartCookieItem[] {
  const merged = new Map<string, number>();
  for (const item of items) {
    merged.set(item.productId, (merged.get(item.productId) ?? 0) + item.quantity);
  }
  if (merged.size === 0) {
    throw new CheckoutError("CART_EMPTY", 400, "Your bag is empty.");
  }
  if (merged.size > MAX_CART_LINES) {
    throw new CheckoutError("CART_TOO_LARGE", 400, "Your bag has too many different items.");
  }
  const result = [...merged.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([productId, quantity]) => ({ productId, quantity }));
  for (const item of result) {
    if (!Number.isInteger(item.quantity) || item.quantity < 1) {
      throw new CheckoutError("INVALID_QUANTITY", 400, "Cart quantities must be positive.");
    }
    if (item.quantity > MAX_CART_QUANTITY) {
      throw new CheckoutError(
        "QUANTITY_LIMIT",
        400,
        `You can order at most ${MAX_CART_QUANTITY} of a single item.`,
      );
    }
  }
  return result;
}

function generateOrderNumber(): string {
  return `SK-${randomBytes(4).toString("hex").toUpperCase()}`;
}

async function cancelOrderAfterSessionFailure(orderId: string): Promise<void> {
  await getDb().transaction(async (tx) => {
    const [order] = await tx
      .select()
      .from(orders)
      .where(eq(orders.id, orderId))
      .for("update");
    if (!order || order.status !== "pending_payment") return;

    const items = await tx
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, orderId));
    if (order.stockReserved) {
      await releaseReservedStock(tx, items);
    }
    const now = new Date();
    await tx
      .update(orders)
      .set({
        status: "cancelled",
        paymentStatus: "failed",
        cancelReason: "payment_session_failed",
        stockReserved: false,
        cancelledAt: now,
        updatedAt: now,
      })
      .where(eq(orders.id, orderId));
    await tx.insert(orderStatusHistory).values({
      orderId,
      fromStatus: "pending_payment",
      toStatus: "cancelled",
      note: "Payment session could not be created — reserved stock released",
      createdAt: now,
    });
  });
}

/**
 * Creates an order and a provider payment session. Prices, shipping, totals
 * and stock availability are derived exclusively from database rows; any
 * client-supplied amount fields are stripped by the schema and ignored.
 *
 * Stock is reserved here inside a row-locked transaction, then decremented
 * for real when the signed payment webhook confirms payment.
 */
export async function createCheckout(
  input: CreateCheckoutInput,
): Promise<CreateCheckoutResult> {
  const parsed = checkoutSchema.safeParse(input.details);
  if (!parsed.success) {
    throw new CheckoutError(
      "VALIDATION_ERROR",
      400,
      "Please check the highlighted checkout details.",
      { fieldErrors: parsed.error.flatten().fieldErrors },
    );
  }
  const details = parsed.data;
  const items = aggregateItems(input.items);
  const env = getServerEnv();
  const provider = input.provider ?? getPaymentProvider();
  const expiresAt = new Date(Date.now() + env.PAYMENT_SESSION_TTL_SECONDS * 1000);

  await expireStaleOrders();

  const shippingAddress: ShippingAddress = {
    addressLine1: details.addressLine1,
    addressLine2: details.addressLine2,
    city: details.city,
    region: details.region,
    postalCode: details.postalCode,
    country: details.country,
  };

  const order = await getDb().transaction(async (tx) => {
    const locked = await lockProducts(
      tx,
      items.map((item) => item.productId),
    );
    const orderLines: {
      productId: string;
      productName: string;
      productSlug: string;
      imageUrl: string;
      unitPriceMinor: number;
      quantity: number;
      lineTotalMinor: number;
    }[] = [];

    for (const item of items) {
      const product = locked.get(item.productId);
      if (!product || !product.active) {
        throw new CheckoutError(
          "PRODUCT_UNAVAILABLE",
          409,
          "An item in your bag is no longer available. Please review your bag.",
          { productId: item.productId },
        );
      }
      const available = product.stock - product.reserved;
      if (item.quantity > available) {
        throw new CheckoutError(
          "INSUFFICIENT_STOCK",
          409,
          available <= 0
            ? `${product.name} is no longer in stock.`
            : `Only ${available} of ${product.name} remain${available === 1 ? "s" : ""}.`,
          { productId: product.id, available },
        );
      }
      orderLines.push({
        productId: product.id,
        productName: product.name,
        productSlug: product.slug,
        imageUrl: product.imageUrl,
        unitPriceMinor: product.priceMinor,
        quantity: item.quantity,
        lineTotalMinor: product.priceMinor * item.quantity,
      });
    }

    const subtotalMinor = orderLines.reduce((sum, line) => sum + line.lineTotalMinor, 0);
    const totals = calculateTotals(subtotalMinor);
    const now = new Date();

    const [created] = await tx
      .insert(orders)
      .values({
        orderNumber: generateOrderNumber(),
        publicToken: randomBytes(24).toString("base64url"),
        email: details.email,
        customerName: details.customerName,
        phone: details.phone ?? null,
        shippingAddress,
        subtotalMinor: totals.subtotalMinor,
        shippingMinor: totals.shippingMinor,
        totalMinor: totals.totalMinor,
        status: "pending_payment",
        paymentStatus: "pending",
        paymentProvider: provider.name,
        stockReserved: true,
        paymentExpiresAt: expiresAt,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    await tx.insert(orderItems).values(
      orderLines.map((line) => ({
        orderId: created.id,
        ...line,
      })),
    );

    for (const line of orderLines) {
      await tx
        .update(products)
        .set({
          reserved: sql`${products.reserved} + ${line.quantity}`,
          updatedAt: now,
        })
        .where(eq(products.id, line.productId));
    }

    await tx.insert(orderStatusHistory).values({
      orderId: created.id,
      fromStatus: null,
      toStatus: "pending_payment",
      note: "Order created — awaiting payment (stock reserved)",
      createdAt: now,
    });

    return created;
  });

  try {
    const session = await provider.createSession({
      orderId: order.id,
      orderNumber: order.orderNumber,
      amountMinor: order.totalMinor,
      currency: order.currency,
      customerEmail: order.email,
      description: `ShopKit order ${order.orderNumber}`,
      returnUrl: getAppUrl(`/order/${order.publicToken}`),
      expiresAt,
      idempotencyKey: order.id,
    });

    const [updated] = await getDb()
      .update(orders)
      .set({ paymentSessionId: session.providerSessionId, updatedAt: new Date() })
      .where(eq(orders.id, order.id))
      .returning();

    return { order: updated ?? order, session };
  } catch (error) {
    await cancelOrderAfterSessionFailure(order.id).catch(() => undefined);
    if (error instanceof CheckoutError) throw error;
    throw new CheckoutError(
      "PAYMENT_UNAVAILABLE",
      502,
      "We could not start the payment session. Please try again.",
    );
  }
}
