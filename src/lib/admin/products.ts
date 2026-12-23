import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  orderItems,
  products,
  stockAdjustments,
  type Product,
} from "@/db/schema";
import { pgErrorCode } from "@/lib/pg-errors";

export class AdminProductError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number, message: string) {
    super(message);
    this.name = "AdminProductError";
    this.code = code;
    this.status = status;
  }
}

function isUniqueViolation(error: unknown): boolean {
  return pgErrorCode(error) === "23505";
}

export type ProductCreateData = {
  name: string;
  slug: string;
  sku: string;
  description: string;
  priceMinor: number;
  categoryId: string;
  imageUrl: string;
  active: boolean;
  featured: boolean;
  stock: number;
};

export type ProductUpdateData = Omit<ProductCreateData, "stock">;

export async function createProduct(data: ProductCreateData): Promise<Product> {
  try {
    return await getDb().transaction(async (tx) => {
      const now = new Date();
      const [created] = await tx
        .insert(products)
        .values({
          name: data.name,
          slug: data.slug,
          sku: data.sku,
          description: data.description,
          priceMinor: data.priceMinor,
          categoryId: data.categoryId,
          imageUrl: data.imageUrl,
          active: data.active,
          featured: data.featured,
          stock: data.stock,
          reserved: 0,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      if (data.stock > 0) {
        await tx.insert(stockAdjustments).values({
          productId: created.id,
          delta: data.stock,
          reason: "Initial stock",
          createdAt: now,
        });
      }
      return created;
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AdminProductError(
        "DUPLICATE_PRODUCT",
        409,
        "A product with that slug or SKU already exists.",
      );
    }
    throw error;
  }
}

export async function updateProduct(
  id: string,
  data: ProductUpdateData,
): Promise<Product> {
  try {
    const [updated] = await getDb()
      .update(products)
      .set({
        name: data.name,
        slug: data.slug,
        sku: data.sku,
        description: data.description,
        priceMinor: data.priceMinor,
        categoryId: data.categoryId,
        imageUrl: data.imageUrl,
        active: data.active,
        featured: data.featured,
        updatedAt: new Date(),
      })
      .where(eq(products.id, id))
      .returning();
    if (!updated) {
      throw new AdminProductError("PRODUCT_NOT_FOUND", 404, "Product not found.");
    }
    return updated;
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AdminProductError(
        "DUPLICATE_PRODUCT",
        409,
        "A product with that slug or SKU already exists.",
      );
    }
    throw error;
  }
}

export async function deleteOrArchiveProduct(
  id: string,
): Promise<{ mode: "deleted" | "archived"; product?: Product }> {
  return getDb().transaction(async (tx) => {
    const [product] = await tx
      .select()
      .from(products)
      .where(eq(products.id, id))
      .for("update");
    if (!product) {
      throw new AdminProductError("PRODUCT_NOT_FOUND", 404, "Product not found.");
    }

    const [referenced] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(orderItems)
      .where(eq(orderItems.productId, id));
    if ((referenced?.count ?? 0) > 0) {
      const [archived] = await tx
        .update(products)
        .set({ active: false, updatedAt: new Date() })
        .where(eq(products.id, id))
        .returning();
      return { mode: "archived", product: archived };
    }

    await tx.delete(products).where(and(eq(products.id, id)));
    return { mode: "deleted" };
  });
}

export async function adjustProductStock(
  id: string,
  delta: number,
  reason: string,
): Promise<Product> {
  return getDb().transaction(async (tx) => {
    const [product] = await tx
      .select()
      .from(products)
      .where(eq(products.id, id))
      .for("update");
    if (!product) {
      throw new AdminProductError("PRODUCT_NOT_FOUND", 404, "Product not found.");
    }
    const nextStock = product.stock + delta;
    if (nextStock < 0) {
      throw new AdminProductError(
        "NEGATIVE_STOCK",
        409,
        `Stock cannot go below zero (currently ${product.stock}).`,
      );
    }
    if (nextStock < product.reserved) {
      throw new AdminProductError(
        "BELOW_RESERVED",
        409,
        `Stock cannot be lower than the ${product.reserved} unit(s) reserved by pending checkouts.`,
      );
    }
    const [updated] = await tx
      .update(products)
      .set({ stock: nextStock, updatedAt: new Date() })
      .where(eq(products.id, id))
      .returning();
    await tx.insert(stockAdjustments).values({ productId: id, delta, reason });
    return updated;
  });
}
