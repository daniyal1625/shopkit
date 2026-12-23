import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as mockPayPost } from "@/app/api/mock-pay/[sessionId]/route";
import { POST as webhookPost } from "@/app/api/webhooks/payments/route";
import { getDb } from "@/db";
import {
  orderStatusHistory,
  orders,
  paymentSessions,
  products,
  webhookEvents,
  type Order,
} from "@/db/schema";
import { getMockSessionWithOrder } from "@/lib/orders/queries";
import {
  MockPaymentProvider,
  resolveMockCard,
} from "@/lib/payments/mock-provider";
import {
  createPendingOrder,
  createProduct,
  makeJsonRequest,
  resetDatabase,
} from "../helpers";

const WEBHOOK_URL = "http://localhost:3001/api/webhooks/payments";

type CapturedCall = {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
};

let calls: CapturedCall[] = [];

function installFetchBridge() {
  vi.stubGlobal(
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const headers = new Headers(init?.headers);
      const body = typeof init?.body === "string" ? init.body : "";
      calls.push({
        url,
        method: init?.method ?? "GET",
        headers: Object.fromEntries(headers.entries()),
        body,
      });
      if (url !== WEBHOOK_URL) {
        throw new Error(`Unexpected fetch to ${url}`);
      }
      return webhookPost(new NextRequest(url, { method: "POST", headers, body }));
    },
  );
}

const validCardForm = {
  cardNumber: "4242 4242 4242 4242",
  expiry: "12/34",
  cvc: "123",
  nameOnCard: "Test Customer",
};

function payRequest(sessionId: string, body: Record<string, unknown>) {
  return mockPayPost(
    makeJsonRequest(`/api/mock-pay/${sessionId}`, { body }),
    { params: Promise.resolve({ sessionId }) },
  );
}

async function loadOrder(id: string): Promise<Order> {
  const [row] = await getDb().select().from(orders).where(eq(orders.id, id));
  return row;
}

async function productStock(productId: string) {
  const [row] = await getDb().select().from(products).where(eq(products.id, productId));
  return { stock: row.stock, reserved: row.reserved };
}

