import { and, count, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { POST as checkoutPost } from "@/app/api/checkout/route";
import { POST as webhookPost } from "@/app/api/webhooks/payments/route";
import { getDb } from "@/db";
import {
  orderItems,
  orders,
  orderStatusHistory,
  paymentSessions,
  products,
  webhookEvents,
  type Order,
} from "@/db/schema";
import { CheckoutError, createCheckout } from "@/lib/orders/checkout";
import { expireStaleOrders } from "@/lib/orders/payments";
import { getOrderByPublicToken } from "@/lib/orders/queries";
import { buildWebhookEvent, cartCookieHeader, createPendingOrder, createProduct, makeJsonRequest, resetDatabase, signWebhookBody, validCheckoutDetails } from "../helpers";

beforeEach(async () => {
  await resetDatabase();
});

async function loadOrder(id: string): Promise<Order> {
  const [row] = await getDb().select().from(orders).where(eq(orders.id, id));
  return row;
}

async function sendSignedWebhook(
  payload: unknown,
  options: {
    secret?: string;
    timestamp?: number;
    rawBodyOverride?: string;
    signatureHeader?: string | null;
  } = {},
) {
  const rawBody = options.rawBodyOverride ?? JSON.stringify(payload);
  const headers: Record<string, string> = {};
  if (options.signatureHeader === null) {
    // deliberately omit the signature header
  } else if (options.signatureHeader !== undefined) {
    headers["x-shopkit-signature"] = options.signatureHeader;
  } else {
    headers["x-shopkit-signature"] = signWebhookBody(rawBody, {
      secret: options.secret,
      timestamp: options.timestamp,
    });
  }
  return webhookPost(
    makeJsonRequest("/api/webhooks/payments", { rawBody, headers }),
  );
}

describe("checkout route: server-side pricing and reservation", () => {
  it("ignores client price/total/status tampering and reserves stock", async () => {
    const product = await createProduct({ priceMinor: 2500, stock: 5 });

    const response = await checkoutPost(
      makeJsonRequest("/api/checkout", {
        cookie: cartCookieHeader([{ productId: product.id, quantity: 2 }]),
        body: {
          ...validCheckoutDetails(),
          // Everything below is attacker-supplied noise and must be ignored.
          totalMinor: 1,
          subtotalMinor: 1,
          shippingMinor: 0,
          price: "0.01",
          priceMinor: 1,
          status: "paid",
          paymentStatus: "paid",
          items: [{ productId: product.id, quantity: 99, priceMinor: 1 }],
          stockReserved: false,
        },
      }),
    );
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.redirectUrl).toMatch(/^http:\/\/localhost:3001\/mock-pay\/mps_[A-Za-z0-9_-]{20,}$/);
    expect(body.orderToken).toMatch(/^[A-Za-z0-9_-]{32,}$/);

    const [order] = await getDb()
      .select()
      .from(orders)
      .where(eq(orders.publicToken, body.orderToken));
    expect(order.subtotalMinor).toBe(5000);
    expect(order.shippingMinor).toBe(699);
    expect(order.totalMinor).toBe(5699);
    expect(order.status).toBe("pending_payment");
    expect(order.paymentStatus).toBe("pending");
    expect(order.stockReserved).toBe(true);
    expect(order.email).toBe("test.customer@example.com");
    expect(order.shippingAddress.country).toBe("US");
    expect(order.customerName).toBe("Test Customer");

    const items = await getDb()
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, order.id));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      productId: product.id,
      unitPriceMinor: 2500,
      quantity: 2,
      lineTotalMinor: 5000,
    });

    const [session] = await getDb()
      .select()
      .from(paymentSessions)
      .where(eq(paymentSessions.orderId, order.id));
    expect(session.amountMinor).toBe(5699);
    expect(session.currency).toBe("USD");
    expect(session.status).toBe("pending");
    expect(order.paymentSessionId).toBe(session.providerSessionId);

    // Reservation moved the product to 2 reserved while stock stays on hand.
    const [stockRow] = await getDb().select().from(products).where(eq(products.id, product.id));
    expect(stockRow.stock).toBe(5);
    expect(stockRow.reserved).toBe(2);

    const setCookie = response.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("shopkit_cart=");
    expect(setCookie).toContain("Max-Age=0");
  });

  it("grants free shipping once the server-side subtotal reaches the threshold", async () => {
    const product = await createProduct({ priceMinor: 7500, stock: 3 });
    const response = await checkoutPost(
      makeJsonRequest("/api/checkout", {
        cookie: cartCookieHeader([{ productId: product.id, quantity: 1 }]),
        body: validCheckoutDetails(),
      }),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    const [order] = await getDb()
      .select()
      .from(orders)
      .where(eq(orders.publicToken, body.orderToken));
    expect(order.subtotalMinor).toBe(7500);
    expect(order.shippingMinor).toBe(0);
    expect(order.totalMinor).toBe(7500);
  });

  it("refuses to check out when the cart exceeds available stock", async () => {
    const product = await createProduct({ priceMinor: 1000, stock: 1 });
    const response = await checkoutPost(
      makeJsonRequest("/api/checkout", {
        cookie: cartCookieHeader([{ productId: product.id, quantity: 2 }]),
        body: validCheckoutDetails(),
      }),
    );
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.code).toBe("CART_ISSUES");

    const [row] = await getDb()
      .select({ value: count() })
      .from(orders);
    expect(row.value).toBe(0);
  });

  it("rejects cross-origin checkout requests", async () => {
    const product = await createProduct({ priceMinor: 1000, stock: 3 });
    const response = await checkoutPost(
      makeJsonRequest("/api/checkout", {
        cookie: cartCookieHeader([{ productId: product.id, quantity: 1 }]),
        headers: { origin: "https://evil.example" },
        body: validCheckoutDetails(),
      }),
    );
    expect(response.status).toBe(403);
  });
});

