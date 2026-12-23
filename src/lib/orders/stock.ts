import { asc, inArray, sql } from "drizzle-orm";
import type { DbTransaction } from "@/db";
import { orderItems, products, type OrderItem, type Product } from "@/db/schema";

/**
 * Locks product rows in a deterministic order to avoid deadlocks when two
 * transactions touch overlapping items.
 */
export async function lockProducts(
  tx: DbTransaction,
  productIds: string[],
): Promise<Map<string, Product>> {
  const ids = [...new Set(productIds)].sort();
  if (ids.length === 0) return new Map();
  const rows = await tx
    .select()
    .from(products)
    .where(inArray(products.id, ids))
    .orderBy(asc(products.id))
    .for("update");
  return new Map(rows.map((row) => [row.id, row]));
}

export async function getOrderItems(
  tx: DbTransaction,
  orderId: string,
): Promise<OrderItem[]> {
  return tx.select().from(orderItems).where(sql`${orderItems.orderId} = ${orderId}`);
}

/** Release reservation made at checkout (order was never paid). */
export async function releaseReservedStock(
  tx: DbTransaction,
  items: Pick<OrderItem, "productId" | "productName" | "quantity">[],
): Promise<void> {
  if (items.length === 0) return;
  const locked = await lockProducts(
    tx,
    items.map((item) => item.productId),
  );
  for (const item of items) {
    const product = locked.get(item.productId);
    if (!product || product.reserved < item.quantity) {
      throw new Error(
        `Cannot release reservation for ${item.productName}: reserved stock is lower than expected`,
      );
    }
    await tx
      .update(products)
      .set({
        reserved: sql`${products.reserved} - ${item.quantity}`,
        updatedAt: new Date(),
      })
      .where(sql`${products.id} = ${item.productId}`);
  }
}

/** Put previously decremented stock back (paid order cancelled before shipment or refunded early). */
export async function restockItems(
  tx: DbTransaction,
  items: Pick<OrderItem, "productId" | "quantity">[],
): Promise<void> {
  if (items.length === 0) return;
  const locked = await lockProducts(
    tx,
    items.map((item) => item.productId),
  );
  for (const item of items) {
    const product = locked.get(item.productId);
    if (!product) {
      throw new Error(`Cannot restock missing product ${item.productId}`);
    }
    await tx
      .update(products)
      .set({
        stock: sql`${products.stock} + ${item.quantity}`,
        updatedAt: new Date(),
      })
      .where(sql`${products.id} = ${item.productId}`);
  }
}
