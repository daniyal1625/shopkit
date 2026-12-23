import { describe, expect, it } from "vitest";
import {
  FREE_SHIPPING_THRESHOLD_MINOR,
  FLAT_SHIPPING_MINOR,
  calculateShipping,
  calculateTotals,
  formatMoney,
  parsePriceToMinor,
} from "@/lib/money";
import {
  cartItemAddSchema,
  checkoutSchema,
  orderActionSchema,
  productCreateSchema,
  productUpdateSchema,
  slugSchema,
  stockAdjustmentSchema,
} from "@/lib/validation";

const validProduct = {
  name: "Stoneware Mug",
  slug: "stoneware-mug",
  sku: "sk-hk-99",
  description: "A sturdy mug for slow mornings.",
  price: "24.50",
  categoryId: "11111111-1111-4111-8111-111111111111",
  imageUrl: "",
  active: true,
  featured: false,
  stock: "12",
};

describe("money helpers", () => {
  it("parses price strings into integer cents", () => {
    expect(parsePriceToMinor("48")).toBe(4800);
    expect(parsePriceToMinor("48.5")).toBe(4850);
    expect(parsePriceToMinor("48.05")).toBe(4805);
    expect(parsePriceToMinor(" 0.99 ")).toBe(99);
    expect(parsePriceToMinor("99999.99")).toBe(9999999);
  });

  it("rejects malformed or non-positive prices", () => {
    for (const bad of ["", "0", "0.00", "-1", "1.234", "abc", "12,00", "100000", "1e3", "4.2.1"]) {
      expect(parsePriceToMinor(bad), bad).toBeNull();
    }
  });

  it("charges flat shipping under the threshold and free shipping at it", () => {
    expect(calculateShipping(0)).toBe(0);
    expect(calculateShipping(100)).toBe(FLAT_SHIPPING_MINOR);
    expect(calculateShipping(FREE_SHIPPING_THRESHOLD_MINOR - 1)).toBe(FLAT_SHIPPING_MINOR);
    expect(calculateShipping(FREE_SHIPPING_THRESHOLD_MINOR)).toBe(0);
    expect(calculateShipping(FREE_SHIPPING_THRESHOLD_MINOR + 5000)).toBe(0);
  });

  it("computes totals that always add up", () => {
    const totals = calculateTotals(5000);
    expect(totals).toEqual({ subtotalMinor: 5000, shippingMinor: 699, totalMinor: 5699 });

    const free = calculateTotals(7500);
    expect(free).toEqual({ subtotalMinor: 7500, shippingMinor: 0, totalMinor: 7500 });
  });

  it("formats money in USD", () => {
    expect(formatMoney(4800)).toBe("$48.00");
    expect(formatMoney(5699)).toBe("$56.99");
  });
});

describe("checkout schema", () => {
  it("strips client-supplied price, total and status fields", () => {
    const parsed = checkoutSchema.parse({
      email: "Shopper@Example.COM ",
      customerName: "  Sam Shopper ",
      addressLine1: "1 Test Way",
      city: "Portland",
      region: "OR",
      postalCode: "97205",
      country: "us",
      totalMinor: 1,
      subtotalMinor: 1,
      shippingMinor: 0,
      status: "paid",
      paymentStatus: "paid",
      price: "0.01",
      items: [{ productId: "evil", quantity: 99, priceMinor: 1 }],
    });
    expect(parsed.email).toBe("shopper@example.com");
    expect(parsed.customerName).toBe("Sam Shopper");
    expect(parsed.country).toBe("US");
    expect(parsed).not.toHaveProperty("totalMinor");
    expect(parsed).not.toHaveProperty("status");
    expect(parsed).not.toHaveProperty("paymentStatus");
    expect(parsed).not.toHaveProperty("price");
    expect(parsed).not.toHaveProperty("items");
  });

  it("rejects invalid contact and address details", () => {
    expect(checkoutSchema.safeParse({ email: "not-an-email" }).success).toBe(false);
    expect(
      checkoutSchema.safeParse({
        email: "a@example.com",
        customerName: "A",
        addressLine1: "1 Test Way",
        city: "Portland",
        region: "OR",
        postalCode: "97205",
        country: "USA",
      }).success,
    ).toBe(false);
  });
});

