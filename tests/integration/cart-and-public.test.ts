import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { GET as cartGet } from "@/app/api/cart/route";
import { POST as cartAddPost } from "@/app/api/cart/items/route";
import {
  DELETE as cartDelete,
  PATCH as cartPatch,
} from "@/app/api/cart/items/[productId]/route";
import { getDb } from "@/db";
import { orders, products } from "@/db/schema";
import { getOrderByPublicToken } from "@/lib/orders/queries";
import {
  cartCookieHeader,
  createPendingOrder,
  createProduct,
  makeJsonRequest,
  resetDatabase,
} from "../helpers";

beforeEach(async () => {
  await resetDatabase();
});

function productContext(productId: string) {
  return { params: Promise.resolve({ productId }) };
}

function firstCookiePair(response: Response): string {
  const header = response.headers.get("set-cookie") ?? "";
  return header.split(";")[0] ?? "";
}

function addRequest(productId: string, quantity: number, cookie?: string) {
  return cartAddPost(
    makeJsonRequest("/api/cart/items", {
      cookie,
      body: { productId, quantity },
    }),
  );
}

describe("cart API", () => {
  it("adds items, returns server-computed totals and persists an httpOnly cookie", async () => {
    const product = await createProduct({ priceMinor: 2500, stock: 5 });

    const first = await addRequest(product.id, 2);
    const firstBody = await first.json();
    expect(first.status).toBe(200);
    expect(firstBody.lines).toHaveLength(1);
    expect(firstBody.lines[0]).toMatchObject({
      productId: product.id,
      unitPriceMinor: 2500,
      quantity: 2,
      lineTotalMinor: 5000,
      available: 5,
      status: "ok",
    });
    expect(firstBody).toMatchObject({
      itemCount: 2,
      subtotalMinor: 5000,
      shippingMinor: 699,
      totalMinor: 5699,
      hasIssues: false,
      freeShippingRemainingMinor: 2500,
    });

    const setCookie = first.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("shopkit_cart=");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie.toLowerCase()).toContain("samesite=lax");
    expect(setCookie).toContain("Path=/");

    const cookie = firstCookiePair(first);
    const second = await addRequest(product.id, 1, cookie);
    const secondBody = await second.json();
    expect(second.status).toBe(200);
    expect(secondBody.lines[0].quantity).toBe(3);
    expect(secondBody).toMatchObject({
      itemCount: 3,
      subtotalMinor: 7500,
      shippingMinor: 0,
      totalMinor: 7500,
      freeShippingRemainingMinor: 0,
    });
    // Free shipping achieved: the cookie is no longer needed to carry totals.
    expect(secondBody.lines[0].unitPriceMinor).toBe(2500);
  });

  it("refuses add-to-cart requests beyond available stock or the per-line limit", async () => {
    const limitedStock = await createProduct({ priceMinor: 1000, stock: 2 });
    const cookie = cartCookieHeader([{ productId: limitedStock.id, quantity: 2 }]);
    const tooMany = await addRequest(limitedStock.id, 1, cookie);
    const tooManyBody = await tooMany.json();
    expect(tooMany.status).toBe(409);
    expect(tooManyBody.code).toBe("INSUFFICIENT_STOCK");
    expect(tooManyBody.available).toBe(2);

    const soldOut = await createProduct({ priceMinor: 1000, stock: 0 });
    const out = await addRequest(soldOut.id, 1);
    expect(out.status).toBe(409);
    expect((await out.json()).code).toBe("OUT_OF_STOCK");

    const mostlyReserved = await createProduct({ priceMinor: 1000, stock: 5, reserved: 4 });
    const reserved = await addRequest(mostlyReserved.id, 2);
    expect(reserved.status).toBe(409);
    const reservedBody = await reserved.json();
    expect(reservedBody.code).toBe("INSUFFICIENT_STOCK");
    expect(reservedBody.available).toBe(1);

    const archived = await createProduct({ priceMinor: 1000, stock: 5, active: false });
    const unavailable = await addRequest(archived.id, 1);
    expect(unavailable.status).toBe(404);
    expect((await unavailable.json()).code).toBe("PRODUCT_UNAVAILABLE");

    const plentiful = await createProduct({ priceMinor: 1000, stock: 20 });
    const maxed = cartCookieHeader([{ productId: plentiful.id, quantity: 10 }]);
    const overLimit = await addRequest(plentiful.id, 1, maxed);
    expect(overLimit.status).toBe(409);
    expect((await overLimit.json()).code).toBe("QUANTITY_LIMIT");

    const invalidQuantity = await addRequest(plentiful.id, 11);
    expect(invalidQuantity.status).toBe(400);
    expect((await invalidQuantity.json()).fieldErrors).toHaveProperty("quantity");

    const zeroQuantity = await addRequest(plentiful.id, 0);
    expect(zeroQuantity.status).toBe(400);

    const badId = await addRequest("not-a-uuid", 1);
    expect(badId.status).toBe(400);
  });

  it("updates quantities, removes lines and clears the cookie when empty", async () => {
    const productA = await createProduct({ priceMinor: 1000, stock: 6 });
    const productB = await createProduct({ priceMinor: 2000, stock: 6 });

    let cookie = cartCookieHeader([
      { productId: productA.id, quantity: 1 },
      { productId: productB.id, quantity: 2 },
    ]);

    const updated = await cartPatch(
      makeJsonRequest(`/api/cart/items/${productA.id}`, {
        method: "PATCH",
        cookie,
        body: { quantity: 4 },
      }),
      productContext(productA.id),
    );
    const updatedBody = await updated.json();
    expect(updated.status).toBe(200);
    expect(updatedBody.lines.find((line: { productId: string }) => line.productId === productA.id).quantity).toBe(4);
    expect(updatedBody.subtotalMinor).toBe(4000 + 4000);
    cookie = firstCookiePair(updated);

    const tooHigh = await cartPatch(
      makeJsonRequest(`/api/cart/items/${productB.id}`, {
        method: "PATCH",
        cookie,
        body: { quantity: 7 },
      }),
      productContext(productB.id),
    );
    expect(tooHigh.status).toBe(409);
    expect((await tooHigh.json()).code).toBe("INSUFFICIENT_STOCK");

    const zeroed = await cartPatch(
      makeJsonRequest(`/api/cart/items/${productA.id}`, {
        method: "PATCH",
        cookie,
        body: { quantity: 0 },
      }),
      productContext(productA.id),
    );
    const zeroedBody = await zeroed.json();
    expect(zeroed.status).toBe(200);
    expect(zeroedBody.lines.map((line: { productId: string }) => line.productId)).toEqual([
      productB.id,
    ]);
    cookie = firstCookiePair(zeroed);

    const notInCart = await cartPatch(
      makeJsonRequest(`/api/cart/items/${productA.id}`, {
        method: "PATCH",
        cookie,
        body: { quantity: 1 },
      }),
      productContext(productA.id),
    );
    expect(notInCart.status).toBe(404);
    expect((await notInCart.json()).code).toBe("NOT_IN_CART");

    const removed = await cartDelete(
      makeJsonRequest(`/api/cart/items/${productB.id}`, { method: "DELETE", cookie }),
      productContext(productB.id),
    );
    const removedBody = await removed.json();
    expect(removed.status).toBe(200);
    expect(removedBody.lines).toEqual([]);
    expect(removedBody.totalMinor).toBe(0);
    expect(removed.headers.get("set-cookie")).toContain("Max-Age=0");

    const invalidId = await cartDelete(
      makeJsonRequest("/api/cart/items/nope", { method: "DELETE", cookie }),
      productContext("nope"),
    );
    expect(invalidId.status).toBe(400);
  });

  it("recomputes prices from the database and flags unavailable lines", async () => {
    const product = await createProduct({ priceMinor: 2500, stock: 5 });
    const cookie = cartCookieHeader([{ productId: product.id, quantity: 2 }]);
    await getDb()
      .update(products)
      .set({ priceMinor: 3333 })
      .where(eq(products.id, product.id));

    const priced = await cartGet(makeJsonRequest("/api/cart", { cookie }));
    const pricedBody = await priced.json();
    expect(priced.status).toBe(200);
    expect(priced.headers.get("cache-control")).toBe("no-store");
    expect(pricedBody.lines[0]).toMatchObject({
      unitPriceMinor: 3333,
      lineTotalMinor: 6666,
    });

    const ghostId = "11111111-1111-4111-8111-111111111111";
    const withGhost = cartCookieHeader([
      { productId: product.id, quantity: 1 },
      { productId: ghostId, quantity: 3 },
    ]);
    const details = await (await cartGet(makeJsonRequest("/api/cart", { cookie: withGhost }))).json();
    expect(details.hasIssues).toBe(true);
    const ghostLine = details.lines.find((line: { productId: string }) => line.productId === ghostId);
    expect(ghostLine.status).toBe("unavailable");
    expect(ghostLine.lineTotalMinor).toBe(0);
    expect(details.subtotalMinor).toBe(3333);
    // The stale line still counts toward the displayed item count, not the subtotal.
    expect(details.itemCount).toBe(4);
  });

  it("rejects cross-origin cart mutations with 403", async () => {
    const product = await createProduct({ priceMinor: 1000, stock: 5 });
    const cookie = cartCookieHeader([{ productId: product.id, quantity: 1 }]);

    const add = await cartAddPost(
      makeJsonRequest("/api/cart/items", {
        cookie,
        headers: { origin: "https://evil.example" },
        body: { productId: product.id, quantity: 1 },
      }),
    );
    expect(add.status).toBe(403);

    const patch = await cartPatch(
      makeJsonRequest(`/api/cart/items/${product.id}`, {
        method: "PATCH",
        cookie,
        headers: { origin: "https://evil.example" },
        body: { quantity: 2 },
      }),
      productContext(product.id),
    );
    expect(patch.status).toBe(403);

    const remove = await cartDelete(
      makeJsonRequest(`/api/cart/items/${product.id}`, {
        method: "DELETE",
        cookie,
        headers: { origin: "https://evil.example" },
      }),
      productContext(product.id),
    );
    expect(remove.status).toBe(403);
  });
});

