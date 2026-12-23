import { rm } from "node:fs/promises";
import path from "node:path";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { POST as loginPost } from "@/app/api/admin/login/route";
import { POST as logoutPost } from "@/app/api/admin/logout/route";
import { POST as transitionPost } from "@/app/api/admin/orders/[id]/transition/route";
import { POST as productCreatePost } from "@/app/api/admin/products/route";
import { DELETE as productDelete, PATCH as productPatch } from "@/app/api/admin/products/[id]/route";
import { POST as stockAdjustPost } from "@/app/api/admin/products/[id]/stock/route";
import { POST as uploadPost } from "@/app/api/admin/uploads/route";
import { POST as webhookPost } from "@/app/api/webhooks/payments/route";
import { GET as uploadGet } from "@/app/uploads/[key]/route";
import { getDb } from "@/db";
import {
  adminSessions,
  orderStatusHistory,
  orders,
  products,
  stockAdjustments,
  type Order,
} from "@/db/schema";
import { getAdminFromRequest } from "@/lib/auth/guard";
import { ADMIN_SESSION_COOKIE, validateAdminSessionCookie } from "@/lib/auth/session";
import { applyAdminOrderAction } from "@/lib/orders/admin";
import { MockPaymentProvider } from "@/lib/payments/mock-provider";
import type {
  PaymentProvider,
  RefundInput,
  RefundResult,
} from "@/lib/payments/types";
import {
  adminCookieHeader,
  buildWebhookEvent,
  createAdminUser,
  createCategory,
  createPendingOrder,
  createProduct,
  makeJsonRequest,
  makeMultipartRequest,
  resetDatabase,
  signWebhookBody,
} from "../helpers";

const TEST_UPLOAD_DIR = "./data/test-uploads";

const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await rm(path.resolve(process.cwd(), TEST_UPLOAD_DIR), { recursive: true, force: true });
});

function productPath(id: string) {
  return `/api/admin/products/${id}`;
}

function stockPath(id: string) {
  return `/api/admin/products/${id}/stock`;
}

function transitionPath(id: string) {
  return `/api/admin/orders/${id}/transition`;
}

const idContext = (id: string) => ({ params: Promise.resolve({ id }) });

function validProductBody(categoryId: string, overrides: Record<string, unknown> = {}) {
  return {
    name: "Walnut Desk Tray",
    slug: "walnut-desk-tray",
    sku: "SK-WT-01",
    description: "A hand-finished walnut tray for keys and pens.",
    price: "42.50",
    categoryId,
    imageUrl: "",
    active: true,
    featured: false,
    stock: 7,
    ...overrides,
  };
}

async function payPendingOrder(order: Order, providerSessionId: string) {
  const raw = JSON.stringify(
    buildWebhookEvent({
      type: "payment.succeeded",
      data: {
        sessionId: providerSessionId,
        amountMinor: order.totalMinor,
        currency: "USD",
      },
    }),
  );
  const response = await webhookPost(
    makeJsonRequest("/api/webhooks/payments", {
      rawBody: raw,
      headers: { "x-shopkit-signature": signWebhookBody(raw) },
    }),
  );
  expect(response.status).toBe(200);
  expect((await response.json()).outcome).toBe("processed");
}

async function loadOrder(id: string): Promise<Order> {
  const [row] = await getDb().select().from(orders).where(eq(orders.id, id));
  return row;
}

async function stockOf(productId: string) {
  const [row] = await getDb().select().from(products).where(eq(products.id, productId));
  return { stock: row.stock, reserved: row.reserved };
}

function extractCookiePair(response: Response): string {
  const header = response.headers.get("set-cookie") ?? "";
  return header.split(";")[0] ?? "";
}