describe("product validation", () => {
  it("accepts bundled illustrations and uploaded raster paths", () => {
    for (const imageUrl of [
      "",
      "/products/stoneware-mug.svg",
      "/uploads/0123456789abcdef0123456789abcdef.png",
      "/uploads/0123456789abcdef0123456789abcdef.jpg",
      "/uploads/0123456789abcdef0123456789abcdef.webp",
    ]) {
      const result = productCreateSchema.safeParse({ ...validProduct, imageUrl });
      expect(result.success, imageUrl).toBe(true);
    }
  });

  it("rejects SVG uploads, HTML, external URLs and traversal", () => {
    for (const imageUrl of [
      "/uploads/0123456789abcdef0123456789abcdef.svg",
      "/uploads/0123456789abcdef0123456789abcdef.html",
      "/uploads/../secret.png",
      "/uploads/0123456789abcdef0123456789abcdef.png?x=1",
      "https://evil.example/pixel.png",
      "javascript:alert(1)",
      "/products/UPPER.svg",
      "/products/a b.svg",
    ]) {
      const result = productCreateSchema.safeParse({ ...validProduct, imageUrl });
      expect(result.success, imageUrl).toBe(false);
    }
  });

  it("normalises SKU, price and stock", () => {
    const parsed = productCreateSchema.parse(validProduct);
    expect(parsed.sku).toBe("SK-HK-99");
    expect(parsed.price).toBe(2450);
    expect(parsed.stock).toBe(12);
  });

  it("rejects bad prices, stock and slugs", () => {
    expect(productCreateSchema.safeParse({ ...validProduct, price: "0" }).success).toBe(false);
    expect(productCreateSchema.safeParse({ ...validProduct, price: "12.345" }).success).toBe(false);
    expect(productCreateSchema.safeParse({ ...validProduct, stock: "-1" }).success).toBe(false);
    expect(productCreateSchema.safeParse({ ...validProduct, stock: "1.5" }).success).toBe(false);
    expect(slugSchema.safeParse("Not A Slug").success).toBe(false);
    expect(slugSchema.safeParse("-leading").success).toBe(false);
    expect(slugSchema.safeParse("valid-slug-2").success).toBe(true);
  });

  it("never accepts stock through the update schema", () => {
    const parsed = productUpdateSchema.parse({ ...validProduct, stock: "999", reserved: 5 });
    expect(parsed).not.toHaveProperty("stock");
    expect(parsed).not.toHaveProperty("reserved");
  });

  it("validates stock adjustments", () => {
    expect(stockAdjustmentSchema.safeParse({ delta: 5, reason: "Restock" }).success).toBe(true);
    expect(stockAdjustmentSchema.safeParse({ delta: -2, reason: "Damaged" }).success).toBe(true);
    expect(stockAdjustmentSchema.safeParse({ delta: 0, reason: "Nothing" }).success).toBe(false);
    expect(stockAdjustmentSchema.safeParse({ delta: 1.5, reason: "Fraction" }).success).toBe(false);
    expect(stockAdjustmentSchema.safeParse({ delta: 2, reason: "x" }).success).toBe(false);
  });
});

describe("cart and order action schemas", () => {
  it("bounds cart quantities", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    expect(cartItemAddSchema.safeParse({ productId: id, quantity: 1 }).success).toBe(true);
    expect(cartItemAddSchema.safeParse({ productId: id, quantity: 10 }).success).toBe(true);
    expect(cartItemAddSchema.safeParse({ productId: id, quantity: 11 }).success).toBe(false);
    expect(cartItemAddSchema.safeParse({ productId: id, quantity: 0 }).success).toBe(false);
    expect(cartItemAddSchema.safeParse({ productId: "nope", quantity: 1 }).success).toBe(false);
  });

  it("only allows known admin order actions", () => {
    expect(orderActionSchema.safeParse({ action: "refund" }).success).toBe(true);
    expect(orderActionSchema.safeParse({ action: "delete_order" }).success).toBe(false);
    expect(orderActionSchema.safeParse({ action: "paid" }).success).toBe(false);
  });
});