describe("concurrent checkouts cannot oversell", () => {
  it("sells exactly the available units under contention", async () => {
    const product = await createProduct({ priceMinor: 1500, stock: 3 });

    const attempts = Array.from({ length: 8 }, (_, index) =>
      createCheckout({
        details: validCheckoutDetails({ email: `buyer${index}@example.com` }),
        items: [{ productId: product.id, quantity: 1 }],
      }),
    );
    const results = await Promise.allSettled(attempts);

    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter(
      (result): result is PromiseRejectedResult => result.status === "rejected",
    );
    expect(fulfilled).toHaveLength(3);
    expect(rejected).toHaveLength(5);
    for (const failure of rejected) {
      expect(failure.reason).toBeInstanceOf(CheckoutError);
      expect((failure.reason as CheckoutError).code).toBe("INSUFFICIENT_STOCK");
    }

    const [productAfter] = await getDb().select().from(products).where(eq(products.id, product.id));
    expect(productAfter.stock).toBe(3);
    expect(productAfter.reserved).toBe(3);
    expect(productAfter.stock - productAfter.reserved).toBe(0);

    const [orderCount] = await getDb()
      .select({ value: count() })
      .from(orders)
      .where(eq(orders.status, "pending_payment"));
    expect(orderCount.value).toBe(3);
  });

  it("never lets two buyers hold the same last unit", async () => {
    const product = await createProduct({ priceMinor: 4200, stock: 1 });
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, (_, index) =>
        createCheckout({
          details: validCheckoutDetails({ email: `last-unit-${index}@example.com` }),
          items: [{ productId: product.id, quantity: 1 }],
        }),
      ),
    );
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(5);

    const [row] = await getDb().select().from(products).where(eq(products.id, product.id));
    expect(row.stock).toBe(1);
    expect(row.reserved).toBe(1);
  });
});