describe("admin authentication", () => {
  it("logs in with valid credentials, sets an httpOnly cookie and sanitises next paths", async () => {
    const admin = await createAdminUser({
      email: "editor@example.com",
      password: "demo-password-123",
    });

    const response = await loginPost(
      makeJsonRequest("/api/admin/login", {
        body: { email: "  EDITOR@example.com ", password: "demo-password-123", next: "/admin/orders" },
      }),
    );
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body).toEqual({ ok: true, redirect: "/admin/orders" });

    const setCookie = response.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain(`${ADMIN_SESSION_COOKIE}=`);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie.toLowerCase()).toContain("samesite=lax");
    expect(setCookie).toContain("Path=/");

    const pair = extractCookiePair(response);
    const request = makeJsonRequest("/api/admin/products", { cookie: pair });
    const sessionAdmin = await getAdminFromRequest(request);
    expect(sessionAdmin?.id).toBe(admin.adminId);

    const offsite = await loginPost(
      makeJsonRequest("/api/admin/login", {
        body: { email: admin.email, password: admin.password, next: "https://evil.example/phish" },
      }),
    );
    expect((await offsite.json()).redirect).toBe("/admin");

    const protocolRelative = await loginPost(
      makeJsonRequest("/api/admin/login", {
        body: { email: admin.email, password: admin.password, next: "//evil.example" },
      }),
    );
    expect((await protocolRelative.json()).redirect).toBe("/admin");

    const nonAdminPath = await loginPost(
      makeJsonRequest("/api/admin/login", {
        body: { email: admin.email, password: admin.password, next: "/checkout" },
      }),
    );
    expect((await nonAdminPath.json()).redirect).toBe("/admin");
  });

  it("gives identical generic 401s for wrong passwords and unknown emails", async () => {
    const admin = await createAdminUser({ email: "editor@example.com", password: "demo-password-123" });

    const wrongPassword = await loginPost(
      makeJsonRequest("/api/admin/login", {
        body: { email: admin.email, password: "not-the-password" },
      }),
    );
    expect(wrongPassword.status).toBe(401);
    const wrongBody = await wrongPassword.json();
    expect(wrongBody.error).toBe("Invalid email or password.");

    const unknownEmail = await loginPost(
      makeJsonRequest("/api/admin/login", {
        body: { email: "nobody@example.com", password: "demo-password-123" },
      }),
    );
    expect(unknownEmail.status).toBe(401);
    expect(await unknownEmail.json()).toEqual(wrongBody);
    expect(wrongPassword.headers.get("set-cookie")).toBeNull();
  });

  it("validates the login body and refuses cross-origin login attempts", async () => {
    const invalid = await loginPost(
      makeJsonRequest("/api/admin/login", { body: { email: "not-an-email", password: "" } }),
    );
    expect(invalid.status).toBe(400);
    expect((await invalid.json()).fieldErrors).toHaveProperty("email");

    const admin = await createAdminUser({ email: "editor@example.com" });
    const crossOrigin = await loginPost(
      makeJsonRequest("/api/admin/login", {
        headers: { origin: "https://evil.example" },
        body: { email: admin.email, password: admin.password },
      }),
    );
    expect(crossOrigin.status).toBe(403);
  });

  it("rate limits repeated failed logins per account", async () => {
    const admin = await createAdminUser({ email: "editor@example.com", password: "demo-password-123" });
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const response = await loginPost(
        makeJsonRequest("/api/admin/login", {
          body: { email: admin.email, password: `wrong-${attempt}` },
        }),
      );
      expect(response.status).toBe(401);
    }
    const limited = await loginPost(
      makeJsonRequest("/api/admin/login", {
        body: { email: admin.email, password: admin.password },
      }),
    );
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("refuses login for non-admin roles and treats their cookies as unauthenticated", async () => {
    const staff = await createAdminUser({
      email: "staff@example.com",
      password: "demo-password-123",
      role: "staff",
    });
    const login = await loginPost(
      makeJsonRequest("/api/admin/login", {
        body: { email: staff.email, password: staff.password },
      }),
    );
    expect(login.status).toBe(403);
    expect(login.headers.get("set-cookie")).toBeNull();

    const category = await createCategory();
    const viaStaffCookie = await productCreatePost(
      makeJsonRequest("/api/admin/products", {
        cookie: adminCookieHeader(staff.cookieValue),
        body: validProductBody(category.id),
      }),
    );
    expect(viaStaffCookie.status).toBe(401);
  });

  it("rejects anonymous, forged and expired admin sessions with 401", async () => {
    const category = await createCategory();
    const body = validProductBody(category.id);

    const anonymous = await productCreatePost(
      makeJsonRequest("/api/admin/products", { body }),
    );
    expect(anonymous.status).toBe(401);

    const forged = await productCreatePost(
      makeJsonRequest("/api/admin/products", {
        cookie: `${ADMIN_SESSION_COOKIE}=forged-token-0000000000000000000000000000.${"0".repeat(64)}`,
        body,
      }),
    );
    expect(forged.status).toBe(401);

    const tampered = await productCreatePost(
      makeJsonRequest("/api/admin/products", {
        cookie: `${ADMIN_SESSION_COOKIE}=not-even-a-token`,
        body,
      }),
    );
    expect(tampered.status).toBe(401);

    const admin = await createAdminUser();
    await getDb()
      .update(adminSessions)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(adminSessions.adminUserId, admin.adminId));
    const expired = await productCreatePost(
      makeJsonRequest("/api/admin/products", {
        cookie: adminCookieHeader(admin.cookieValue),
        body,
      }),
    );
    expect(expired.status).toBe(401);
  });

  it("guards every admin mutation route and blocks cross-origin writes", async () => {
    const admin = await createAdminUser();
    const category = await createCategory();
    const product = await createProduct({ categoryId: category.id });
    const { order, session } = await createPendingOrder([
      { productId: product.id, quantity: 1 },
    ]);

    const id = order.id;
    const anonymousCalls: [string, Promise<Response>][] = [
      [
        "product create",
        productCreatePost(makeJsonRequest("/api/admin/products", { body: validProductBody(category.id) })),
      ],
      [
        "product patch",
        productPatch(
          makeJsonRequest(productPath(product.id), { method: "PATCH", body: validProductBody(category.id) }),
          idContext(product.id),
        ),
      ],
      [
        "product delete",
        productDelete(makeJsonRequest(productPath(product.id), { method: "DELETE" }), idContext(product.id)),
      ],
      [
        "stock adjust",
        stockAdjustPost(
          makeJsonRequest(stockPath(product.id), { body: { delta: 2, reason: "Restock" } }),
          idContext(product.id),
        ),
      ],
      [
        "order transition",
        transitionPost(
          makeJsonRequest(transitionPath(id), { body: { action: "cancel" } }),
          idContext(id),
        ),
      ],
    ];

    for (const [label, promise] of anonymousCalls) {
      const response = await promise;
      expect(response.status, label).toBe(401);
    }

    const form = new FormData();
    form.append("file", new File([PNG_BYTES], "anon.png", { type: "image/png" }));
    const anonymousUpload = await uploadPost(makeMultipartRequest("/api/admin/uploads", form));
    expect(anonymousUpload.status).toBe(401);

    const crossOrigin = await productCreatePost(
      makeJsonRequest("/api/admin/products", {
        cookie: adminCookieHeader(admin.cookieValue),
        headers: { origin: "https://evil.example" },
        body: validProductBody(category.id),
      }),
    );
    expect(crossOrigin.status).toBe(403);

    const crossOriginTransition = await transitionPost(
      makeJsonRequest(transitionPath(id), {
        cookie: adminCookieHeader(admin.cookieValue),
        headers: { origin: "https://evil.example" },
        body: { action: "cancel" },
      }),
      idContext(id),
    );
    expect(crossOriginTransition.status).toBe(403);

    // Nothing was created or mutated by rejected calls.
    expect(await getDb().select().from(products)).toHaveLength(1);
    expect((await loadOrder(order.id)).status).toBe("pending_payment");
    expect(session.providerSessionId).toBeTruthy();
  });

  it("destroys the server-side session on logout", async () => {
    const admin = await createAdminUser();
    const cookie = adminCookieHeader(admin.cookieValue);

    const logout = await logoutPost(makeJsonRequest("/api/admin/logout", { cookie }));
    expect(logout.status).toBe(200);
    expect(await logout.json()).toEqual({ ok: true });
    expect(logout.headers.get("set-cookie")).toContain("Max-Age=0");

    expect(await validateAdminSessionCookie(admin.cookieValue)).toBeNull();
    const category = await createCategory();
    const afterLogout = await productCreatePost(
      makeJsonRequest("/api/admin/products", {
        cookie,
        body: validProductBody(category.id),
      }),
    );
    expect(afterLogout.status).toBe(401);

    const sessions = await getDb().select().from(adminSessions);
    expect(sessions).toHaveLength(0);
  });
});

