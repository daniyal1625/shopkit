import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  adminUsers,
  categories,
  products,
  type Category,
  type Product,
} from "@/db/schema";
import { createAdminSession, ADMIN_SESSION_COOKIE } from "@/lib/auth/session";
import { serializeCartCookie, type CartCookieItem } from "@/lib/cart";
import { hashPassword } from "@/lib/auth/password";
import { createCheckout } from "@/lib/orders/checkout";
import {
  MockPaymentProvider,
  buildSignatureHeader,
} from "@/lib/payments/mock-provider";
import type { PaymentWebhookEvent } from "@/lib/payments/types";
import { TEST_APP_URL, TEST_WEBHOOK_SECRET } from "./test-env";

export const TABLES =
  "webhook_events, stock_adjustments, order_status_history, order_items, payment_sessions, orders, admin_sessions, admin_users, products, categories";

export async function resetDatabase(): Promise<void> {
  await getDb().execute(sql.raw(`TRUNCATE TABLE ${TABLES} RESTART IDENTITY CASCADE`));
}

let categoryCounter = 0;

export async function createCategory(overrides: Partial<Category> = {}): Promise<Category> {
  categoryCounter += 1;
  const [category] = await getDb()
    .insert(categories)
    .values({
      name: overrides.name ?? `Category ${categoryCounter}`,
      slug: overrides.slug ?? `category-${categoryCounter}`,
      description: overrides.description ?? "Test category",
    })
    .returning();
  return category;
}

export async function createProduct(
  overrides: Partial<Product> & { categoryId?: string } = {},
): Promise<Product> {
  const categoryId = overrides.categoryId ?? (await createCategory()).id;
  const unique = randomUUID().slice(0, 8);
  const [product] = await getDb()
    .insert(products)
    .values({
      categoryId,
      name: overrides.name ?? `Test Product ${unique}`,
      slug: overrides.slug ?? `test-product-${unique}`,
      sku: overrides.sku ?? `SK-T-${unique.toUpperCase()}`,
      description: overrides.description ?? "A product created by the test suite.",
      priceMinor: overrides.priceMinor ?? 2500,
      stock: overrides.stock ?? 5,
      reserved: overrides.reserved ?? 0,
      imageUrl: overrides.imageUrl ?? "",
      active: overrides.active ?? true,
      featured: overrides.featured ?? false,
    })
    .returning();
  return product;
}

export async function createAdminUser(
  overrides: { email?: string; password?: string; role?: string } = {},
): Promise<{ adminId: string; email: string; password: string; cookieValue: string }> {
  const email = overrides.email ?? `admin-${randomUUID().slice(0, 6)}@example.com`;
  const password = overrides.password ?? "demo-password-123";
  const [admin] = await getDb()
    .insert(adminUsers)
    .values({
      email,
      passwordHash: await hashPassword(password),
      role: overrides.role ?? "admin",
    })
    .returning();
  const session = await createAdminSession(admin.id);
  return { adminId: admin.id, email, password, cookieValue: session.cookieValue };
}

export function adminCookieHeader(cookieValue: string): string {
  return `${ADMIN_SESSION_COOKIE}=${cookieValue}`;
}

export function makeJsonRequest(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    rawBody?: string;
    cookie?: string;
    headers?: Record<string, string>;
  } = {},
): NextRequest {
  const headers = new Headers(options.headers);
  if (options.cookie) headers.set("cookie", options.cookie);
  let body: string | undefined;
  if (options.rawBody !== undefined) {
    body = options.rawBody;
    if (!headers.has("content-type")) headers.set("content-type", "application/json");
  } else if (options.body !== undefined) {
    body = JSON.stringify(options.body);
    if (!headers.has("content-type")) headers.set("content-type", "application/json");
  }
  const method = options.method ?? (body !== undefined ? "POST" : "GET");
  return new NextRequest(new URL(path, TEST_APP_URL), { method, headers, body });
}

export function makeMultipartRequest(
  path: string,
  form: FormData,
  options: { cookie?: string; headers?: Record<string, string> } = {},
): NextRequest {
  const headers = new Headers(options.headers);
  if (options.cookie) headers.set("cookie", options.cookie);
  return new NextRequest(new URL(path, TEST_APP_URL), {
    method: "POST",
    headers,
    body: form,
  });
}

export function cartCookieHeader(items: CartCookieItem[]): string {
  return `shopkit_cart=${serializeCartCookie(items)}`;
}

export function validCheckoutDetails(overrides: Record<string, unknown> = {}) {
  return {
    email: "Test.Customer@Example.com",
    customerName: "Test Customer",
    addressLine1: "100 Demo Street",
    city: "Portland",
    region: "OR",
    postalCode: "97205",
    country: "us",
    ...overrides,
  };
}

export type TestEventInput = {
  id?: string;
  type: string;
  data: PaymentWebhookEvent["data"];
  createdAt?: string;
};

export function buildWebhookEvent(input: TestEventInput): PaymentWebhookEvent {
  return {
    id: input.id ?? `evt_${randomUUID().replace(/-/g, "")}`,
    type: input.type,
    provider: "mock",
    createdAt: input.createdAt ?? new Date().toISOString(),
    data: input.data,
  };
}

export function signWebhookBody(
  rawBody: string,
  options: { secret?: string; timestamp?: number } = {},
): string {
  const timestamp = options.timestamp ?? Math.floor(Date.now() / 1000);
  return buildSignatureHeader(options.secret ?? TEST_WEBHOOK_SECRET, timestamp, rawBody);
}

/** Creates a pending order through the real checkout domain code. */
export async function createPendingOrder(
  items: { productId: string; quantity: number }[],
  details: Record<string, unknown> = {},
) {
  const provider = new MockPaymentProvider();
  return createCheckout({
    details: validCheckoutDetails(details),
    items,
    provider,
  });
}

export { TEST_APP_URL, TEST_WEBHOOK_SECRET };