beforeEach(async () => {
  await resetDatabase();
  calls = [];
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("mock card catalogue", () => {
  it("maps the documented demo cards", () => {
    expect(resolveMockCard("4242 4242 4242 4242")).toMatchObject({ outcome: "succeed" });
    expect(resolveMockCard("4000-0000-0000-0002")).toMatchObject({ outcome: "decline" });
    expect(resolveMockCard("4000000000009995")).toMatchObject({ outcome: "insufficient_funds" });
    expect(resolveMockCard("4111111111111111")).toBeNull();
  });
});

describe("mock PSP payment page API", () => {
  it("approving with the demo success card pays the order through a signed webhook", async () => {
    const product = await createProduct({ priceMinor: 2500, stock: 5 });
    const { order, session } = await createPendingOrder([
      { productId: product.id, quantity: 2 },
    ]);
    installFetchBridge();

    const response = await payRequest(session.providerSessionId, {
      action: "pay",
      ...validCardForm,
    });
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body).toEqual({
      ok: true,
      redirectUrl: `http://localhost:3001/order/${order.publicToken}`,
    });

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(WEBHOOK_URL);
    expect(calls[0].method).toBe("POST");
    expect(calls[0].headers["x-shopkit-signature"]).toMatch(/^t=\d+,v1=[a-f0-9]{64}$/);
    expect(calls[0].headers["x-shopkit-event-id"]).toMatch(/^evt_[a-f0-9]+$/);

    const delivered = JSON.parse(calls[0].body);
    expect(delivered.type).toBe("payment.succeeded");
    expect(delivered.data.sessionId).toBe(session.providerSessionId);
    expect(delivered.data.amountMinor).toBe(order.totalMinor);
    expect(delivered.data.currency).toBe("USD");
    // Card fields never leave the mock page.
    expect(calls[0].body).not.toContain("4242");
    expect(calls[0].body).not.toContain("cardNumber");
    expect(calls[0].body).not.toContain("Test Customer");

    expect(await productStock(product.id)).toEqual({ stock: 3, reserved: 0 });
    const paidOrder = await loadOrder(order.id);
    expect(paidOrder.status).toBe("paid");
    expect(paidOrder.paymentStatus).toBe("paid");
    expect(paidOrder.stockReserved).toBe(false);
    expect(paidOrder.paidAt).toBeInstanceOf(Date);

    const [sessionRow] = await getDb()
      .select()
      .from(paymentSessions)
      .where(eq(paymentSessions.providerSessionId, session.providerSessionId));
    expect(sessionRow.status).toBe("paid");
    expect(sessionRow.completedAt).toBeInstanceOf(Date);

    expect(await getDb().select().from(webhookEvents)).toHaveLength(1);
    const history = await getDb()
      .select()
      .from(orderStatusHistory)
      .where(eq(orderStatusHistory.orderId, order.id));
    expect(history.map((entry) => entry.toStatus)).toEqual(["pending_payment", "paid"]);
  });

  it("overrides any client-supplied amount with the server-side session amount", async () => {
    const product = await createProduct({ priceMinor: 4000, stock: 3 });
    const { order, session } = await createPendingOrder([
      { productId: product.id, quantity: 1 },
    ]);
    installFetchBridge();

    const response = await payRequest(session.providerSessionId, {
      action: "pay",
      ...validCardForm,
      amountMinor: 1,
      totalMinor: 1,
      currency: "JPY",
      status: "paid",
    });
    expect(response.status).toBe(200);

    const delivered = JSON.parse(calls[0].body);
    expect(delivered.data.amountMinor).toBe(4000 + 699);
    expect(delivered.data.currency).toBe("USD");
    expect((await loadOrder(order.id)).totalMinor).toBe(4699);
    expect(await productStock(product.id)).toEqual({ stock: 2, reserved: 0 });
  });

  it("declining card cancels the order and releases reserved stock", async () => {
    const product = await createProduct({ priceMinor: 2500, stock: 5 });
    const { order, session } = await createPendingOrder([
      { productId: product.id, quantity: 2 },
    ]);
    installFetchBridge();

    const response = await payRequest(session.providerSessionId, {
      action: "pay",
      ...validCardForm,
      cardNumber: "4000 0000 0000 0002",
    });
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.redirectUrl).toBe(`http://localhost:3001/order/${order.publicToken}`);

    const delivered = JSON.parse(calls[0].body);
    expect(delivered.type).toBe("payment.failed");
    expect(delivered.data.failureCode).toBe("card_declined");

    const cancelled = await loadOrder(order.id);
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.paymentStatus).toBe("failed");
    expect(cancelled.cancelReason).toBe("payment_failed");
    expect(await productStock(product.id)).toEqual({ stock: 5, reserved: 0 });

    const [sessionRow] = await getDb()
      .select()
      .from(paymentSessions)
      .where(eq(paymentSessions.providerSessionId, session.providerSessionId));
    expect(sessionRow.status).toBe("failed");
    expect(sessionRow.failureCode).toBe("card_declined");
    expect(sessionRow.failureMessage).toContain("declined");
  });

  it("insufficient-funds card records its failure details", async () => {
    const product = await createProduct({ priceMinor: 2500, stock: 5 });
    const { order, session } = await createPendingOrder([
      { productId: product.id, quantity: 1 },
    ]);
    installFetchBridge();

    const response = await payRequest(session.providerSessionId, {
      action: "pay",
      ...validCardForm,
      cardNumber: "4000000000009995",
    });
    expect(response.status).toBe(200);

    const [sessionRow] = await getDb()
      .select()
      .from(paymentSessions)
      .where(eq(paymentSessions.providerSessionId, session.providerSessionId));
    expect(sessionRow.status).toBe("failed");
    expect(sessionRow.failureCode).toBe("insufficient_funds");
    expect(sessionRow.failureMessage).toContain("insufficient funds");
    expect((await loadOrder(order.id)).cancelReason).toBe("payment_failed");
    expect(await productStock(product.id)).toEqual({ stock: 5, reserved: 0 });
  });

  it("rejects unknown card numbers with 422 and delivers no webhook", async () => {
    const product = await createProduct({ priceMinor: 2500, stock: 5 });
    const { order, session } = await createPendingOrder([
      { productId: product.id, quantity: 2 },
    ]);
    installFetchBridge();

    const response = await payRequest(session.providerSessionId, {
      action: "pay",
      ...validCardForm,
      cardNumber: "4111111111111111",
    });
    const body = await response.json();
    expect(response.status).toBe(422);
    expect(body.code).toBe("UNKNOWN_TEST_CARD");
    expect(calls).toHaveLength(0);
    expect((await loadOrder(order.id)).status).toBe("pending_payment");
    expect(await productStock(product.id)).toEqual({ stock: 5, reserved: 2 });
  });

  it("rejects malformed card form input with field errors", async () => {
    const product = await createProduct({ priceMinor: 2500, stock: 5 });
    const { session } = await createPendingOrder([{ productId: product.id, quantity: 1 }]);
    installFetchBridge();

    const response = await payRequest(session.providerSessionId, {
      action: "pay",
      cardNumber: "123",
      expiry: "13/40",
      cvc: "x",
      nameOnCard: "",
    });
    const body = await response.json();
    expect(response.status).toBe(400);
    expect(body.fieldErrors).toHaveProperty("cardNumber");
    expect(body.fieldErrors).toHaveProperty("expiry");
    expect(body.fieldErrors).toHaveProperty("cvc");
    expect(body.fieldErrors).toHaveProperty("nameOnCard");
    expect(calls).toHaveLength(0);
  });

  it("cancel action cancels the order and releases reserved stock", async () => {
    const product = await createProduct({ priceMinor: 2500, stock: 5 });
    const { order, session } = await createPendingOrder([
      { productId: product.id, quantity: 2 },
    ]);
    installFetchBridge();

    const response = await payRequest(session.providerSessionId, { action: "cancel" });
    expect(response.status).toBe(200);
    expect(JSON.parse(calls[0].body).type).toBe("payment.cancelled");

    const cancelled = await loadOrder(order.id);
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.paymentStatus).toBe("cancelled");
    expect(cancelled.cancelReason).toBe("payment_cancelled");
    expect(await productStock(product.id)).toEqual({ stock: 5, reserved: 0 });
  });

  it("expire action expires the order and releases reserved stock", async () => {
    const product = await createProduct({ priceMinor: 2500, stock: 5 });
    const { order, session } = await createPendingOrder([
      { productId: product.id, quantity: 2 },
    ]);
    installFetchBridge();

    const response = await payRequest(session.providerSessionId, { action: "expire" });
    expect(response.status).toBe(200);
    expect(JSON.parse(calls[0].body).type).toBe("payment.expired");

    const expired = await loadOrder(order.id);
    expect(expired.status).toBe("cancelled");
    expect(expired.paymentStatus).toBe("expired");
    expect(expired.cancelReason).toBe("payment_expired");
    expect(await productStock(product.id)).toEqual({ stock: 5, reserved: 0 });
  });

  it("paying an already completed session is a no-op", async () => {
    const product = await createProduct({ priceMinor: 2500, stock: 5 });
    const { order, session } = await createPendingOrder([
      { productId: product.id, quantity: 1 },
    ]);
    installFetchBridge();

    const first = await payRequest(session.providerSessionId, {
      action: "pay",
      ...validCardForm,
    });
    expect(first.status).toBe(200);
    expect(calls).toHaveLength(1);

    calls = [];
    const second = await payRequest(session.providerSessionId, {
      action: "pay",
      ...validCardForm,
      cardNumber: "4000000000000002",
    });
    const secondBody = await second.json();
    expect(second.status).toBe(200);
    expect(secondBody.ok).toBe(true);
    expect(calls).toHaveLength(0);

    expect((await loadOrder(order.id)).status).toBe("paid");
    expect(await productStock(product.id)).toEqual({ stock: 4, reserved: 0 });
    const history = await getDb()
      .select()
      .from(orderStatusHistory)
      .where(eq(orderStatusHistory.orderId, order.id));
    expect(history).toHaveLength(2);
  });

  it("refuses to pay once the session has expired", async () => {
    const product = await createProduct({ priceMinor: 2500, stock: 5 });
    const { order, session } = await createPendingOrder([
      { productId: product.id, quantity: 2 },
    ]);
    const past = new Date(Date.now() - 60_000);
    await getDb()
      .update(paymentSessions)
      .set({ expiresAt: past })
      .where(eq(paymentSessions.orderId, order.id));
    installFetchBridge();

    const response = await payRequest(session.providerSessionId, {
      action: "pay",
      ...validCardForm,
    });
    expect(response.status).toBe(200);
    expect(JSON.parse(calls[0].body).type).toBe("payment.expired");

    const expired = await loadOrder(order.id);
    expect(expired.status).toBe("cancelled");
    expect(expired.paymentStatus).toBe("expired");
    expect(await productStock(product.id)).toEqual({ stock: 5, reserved: 0 });
  });

  it("returns 404 for unknown sessions and 403 for cross-origin posts", async () => {
    installFetchBridge();
    const missing = await payRequest("mps_doesnotexist000000000000000000000000", {
      action: "pay",
      ...validCardForm,
    });
    expect(missing.status).toBe(404);
    expect((await missing.json()).code).toBe("SESSION_NOT_FOUND");

    const product = await createProduct({ priceMinor: 2500, stock: 5 });
    const { session } = await createPendingOrder([{ productId: product.id, quantity: 1 }]);
    const crossOrigin = await mockPayPost(
      makeJsonRequest(`/api/mock-pay/${session.providerSessionId}`, {
        headers: { origin: "https://evil.example" },
        body: { action: "pay", ...validCardForm },
      }),
      { params: Promise.resolve({ sessionId: session.providerSessionId }) },
    );
    expect(crossOrigin.status).toBe(403);
    expect(calls).toHaveLength(0);
  });

  it("looks up mock sessions only by their unguessable provider session id", async () => {
    const product = await createProduct({ priceMinor: 2500, stock: 5 });
    const { order, session } = await createPendingOrder([
      { productId: product.id, quantity: 1 },
    ]);
    const found = await getMockSessionWithOrder(session.providerSessionId);
    expect(found?.order.id).toBe(order.id);
    expect(found?.order.publicToken).toBe(order.publicToken);
    expect(await getMockSessionWithOrder("mps_wrong")).toBeNull();
    expect(await getMockSessionWithOrder(order.id)).toBeNull();
  });
});

describe("MockPaymentProvider.refund", () => {
  it("returns a deterministic provider refund id per idempotency key", async () => {
    const provider = new MockPaymentProvider();
    const input = {
      orderId: "order-1",
      orderNumber: "SK-TEST0001",
      amountMinor: 4800,
      currency: "USD",
      idempotencyKey: "refund:order-1:4800:USD",
    };
    const first = await provider.refund(input);
    const second = await provider.refund(input);
    const third = await provider.refund({ ...input, idempotencyKey: "refund:order-2:4800:USD" });

    expect(first).toMatchObject({
      provider: "mock",
      status: "succeeded",
      amountMinor: 4800,
      currency: "USD",
    });
    expect(first.refundId).toMatch(/^mrf_[a-f0-9]{20}$/);
    expect(first.refundId).toBe(second.refundId);
    expect(first.refundId).not.toBe(third.refundId);
    await expect(provider.refund({ ...input, amountMinor: 0 })).rejects.toMatchObject({
      code: "INVALID_REFUND_AMOUNT",
    });
  });
});