describe("admin product management", () => {
  async function setupAdmin() {
    const admin = await createAdminUser();
    const category = await createCategory();
    return { cookie: adminCookieHeader(admin.cookieValue), category };
  }

  it("creates a product with initial stock and records the stock movement", async () => {
    const { cookie, category } = await setupAdmin();
    const response = await productCreatePost(
      makeJsonRequest("/api/admin/products", {
        cookie,
        body: validProductBody(category.id, { featured: true, stock: 7 }),
      }),
    );
    const body = await response.json();
    expect(response.status).toBe(201);
    expect(body.product).toMatchObject({
      name: "Walnut Desk Tray",
      slug: "walnut-desk-tray",
      sku: "SK-WT-01",
      priceMinor: 4250,
      stock: 7,
      reserved: 0,
      active: true,
      featured: true,
      categoryId: category.id,
    });

    const adjustments = await getDb().select().from(stockAdjustments);
    expect(adjustments).toHaveLength(1);
    expect(adjustments[0]).toMatchObject({
      productId: body.product.id,
      delta: 7,
      reason: "Initial stock",
    });
  });

  it("rejects invalid products, duplicate slug/SKU and off-site image URLs", async () => {
    const { cookie, category } = await setupAdmin();

    const zeroPrice = await productCreatePost(
      makeJsonRequest("/api/admin/products", {
        cookie,
        body: validProductBody(category.id, { price: "0" }),
      }),
    );
    expect(zeroPrice.status).toBe(400);
    expect((await zeroPrice.json()).fieldErrors).toHaveProperty("price");

    const externalImage = await productCreatePost(
      makeJsonRequest("/api/admin/products", {
        cookie,
        body: validProductBody(category.id, { imageUrl: "https://evil.example/tracker.png" }),
      }),
    );
    expect(externalImage.status).toBe(400);
    expect((await externalImage.json()).fieldErrors).toHaveProperty("imageUrl");

    const negativeStock = await productCreatePost(
      makeJsonRequest("/api/admin/products", {
        cookie,
        body: validProductBody(category.id, { stock: -1 }),
      }),
    );
    expect(negativeStock.status).toBe(400);

    const created = await productCreatePost(
      makeJsonRequest("/api/admin/products", { cookie, body: validProductBody(category.id) }),
    );
    expect(created.status).toBe(201);

    const duplicateSlug = await productCreatePost(
      makeJsonRequest("/api/admin/products", {
        cookie,
        body: validProductBody(category.id, { sku: "SK-WT-99" }),
      }),
    );
    expect(duplicateSlug.status).toBe(409);
    expect((await duplicateSlug.json()).code).toBe("DUPLICATE_PRODUCT");

    const duplicateSku = await productCreatePost(
      makeJsonRequest("/api/admin/products", {
        cookie,
        body: validProductBody(category.id, { slug: "walnut-desk-tray-two" }),
      }),
    );
    expect(duplicateSku.status).toBe(409);

    const missingCategory = await productCreatePost(
      makeJsonRequest("/api/admin/products", {
        cookie,
        body: validProductBody("00000000-0000-4000-8000-000000000000", {
          slug: "orphan-product",
          sku: "SK-OR-01",
        }),
      }),
    );
    expect(missingCategory.status).toBe(400);
    expect((await missingCategory.json()).code).toBe("INVALID_CATEGORY");
  });

  it("updates product fields and pricing without letting clients touch stock", async () => {
    const { cookie, category } = await setupAdmin();
    const product = await createProduct({ categoryId: category.id, priceMinor: 2500, stock: 5 });

    const response = await productPatch(
      makeJsonRequest(productPath(product.id), {
        method: "PATCH",
        cookie,
        body: {
          name: "Updated Name",
          slug: product.slug,
          sku: product.sku,
          description: "An updated description that is long enough.",
          price: "55.00",
          categoryId: category.id,
          imageUrl: "",
          active: false,
          featured: true,
          stock: 999,
        },
      }),
      idContext(product.id),
    );
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.product).toMatchObject({
      name: "Updated Name",
      priceMinor: 5500,
      active: false,
      featured: true,
      stock: 5,
    });
  });

  it("adjusts stock with an audit log and refuses to go below zero or reserved", async () => {
    const { cookie, category } = await setupAdmin();
    const product = await createProduct({ categoryId: category.id, stock: 7 });

    const add = await stockAdjustPost(
      makeJsonRequest(stockPath(product.id), {
        cookie,
        body: { delta: 5, reason: "Restock delivery" },
      }),
      idContext(product.id),
    );
    expect(add.status).toBe(200);
    expect((await add.json()).product.stock).toBe(12);

    const remove = await stockAdjustPost(
      makeJsonRequest(stockPath(product.id), {
        cookie,
        body: { delta: -4, reason: "Damaged in transit" },
      }),
      idContext(product.id),
    );
    expect(remove.status).toBe(200);
    expect((await remove.json()).product.stock).toBe(8);

    const adjustments = await getDb()
      .select()
      .from(stockAdjustments)
      .where(eq(stockAdjustments.productId, product.id));
    expect(
      Object.fromEntries(adjustments.map((row) => [row.reason, row.delta])),
    ).toEqual({
      "Restock delivery": 5,
      "Damaged in transit": -4,
    });

    const negative = await stockAdjustPost(
      makeJsonRequest(stockPath(product.id), {
        cookie,
        body: { delta: -50, reason: "Inventory count" },
      }),
      idContext(product.id),
    );
    expect(negative.status).toBe(409);
    const negativeBody = await negative.json();
    expect(negativeBody.code).toBe("NEGATIVE_STOCK");

    const zero = await stockAdjustPost(
      makeJsonRequest(stockPath(product.id), {
        cookie,
        body: { delta: 0, reason: "No-op" },
      }),
      idContext(product.id),
    );
    expect(zero.status).toBe(400);

    const reservedProduct = await createProduct({
      categoryId: category.id,
      stock: 3,
      reserved: 2,
    });
    const belowReserved = await stockAdjustPost(
      makeJsonRequest(stockPath(reservedProduct.id), {
        cookie,
        body: { delta: -2, reason: "Shrinkage" },
      }),
      idContext(reservedProduct.id),
    );
    expect(belowReserved.status).toBe(409);
    expect((await belowReserved.json()).code).toBe("BELOW_RESERVED");
    expect(await stockOf(reservedProduct.id)).toEqual({ stock: 3, reserved: 2 });
  });

  it("deletes unreferenced products but archives products with order history", async () => {
    const { cookie, category } = await setupAdmin();
    const unused = await createProduct({ categoryId: category.id });
    const sold = await createProduct({ categoryId: category.id, stock: 5 });
    await createPendingOrder([{ productId: sold.id, quantity: 1 }]);

    const deleted = await productDelete(
      makeJsonRequest(productPath(unused.id), { method: "DELETE", cookie }),
      idContext(unused.id),
    );
    const deletedBody = await deleted.json();
    expect(deleted.status).toBe(200);
    expect(deletedBody).toMatchObject({ ok: true, mode: "deleted" });
    expect(
      await getDb().select().from(products).where(eq(products.id, unused.id)),
    ).toHaveLength(0);

    const archived = await productDelete(
      makeJsonRequest(productPath(sold.id), { method: "DELETE", cookie }),
      idContext(sold.id),
    );
    const archivedBody = await archived.json();
    expect(archived.status).toBe(200);
    expect(archivedBody).toMatchObject({ ok: true, mode: "archived" });
    const [soldRow] = await getDb().select().from(products).where(eq(products.id, sold.id));
    expect(soldRow).toBeDefined();
    expect(soldRow.active).toBe(false);
  });

  it("returns 404 for unknown products and invalid ids", async () => {
    const { cookie, category } = await setupAdmin();
    const missingId = "00000000-0000-4000-8000-000000000000";
    const patch = await productPatch(
      makeJsonRequest(productPath(missingId), {
        method: "PATCH",
        cookie,
        body: validProductBody(category.id),
      }),
      idContext(missingId),
    );
    expect(patch.status).toBe(404);

    const adjust = await stockAdjustPost(
      makeJsonRequest(stockPath("not-a-uuid"), { cookie, body: { delta: 1, reason: "Test" } }),
      idContext("not-a-uuid"),
    );
    expect(adjust.status).toBe(404);

    const remove = await productDelete(
      makeJsonRequest(productPath(missingId), { method: "DELETE", cookie }),
      idContext(missingId),
    );
    expect(remove.status).toBe(404);
  });
});

