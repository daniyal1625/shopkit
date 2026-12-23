import { and, asc, desc, eq, ilike, or } from "drizzle-orm";
import { getDb } from "@/db";
import {
  categories,
  orderItems,
  orderStatusHistory,
  orders,
  paymentSessions,
  products,
  type Category,
  type Order,
  type OrderHistoryEntry,
  type OrderItem,
  type PaymentSession,
  type Product,
} from "@/db/schema";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PUBLIC_TOKEN_PATTERN = /^[A-Za-z0-9_-]{20,64}$/;
const MOCK_SESSION_PATTERN = /^mps_[A-Za-z0-9_-]{20,64}$/;

export type OrderWithDetails = {
  order: Order;
  items: OrderItem[];
  history: OrderHistoryEntry[];
  session: PaymentSession | null;
};

export async function getOrderByPublicToken(
  token: string,
): Promise<OrderWithDetails | null> {
  if (!PUBLIC_TOKEN_PATTERN.test(token)) return null;
  const [order] = await getDb()
    .select()
    .from(orders)
    .where(eq(orders.publicToken, token))
    .limit(1);
  if (!order) return null;

  const [items, history] = await Promise.all([
    getDb()
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, order.id))
      .orderBy(asc(orderItems.productName)),
    getDb()
      .select()
      .from(orderStatusHistory)
      .where(eq(orderStatusHistory.orderId, order.id))
      .orderBy(asc(orderStatusHistory.createdAt)),
  ]);
  const session = await getLatestSessionForOrder(order.id);
  return { order, items, history, session };
}

export async function getLatestSessionForOrder(
  orderId: string,
): Promise<PaymentSession | null> {
  const [session] = await getDb()
    .select()
    .from(paymentSessions)
    .where(eq(paymentSessions.orderId, orderId))
    .orderBy(desc(paymentSessions.createdAt))
    .limit(1);
  return session ?? null;
}

export async function getMockSessionWithOrder(
  providerSessionId: string,
): Promise<{ session: PaymentSession; order: Order } | null> {
  if (!MOCK_SESSION_PATTERN.test(providerSessionId)) return null;
  const [row] = await getDb()
    .select({ session: paymentSessions, order: orders })
    .from(paymentSessions)
    .innerJoin(orders, eq(paymentSessions.orderId, orders.id))
    .where(eq(paymentSessions.providerSessionId, providerSessionId))
    .limit(1);
  return row ?? null;
}

export async function getAdminOrder(id: string): Promise<OrderWithDetails | null> {
  if (!UUID_PATTERN.test(id)) return null;
  const [order] = await getDb().select().from(orders).where(eq(orders.id, id)).limit(1);
  if (!order) return null;
  const [items, history, session] = await Promise.all([
    getDb()
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, order.id))
      .orderBy(asc(orderItems.productName)),
    getDb()
      .select()
      .from(orderStatusHistory)
      .where(eq(orderStatusHistory.orderId, order.id))
      .orderBy(asc(orderStatusHistory.createdAt)),
    getLatestSessionForOrder(order.id),
  ]);
  return { order, items, history, session };
}

export async function getCategories(): Promise<Category[]> {
  return getDb().select().from(categories).orderBy(asc(categories.name));
}

export async function getProductById(id: string): Promise<Product | null> {
  if (!UUID_PATTERN.test(id)) return null;
  const [product] = await getDb().select().from(products).where(eq(products.id, id)).limit(1);
  return product ?? null;
}

export async function getProductsWithCategories(filters: {
  search?: string;
  category?: string;
  sort?: string;
} = {}): Promise<{ product: Product; category: Category }[]> {
  const conditions = [eq(products.active, true)];
  if (filters.category) conditions.push(eq(categories.slug, filters.category));
  if (filters.search) {
    const pattern = `%${filters.search.replace(/[%_]/g, (match) => `\\${match}`)}%`;
    const searchCondition = or(
      ilike(products.name, pattern),
      ilike(products.description, pattern),
      ilike(categories.name, pattern),
    );
    if (searchCondition) conditions.push(searchCondition);
  }

  const orderBy =
    filters.sort === "price-asc"
      ? asc(products.priceMinor)
      : filters.sort === "price-desc"
        ? desc(products.priceMinor)
        : filters.sort === "newest"
          ? desc(products.createdAt)
          : desc(products.featured);

  return getDb()
    .select({ product: products, category: categories })
    .from(products)
    .innerJoin(categories, eq(products.categoryId, categories.id))
    .where(and(...conditions))
    .orderBy(orderBy, asc(products.name));
}

export async function getProductBySlug(
  slug: string,
): Promise<{ product: Product; category: Category } | null> {
  const [row] = await getDb()
    .select({ product: products, category: categories })
    .from(products)
    .innerJoin(categories, eq(products.categoryId, categories.id))
    .where(eq(products.slug, slug))
    .limit(1);
  return row ?? null;
}
