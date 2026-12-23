export function availableStock(product: { stock: number; reserved: number }): number {
  return Math.max(0, product.stock - product.reserved);
}

export type StockLevel = "sold_out" | "low" | "in_stock";

export function stockLevel(available: number): StockLevel {
  if (available <= 0) return "sold_out";
  if (available <= 3) return "low";
  return "in_stock";
}

export function stockLabel(available: number): string {
  const level = stockLevel(available);
  if (level === "sold_out") return "Sold out";
  if (level === "low") return `Only ${available} left`;
  return "In stock";
}