describe("admin image uploads", () => {
  async function uploadFile(
    cookie: string | undefined,
    content: Uint8Array,
    name: string,
    type: string,
  ) {
    const form = new FormData();
    const buffer = new ArrayBuffer(content.byteLength);
    new Uint8Array(buffer).set(content);
    form.append("file", new File([buffer], name, { type }));
    return uploadPost(
      makeMultipartRequest("/api/admin/uploads", form, {
        cookie: cookie ? adminCookieHeader(cookie) : undefined,
      }),
    );
  }

  it("stores a valid PNG under a random key and serves it back safely", async () => {
    const admin = await createAdminUser();
    const response = await uploadFile(admin.cookieValue, PNG_BYTES, "photo.png", "image/png");
    const body = await response.json();
    expect(response.status).toBe(201);
    expect(body.key).toMatch(/^[a-f0-9]{32}\.png$/);
    expect(body.url).toBe(`/uploads/${body.key}`);
    expect(body.mime).toBe("image/png");
    expect(body.size).toBe(PNG_BYTES.byteLength);

    const served = await uploadGet(
      makeJsonRequest(`/uploads/${body.key}`),
      { params: Promise.resolve({ key: body.key }) },
    );
    expect(served.status).toBe(200);
    expect(served.headers.get("content-type")).toBe("image/png");
    expect(served.headers.get("x-content-type-options")).toBe("nosniff");
    expect(served.headers.get("content-disposition")).toBe("inline");
    expect(served.headers.get("cache-control")).toContain("immutable");
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(PNG_BYTES);
  });

  it("rejects SVG, HTML, mismatched types, empty files and oversized files", async () => {
    const admin = await createAdminUser();
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const html = new TextEncoder().encode("<!doctype html><script>alert(1)</script>");

    for (const [content, name, type] of [
      [svg, "x.svg", "image/svg+xml"],
      [svg, "x.png", "image/png"],
      [html, "x.png", "image/png"],
    ] as const) {
      const response = await uploadFile(admin.cookieValue, content, name, type);
      expect(response.status, name).toBe(415);
      const body = await response.json();
      expect(body.code).toBe("UNSUPPORTED_TYPE");
    }

    const mismatch = await uploadFile(admin.cookieValue, PNG_BYTES, "x.jpg", "image/jpeg");
    expect(mismatch.status).toBe(415);
    expect((await mismatch.json()).code).toBe("TYPE_MISMATCH");

    const empty = await uploadFile(admin.cookieValue, new Uint8Array(), "empty.png", "image/png");
    expect(empty.status).toBe(400);

    const oversizedBytes = new Uint8Array(3 * 1024 * 1024 + 1);
    oversizedBytes.set(PNG_BYTES);
    const oversized = await uploadFile(admin.cookieValue, oversizedBytes, "big.png", "image/png");
    expect(oversized.status).toBe(413);
  });

  it("returns 404 for missing uploads and traversal keys", async () => {
    const missing = await uploadGet(
      makeJsonRequest("/uploads/ffffffffffffffffffffffffffffffff.png"),
      { params: Promise.resolve({ key: "ffffffffffffffffffffffffffffffff.png" }) },
    );
    expect(missing.status).toBe(404);

    const traversal = await uploadGet(makeJsonRequest("/uploads/..%2F..%2F.env"), {
      params: Promise.resolve({ key: "../../.env" }),
    });
    expect(traversal.status).toBe(404);
  });
});