describe("payment webhook reconciliation", () => {
  it("pays the order, decrements stock and clears the reservation", async () => {
    const product = await createProduct({ priceMinor: 2500, stock: 5 });
    const { order, session } = await createPendingOrder([
      { productId: product.id, quantity: 2 },
    ]);

    const event = buildWebhookEvent({
      type: "payment.succeeded",
      data: {
        sessionId: session.providerSessionId,
        amountMinor: order.totalMinor,
        currency: "USD",
      },
    });
    const response = await sendSignedWebhook(event);
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      received: true,
      outcome: "processed",
      detail: "order_paid",
      orderStatus: "paid",
    });

    const [productAfter] = await getDb().select().from(products).where(eq(products.id, product.id));
    expect(productAfter.stock).toBe(3);
    expect(productAfter.reserved).toBe(0);

    const paidOrder = await loadOrder(order.id);
    expect(paidOrder.status).toBe("paid");
    expect(paidOrder.paymentStatus).toBe("paid");
    expect(paidOrder.stockReserved).toBe(false);
    expect(paidOrder.paidAt).toBeInstanceOf(Date);

    const [paidSession] = await getDb()
      .select()
      .from(paymentSessions)
      .where(eq(paymentSessions.providerSessionId, session.providerSessionId));
    expect(paidSession.status).toBe("paid");
    expect(paidSession.completedAt).toBeInstanceOf(Date);

    const history = await getDb()
      .select()
      .from(orderStatusHistory)
      .where(eq(orderStatusHistory.orderId, order.id))
      .orderBy(orderStatusHistory.createdAt);
    expect(history.map((entry) => entry.toStatus)).toEqual(["pending_payment", "paid"]);
    expect(history[1].fromStatus).toBe("pending_payment");

    // Public order page lookup works by unguessable token only.
    const publicOrder = await getOrderByPublicToken(order.publicToken);
    expect(publicOrder?.order.id).toBe(order.id);
    expect(publicOrder?.items).toHaveLength(1);
  });

  it("treats a duplicate delivery as a no-op", async () => {
    const product = await createProduct({ priceMinor: 2500, stock: 5 });
    const { order, session } = await createPendingOrder([
      { productId: product.id, quantity: 2 },
    ]);
    const event = buildWebhookEvent({
      type: "payment.succeeded",
      data: {
        sessionId: session.providerSessionId,
        amountMinor: order.totalMinor,
        currency: "USD",
      },
    });
    const payload = { id: event.id, type: event.type, provider: "mock", createdAt: event.createdAt, data: event.data };

    const first = await sendSignedWebhook(payload);
    expect(first.status).toBe(200);
    expect((await first.json()).outcome).toBe("processed");

    const duplicate = await sendSignedWebhook(payload);
    const duplicateBody = await duplicate.json();
    expect(duplicate.status).toBe(200);
    expect(duplicateBody.outcome).toBe("duplicate");
    expect(duplicateBody.detail).toBe("duplicate_event");

    const [productAfter] = await getDb().select().from(products).where(eq(products.id, product.id));
    expect(productAfter.stock).toBe(3);
    expect(productAfter.reserved).toBe(0);

    const history = await getDb()
      .select()
      .from(orderStatusHistory)
      .where(eq(orderStatusHistory.orderId, order.id));
    expect(history).toHaveLength(2);

    const events = await getDb().select().from(webhookEvents);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ eventId: event.id, status: "processed", outcome: "order_paid" });

    // A brand-new event id for the already-paid session is acknowledged but ignored.
    const replay = buildWebhookEvent({
      type: "payment.succeeded",
      data: {
        sessionId: session.providerSessionId,
        amountMinor: order.totalMinor,
        currency: "USD",
      },
    });
    const replayResponse = await sendSignedWebhook({
      id: replay.id,
      type: replay.type,
      provider: replay.provider,
      createdAt: replay.createdAt,
      data: replay.data,
    });
    const replayBody = await replayResponse.json();
    expect(replayResponse.status).toBe(200);
    expect(replayBody.outcome).toBe("ignored");
    expect(replayBody.detail).toBe("session_already_paid");

    const [afterReplay] = await getDb().select().from(products).where(eq(products.id, product.id));
    expect(afterReplay.stock).toBe(3);
    expect((await loadOrder(order.id)).status).toBe("paid");
  });

  it("rejects missing, malformed, tampered and stale signatures with 401", async () => {
    const product = await createProduct({ priceMinor: 2500, stock: 5 });
    const { order, session } = await createPendingOrder([
      { productId: product.id, quantity: 2 },
    ]);
    const event = buildWebhookEvent({
      type: "payment.succeeded",
      data: {
        sessionId: session.providerSessionId,
        amountMinor: order.totalMinor,
        currency: "USD",
      },
    });

    const missing = await sendSignedWebhook(event, { signatureHeader: null });
    expect(missing.status).toBe(401);

    const malformed = await sendSignedWebhook(event, { signatureHeader: "t=abc,v1=zz" });
    expect(malformed.status).toBe(401);

    const wrongSecret = await sendSignedWebhook(event, { secret: "not-the-webhook-secret" });
    expect(wrongSecret.status).toBe(401);

    const stale = await sendSignedWebhook(event, {
      timestamp: Math.floor(Date.now() / 1000) - 3600,
    });
    expect(stale.status).toBe(401);

    const raw = JSON.stringify(event);
    const originalSignature = signWebhookBody(raw);
    const tampered = raw.replace(`"amountMinor":${order.totalMinor}`, '"amountMinor":1');
    const tamperedResponse = await sendSignedWebhook(event, {
      rawBodyOverride: tampered,
      signatureHeader: originalSignature,
    });
    expect(tamperedResponse.status).toBe(401);

    // Nothing changed in the database.
    const unchanged = await loadOrder(order.id);
    expect(unchanged.status).toBe("pending_payment");
    expect(unchanged.paymentStatus).toBe("pending");
    const [productAfter] = await getDb().select().from(products).where(eq(products.id, product.id));
    expect(productAfter.stock).toBe(5);
    expect(productAfter.reserved).toBe(2);
    expect(await getDb().select().from(webhookEvents)).toHaveLength(0);
  });

  it("acknowledges signed unknown events without touching the order", async () => {
    const product = await createProduct({ priceMinor: 2500, stock: 5 });
    const { order } = await createPendingOrder([{ productId: product.id, quantity: 1 }]);

    const response = await sendSignedWebhook({
      id: "evt_unknown_type_001",
      type: "payment.disputed",
      provider: "mock",
      createdAt: new Date().toISOString(),
      data: {},
    });
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ received: true, outcome: "ignored", detail: "unknown_event" });

    const unchanged = await loadOrder(order.id);
    expect(unchanged.status).toBe("pending_payment");
    expect(unchanged.paymentStatus).toBe("pending");
    const events = await getDb().select().from(webhookEvents);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ status: "ignored", outcome: "unknown_event" });
  });

  it("ignores signed events for sessions that do not exist", async () => {
    const response = await sendSignedWebhook({
      id: "evt_missing_session_001",
      type: "payment.succeeded",
      provider: "mock",
      createdAt: new Date().toISOString(),
      data: {
        sessionId: "mps_doesnotexist000000000000000000000000",
        amountMinor: 100,
        currency: "USD",
      },
    });
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.outcome).toBe("ignored");
    expect(body.detail).toBe("session_not_found");
  });

  it("ignores an amount mismatch and still accepts a later correct event", async () => {
    const product = await createProduct({ priceMinor: 2500, stock: 5 });
    const { order, session } = await createPendingOrder([
      { productId: product.id, quantity: 2 },
    ]);

    const wrongAmount = await sendSignedWebhook({
      id: "evt_wrong_amount_001",
      type: "payment.succeeded",
      provider: "mock",
      createdAt: new Date().toISOString(),
      data: {
        sessionId: session.providerSessionId,
        amountMinor: order.totalMinor - 100,
        currency: "USD",
      },
    });
    expect(wrongAmount.status).toBe(200);
    expect((await wrongAmount.json()).detail).toBe("amount_mismatch");

    let [productRow] = await getDb().select().from(products).where(eq(products.id, product.id));
    expect(productRow.stock).toBe(5);
    expect(productRow.reserved).toBe(2);
    expect((await loadOrder(order.id)).status).toBe("pending_payment");

    const currencyMismatch = await sendSignedWebhook({
      id: "evt_wrong_currency_001",
      type: "payment.succeeded",
      provider: "mock",
      createdAt: new Date().toISOString(),
      data: {
        sessionId: session.providerSessionId,
        amountMinor: order.totalMinor,
        currency: "EUR",
      },
    });
    expect((await currencyMismatch.json()).detail).toBe("currency_mismatch");

    const correct = await sendSignedWebhook({
      id: "evt_correct_amount_001",
      type: "payment.succeeded",
      provider: "mock",
      createdAt: new Date().toISOString(),
      data: {
        sessionId: session.providerSessionId,
        amountMinor: order.totalMinor,
        currency: "USD",
      },
    });
    expect((await correct.json()).outcome).toBe("processed");
    [productRow] = await getDb().select().from(products).where(eq(products.id, product.id));
    expect(productRow.stock).toBe(3);
    expect(productRow.reserved).toBe(0);
    expect((await loadOrder(order.id)).status).toBe("paid");
  });

  it("does not cancel a paid order when a stale failure event arrives late", async () => {
    const product = await createProduct({ priceMinor: 2500, stock: 5 });
    const { order, session } = await createPendingOrder([
      { productId: product.id, quantity: 2 },
    ]);
    const paid = await sendSignedWebhook({
      id: "evt_paid_first_001",
      type: "payment.succeeded",
      provider: "mock",
      createdAt: new Date().toISOString(),
      data: {
        sessionId: session.providerSessionId,
        amountMinor: order.totalMinor,
        currency: "USD",
      },
    });
    expect((await paid.json()).outcome).toBe("processed");

    const lateFailure = await sendSignedWebhook({
      id: "evt_late_failure_001",
      type: "payment.failed",
      provider: "mock",
      createdAt: new Date().toISOString(),
      data: {
        sessionId: session.providerSessionId,
        amountMinor: order.totalMinor,
        currency: "USD",
        failureCode: "card_declined",
        failureMessage: "The card was declined by the issuer (demo scenario).",
      },
    });
    const lateBody = await lateFailure.json();
    expect(lateFailure.status).toBe(200);
    expect(lateBody.outcome).toBe("ignored");
    expect(lateBody.detail).toBe("session_not_pending");

    const paidOrder = await loadOrder(order.id);
    expect(paidOrder.status).toBe("paid");
    expect(paidOrder.paymentStatus).toBe("paid");
    const [productRow] = await getDb().select().from(products).where(eq(products.id, product.id));
    expect(productRow.stock).toBe(3);
    expect(productRow.reserved).toBe(0);
  });

  it("releases reserved stock when a payment fails", async () => {
    const product = await createProduct({ priceMinor: 2500, stock: 5 });
    const { order, session } = await createPendingOrder([
      { productId: product.id, quantity: 2 },
    ]);

    const response = await sendSignedWebhook({
      id: "evt_failed_payment_001",
      type: "payment.failed",
      provider: "mock",
      createdAt: new Date().toISOString(),
      data: {
        sessionId: session.providerSessionId,
        amountMinor: order.totalMinor,
        currency: "USD",
        failureCode: "card_declined",
        failureMessage: "The card was declined by the issuer (demo scenario).",
      },
    });
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      outcome: "processed",
      detail: "order_cancelled:payment_failed",
      orderStatus: "cancelled",
    });

    const [productRow] = await getDb().select().from(products).where(eq(products.id, product.id));
    expect(productRow.stock).toBe(5);
    expect(productRow.reserved).toBe(0);

    const cancelled = await loadOrder(order.id);
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.paymentStatus).toBe("failed");
    expect(cancelled.cancelReason).toBe("payment_failed");
    expect(cancelled.stockReserved).toBe(false);
    expect(cancelled.cancelledAt).toBeInstanceOf(Date);

    const [sessionRow] = await getDb()
      .select()
      .from(paymentSessions)
      .where(eq(paymentSessions.providerSessionId, session.providerSessionId));
    expect(sessionRow.status).toBe("failed");
    expect(sessionRow.failureCode).toBe("card_declined");
    expect(sessionRow.failureMessage).toContain("declined");

    const history = await getDb()
      .select()
      .from(orderStatusHistory)
      .where(eq(orderStatusHistory.orderId, order.id))
      .orderBy(orderStatusHistory.createdAt);
    expect(history).toHaveLength(2);
    expect(history[1].toStatus).toBe("cancelled");
    expect(history[1].note).toContain("reserved stock released");
  });

  it("releases reserved stock when the shopper cancels on the mock page", async () => {
    const product = await createProduct({ priceMinor: 2500, stock: 4 });
    const { order, session } = await createPendingOrder([
      { productId: product.id, quantity: 3 },
    ]);

    const response = await sendSignedWebhook({
      id: "evt_cancelled_payment_001",
      type: "payment.cancelled",
      provider: "mock",
      createdAt: new Date().toISOString(),
      data: {
        sessionId: session.providerSessionId,
        amountMinor: order.totalMinor,
        currency: "USD",
      },
    });
    expect((await response.json()).outcome).toBe("processed");

    const cancelled = await loadOrder(order.id);
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.paymentStatus).toBe("cancelled");
    expect(cancelled.cancelReason).toBe("payment_cancelled");

    const [productRow] = await getDb().select().from(products).where(eq(products.id, product.id));
    expect(productRow.stock).toBe(4);
    expect(productRow.reserved).toBe(0);
  });

  it("rejects oversized webhook payloads", async () => {
    const rawBody = JSON.stringify({
      id: "evt_huge_001",
      type: "payment.succeeded",
      provider: "mock",
      createdAt: new Date().toISOString(),
      data: { sessionId: "mps_x", padding: "a".repeat(70 * 1024) },
    });
    const response = await sendSignedWebhook(null, { rawBodyOverride: rawBody });
    expect(response.status).toBe(413);
  });
});