describe("public order access", () => {
  it("resolves an order only by its unguessable public token", async () => {
    const product = await createProduct({ priceMinor: 2500, stock: 5 });
    const { order } = await createPendingOrder([{ productId: product.id, quantity: 2 }]);

    expect(order.publicToken).toMatch(/^[A-Za-z0-9_-]{32,}$/);
    expect(order.publicToken).not.toBe(order.id);
    expect(order.publicToken).not.toBe(order.orderNumber);

    const found = await getOrderByPublicToken(order.publicToken);
    expect(found?.order.id).toBe(order.id);
    expect(found?.items).toHaveLength(1);
    expect(found?.items[0].quantity).toBe(2);
    expect(found?.history.map((entry) => entry.toStatus)).toEqual(["pending_payment"]);
    expect(found?.session?.orderId).toBe(order.id);

    expect(await getOrderByPublicToken(order.id)).toBeNull();
    expect(await getOrderByPublicToken(order.orderNumber)).toBeNull();
    expect(await getOrderByPublicToken("test.customer@example.com")).toBeNull();
    expect(await getOrderByPublicToken("A".repeat(32))).toBeNull();
    expect(await getOrderByPublicToken("short")).toBeNull();
    expect(await getOrderByPublicToken("")).toBeNull();
    expect(
      await getOrderByPublicToken(`${order.publicToken}x`),
    ).toBeNull();
    expect(
      await getOrderByPublicToken(order.publicToken.slice(0, -1)),
    ).toBeNull();
  });

  it("keeps the public token stable while the order is updated", async () => {
    const product = await createProduct({ priceMinor: 2500, stock: 5 });
    const { order } = await createPendingOrder([{ productId: product.id, quantity: 1 }]);
    await getDb()
      .update(orders)
      .set({ status: "cancelled", paymentStatus: "expired", cancelReason: "payment_expired" })
      .where(eq(orders.id, order.id));

    const found = await getOrderByPublicToken(order.publicToken);
    expect(found?.order.status).toBe("cancelled");
    expect(found?.order.paymentStatus).toBe("expired");
  });
});