describe("admin order transitions and refunds", () => {
  async function setup() {
    const admin = await createAdminUser();
    return adminCookieHeader(admin.cookieValue);
  }

  it("cancels an unpaid order and releases its reserved stock", async () => {
    const cookie = await setup();
    const product = await createProduct({ priceMinor: 2500, stock: 5 });
    const { order } = await createPendingOrder([{ productId: product.id, quantity: 2 }]);
    expect(await stockOf(product.id)).toEqual({ stock: 5, reserved: 2 });

    const response = await transitionPost(
      makeJsonRequest(transitionPath(order.id), { cookie, body: { action: "cancel" } }),
      idContext(order.id),
    );
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.order).toMatchObject({
      status: "cancelled",
      paymentStatus: "cancelled",
      cancelReason: "admin_cancelled",
      stockReserved: false,
    });
    expect(body.order.cancelledAt).toEqual(expect.any(String));
    expect(await stockOf(product.id)).toEqual({ stock: 5, reserved: 0 });

    const invalid = await transitionPost(
      makeJsonRequest(transitionPath(order.id), { cookie, body: { action: "start_fulfillment" } }),
      idContext(order.id),
    );
    expect(invalid.status).toBe(409);
    expect((await invalid.json()).code).toBe("INVALID_TRANSITION");
  });

  it("walks a paid order through fulfillment, shipping, delivery and refund", async () => {
    const cookie = await setup();
    const product = await createProduct({ priceMinor: 2500, stock: 5 });
    const { order, session } = await createPendingOrder([
      { productId: product.id, quantity: 1 },
    ]);
    await payPendingOrder(order, session.providerSessionId);
    expect(await stockOf(product.id)).toEqual({ stock: 4, reserved: 0 });

    const steps: [string, string, string][] = [
      ["start_fulfillment", "fulfilling", "fulfillingAt"],
      ["ship", "shipped", "shippedAt"],
      ["deliver", "delivered", "deliveredAt"],
    ];
    for (const [action, expectedStatus, timestampField] of steps) {
      const response = await transitionPost(
        makeJsonRequest(transitionPath(order.id), { cookie, body: { action } }),
        idContext(order.id),
      );
      const body = await response.json();
      expect(response.status, action).toBe(200);
      expect(body.order.status).toBe(expectedStatus);
      expect(body.order[timestampField]).toEqual(expect.any(String));
    }

    const repeatShip = await transitionPost(
      makeJsonRequest(transitionPath(order.id), { cookie, body: { action: "ship" } }),
      idContext(order.id),
    );
    expect(repeatShip.status).toBe(409);

    const refund = await transitionPost(
      makeJsonRequest(transitionPath(order.id), { cookie, body: { action: "refund" } }),
      idContext(order.id),
    );
    const refundBody = await refund.json();
    expect(refund.status).toBe(200);
    expect(refundBody.order).toMatchObject({
      status: "refunded",
      paymentStatus: "refunded",
    });
    expect(refundBody.order.refundId).toMatch(/^mrf_[a-f0-9]{20}$/);
    expect(refundBody.order.refundedAt).toEqual(expect.any(String));

    // Delivered goods are not automatically restocked.
    expect(await stockOf(product.id)).toEqual({ stock: 4, reserved: 0 });

    const history = await getDb()
      .select()
      .from(orderStatusHistory)
      .where(eq(orderStatusHistory.orderId, order.id))
      .orderBy(asc(orderStatusHistory.createdAt));
    expect(history.map((entry) => entry.toStatus)).toEqual([
      "pending_payment",
      "paid",
      "fulfilling",
      "shipped",
      "delivered",
      "refunded",
    ]);
  });

  it("restocks early refunds (paid) with a deterministic refund id", async () => {
    const cookie = await setup();
    const product = await createProduct({ priceMinor: 2500, stock: 5 });
    const { order, session } = await createPendingOrder([
      { productId: product.id, quantity: 2 },
    ]);
    await payPendingOrder(order, session.providerSessionId);
    expect(await stockOf(product.id)).toEqual({ stock: 3, reserved: 0 });

    const response = await transitionPost(
      makeJsonRequest(transitionPath(order.id), { cookie, body: { action: "refund" } }),
      idContext(order.id),
    );
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.order.status).toBe("refunded");
    expect(body.order.paymentStatus).toBe("refunded");
    expect(await stockOf(product.id)).toEqual({ stock: 5, reserved: 0 });

    const expected = await new MockPaymentProvider().refund({
      orderId: order.id,
      orderNumber: order.orderNumber,
      amountMinor: order.totalMinor,
      currency: order.currency,
      idempotencyKey: `refund:${order.id}`,
    });
    expect(body.order.refundId).toBe(expected.refundId);
  });

  it("restocks refunds made while fulfilling but not once shipped", async () => {
    const cookie = await setup();

    const fulfillingProduct = await createProduct({ priceMinor: 1000, stock: 4 });
    const fulfillingOrder = await createPendingOrder([
      { productId: fulfillingProduct.id, quantity: 2 },
    ]);
    await payPendingOrder(fulfillingOrder.order, fulfillingOrder.session.providerSessionId);
    expect(await stockOf(fulfillingProduct.id)).toEqual({ stock: 2, reserved: 0 });

    const start = await transitionPost(
      makeJsonRequest(transitionPath(fulfillingOrder.order.id), {
        cookie,
        body: { action: "start_fulfillment" },
      }),
      idContext(fulfillingOrder.order.id),
    );
    expect(start.status).toBe(200);
    const refund = await transitionPost(
      makeJsonRequest(transitionPath(fulfillingOrder.order.id), {
        cookie,
        body: { action: "refund" },
      }),
      idContext(fulfillingOrder.order.id),
    );
    expect(refund.status).toBe(200);
    expect(await stockOf(fulfillingProduct.id)).toEqual({ stock: 4, reserved: 0 });

    const shippedProduct = await createProduct({ priceMinor: 1000, stock: 4 });
    const shippedOrder = await createPendingOrder([
      { productId: shippedProduct.id, quantity: 2 },
    ]);
    await payPendingOrder(shippedOrder.order, shippedOrder.session.providerSessionId);
    for (const action of ["start_fulfillment", "ship"]) {
      const step = await transitionPost(
        makeJsonRequest(transitionPath(shippedOrder.order.id), { cookie, body: { action } }),
        idContext(shippedOrder.order.id),
      );
      expect(step.status, action).toBe(200);
    }
    const shippedRefund = await transitionPost(
      makeJsonRequest(transitionPath(shippedOrder.order.id), {
        cookie,
        body: { action: "refund" },
      }),
      idContext(shippedOrder.order.id),
    );
    expect(shippedRefund.status).toBe(200);
    expect(await stockOf(shippedProduct.id)).toEqual({ stock: 2, reserved: 0 });
  });

  it("calls the injected PaymentProvider for refunds and keeps state on failure", async () => {
    const product = await createProduct({ priceMinor: 2500, stock: 5 });
    const { order, session } = await createPendingOrder([
      { productId: product.id, quantity: 1 },
    ]);
    await payPendingOrder(order, session.providerSessionId);

    const captured: RefundInput[] = [];
    const customProvider: PaymentProvider = {
      name: "custom",
      createSession: () => {
        throw new Error("not used");
      },
      verifyWebhook: () => {
        throw new Error("not used");
      },
      refund: async (input) => {
        captured.push(input);
        return {
          refundId: "rf_custom_123",
          provider: "custom",
          status: "succeeded",
          amountMinor: input.amountMinor,
          currency: input.currency,
        };
      },
    };
    const refunded = await applyAdminOrderAction(order.id, "refund", customProvider);
    expect(captured).toHaveLength(1);
    expect(captured[0]).toEqual({
      orderId: order.id,
      orderNumber: order.orderNumber,
      amountMinor: order.totalMinor,
      currency: "USD",
      idempotencyKey: `refund:${order.id}`,
    });
    expect(refunded.status).toBe("refunded");
    expect(refunded.refundId).toBe("rf_custom_123");

    const secondProduct = await createProduct({ priceMinor: 2500, stock: 5 });
    const second = await createPendingOrder([{ productId: secondProduct.id, quantity: 2 }]);
    await payPendingOrder(second.order, second.session.providerSessionId);

    const failingProvider: PaymentProvider = {
      name: "custom",
      createSession: () => {
        throw new Error("not used");
      },
      verifyWebhook: () => {
        throw new Error("not used");
      },
      refund: async (input): Promise<RefundResult> => ({
        refundId: "rf_failed",
        provider: "custom",
        status: "failed",
        amountMinor: input.amountMinor,
        currency: input.currency,
      }),
    };

    await expect(
      applyAdminOrderAction(second.order.id, "refund", failingProvider),
    ).rejects.toMatchObject({ code: "REFUND_FAILED", status: 502 });

    const unchanged = await loadOrder(second.order.id);
    expect(unchanged.status).toBe("paid");
    expect(unchanged.paymentStatus).toBe("paid");
    expect(unchanged.refundId).toBeNull();
    expect(await stockOf(secondProduct.id)).toEqual({ stock: 3, reserved: 0 });
    const history = await getDb()
      .select()
      .from(orderStatusHistory)
      .where(eq(orderStatusHistory.orderId, second.order.id))
      .orderBy(asc(orderStatusHistory.createdAt));
    expect(history.map((entry) => entry.toStatus)).toEqual(["pending_payment", "paid"]);

    await expect(
      applyAdminOrderAction(second.order.id, "refund", customProvider),
    ).resolves.toBeDefined();
    expect((await loadOrder(second.order.id)).status).toBe("refunded");
  });

  it("rejects invalid actions and transitions with 400/404/409", async () => {
    const cookie = await setup();
    const product = await createProduct({ priceMinor: 2500, stock: 5 });
    const { order } = await createPendingOrder([{ productId: product.id, quantity: 1 }]);

    const unknownAction = await transitionPost(
      makeJsonRequest(transitionPath(order.id), { cookie, body: { action: "teleport" } }),
      idContext(order.id),
    );
    expect(unknownAction.status).toBe(400);

    const refundUnpaid = await transitionPost(
      makeJsonRequest(transitionPath(order.id), { cookie, body: { action: "refund" } }),
      idContext(order.id),
    );
    expect(refundUnpaid.status).toBe(409);
    expect((await refundUnpaid.json()).code).toBe("INVALID_TRANSITION");

    const missing = await transitionPost(
      makeJsonRequest(transitionPath("00000000-0000-4000-8000-000000000000"), {
        cookie,
        body: { action: "cancel" },
      }),
      idContext("00000000-0000-4000-8000-000000000000"),
    );
    expect(missing.status).toBe(404);

    const invalidId = await transitionPost(
      makeJsonRequest(transitionPath("nope"), { cookie, body: { action: "cancel" } }),
      idContext("nope"),
    );
    expect(invalidId.status).toBe(404);

    await expect(
      applyAdminOrderAction(
        "00000000-0000-4000-8000-000000000000",
        "cancel",
      ),
    ).rejects.toMatchObject({ code: "ORDER_NOT_FOUND" });
  });
});