describe("expiry sweep for abandoned checkouts", () => {
  it("cancels expired pending orders, releases reservations and leaves fresh ones alone", async () => {
    const product = await createProduct({ priceMinor: 2500, stock: 6 });
    const stale = await createPendingOrder([{ productId: product.id, quantity: 2 }]);
    const fresh = await createPendingOrder([{ productId: product.id, quantity: 1 }]);

    const past = new Date(Date.now() - 60_000);
    await getDb()
      .update(orders)
      .set({ paymentExpiresAt: past })
      .where(eq(orders.id, stale.order.id));
    await getDb()
      .update(paymentSessions)
      .set({ expiresAt: past })
      .where(eq(paymentSessions.orderId, stale.order.id));

    const swept = await expireStaleOrders();
    expect(swept).toBe(1);

    const staleOrder = await loadOrder(stale.order.id);
    expect(staleOrder.status).toBe("cancelled");
    expect(staleOrder.paymentStatus).toBe("expired");
    expect(staleOrder.cancelReason).toBe("payment_expired");
    expect(staleOrder.stockReserved).toBe(false);
    expect(staleOrder.cancelledAt).toBeInstanceOf(Date);

    const [staleSession] = await getDb()
      .select()
      .from(paymentSessions)
      .where(eq(paymentSessions.orderId, stale.order.id));
    expect(staleSession.status).toBe("expired");

    const freshOrder = await loadOrder(fresh.order.id);
    expect(freshOrder.status).toBe("pending_payment");
    expect(freshOrder.paymentStatus).toBe("pending");
    expect(freshOrder.stockReserved).toBe(true);

    const [productRow] = await getDb().select().from(products).where(eq(products.id, product.id));
    expect(productRow.stock).toBe(6);
    expect(productRow.reserved).toBe(1);

    const staleHistory = await getDb()
      .select()
      .from(orderStatusHistory)
      .where(
        and(eq(orderStatusHistory.orderId, stale.order.id), eq(orderStatusHistory.toStatus, "cancelled")),
      );
    expect(staleHistory).toHaveLength(1);
    expect(staleHistory[0].note).toContain("expired");

    expect(await expireStaleOrders()).toBe(0);
  });

  it("a late payment event after expiry is ignored", async () => {
    const product = await createProduct({ priceMinor: 2500, stock: 6 });
    const { order, session } = await createPendingOrder([
      { productId: product.id, quantity: 2 },
    ]);
    await getDb()
      .update(orders)
      .set({ paymentExpiresAt: new Date(Date.now() - 60_000) })
      .where(eq(orders.id, order.id));
    await expireStaleOrders();

    const response = await sendSignedWebhook({
      id: "evt_too_late_001",
      type: "payment.succeeded",
      provider: "mock",
      createdAt: new Date().toISOString(),
      data: {
        sessionId: session.providerSessionId,
        amountMinor: order.totalMinor,
        currency: "USD",
      },
    });
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.outcome).toBe("ignored");
    expect((await loadOrder(order.id)).status).toBe("cancelled");

    const [productRow] = await getDb().select().from(products).where(eq(products.id, product.id));
    expect(productRow.stock).toBe(6);
    expect(productRow.reserved).toBe(0);
  });
});
