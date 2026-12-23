import { describe, expect, it } from "vitest";
import { parseCartCookie, serializeCartCookie } from "@/lib/cart";
import { MAX_CART_LINES, MAX_CART_QUANTITY } from "@/lib/money";

const ID_A = "11111111-1111-4111-8111-111111111111";
const ID_B = "22222222-2222-4222-8222-222222222222";
const ID_C = "33333333-3333-4333-8333-333333333333";

function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

describe("cart cookie parsing", () => {
  it("round-trips valid items", () => {
    const items = [
      { productId: ID_A, quantity: 2 },
      { productId: ID_B, quantity: 1 },
    ];
    expect(parseCartCookie(serializeCartCookie(items))).toEqual(items);
  });

  it("returns an empty cart for missing or malformed cookies", () => {
    expect(parseCartCookie(null)).toEqual([]);
    expect(parseCartCookie(undefined)).toEqual([]);
    expect(parseCartCookie("")).toEqual([]);
    expect(parseCartCookie("!!!not-base64!!!")).toEqual([]);
    expect(parseCartCookie(Buffer.from("not json").toString("base64url"))).toEqual([]);
    expect(parseCartCookie(encode({ productId: ID_A, quantity: 1 }))).toEqual([]);
    expect(parseCartCookie(encode("string"))).toEqual([]);
  });

  it("drops entries with invalid ids, quantities or shapes", () => {
    const raw = encode([
      null,
      "nope",
      { productId: "not-a-uuid", quantity: 1 },
      { productId: ID_A, quantity: 0 },
      { productId: ID_A, quantity: -3 },
      { productId: ID_A, quantity: 1.5 },
      { productId: ID_A, quantity: "2" },
      { productId: ID_B, quantity: 1 },
    ]);
    expect(parseCartCookie(raw)).toEqual([{ productId: ID_B, quantity: 1 }]);
  });

  it("merges duplicate lines and clamps each line to the max quantity", () => {
    const raw = encode([
      { productId: ID_A, quantity: 4 },
      { productId: ID_A, quantity: 4 },
      { productId: ID_A, quantity: 7 },
      { productId: ID_B, quantity: 50 },
    ]);
    expect(parseCartCookie(raw)).toEqual([
      { productId: ID_A, quantity: MAX_CART_QUANTITY },
      { productId: ID_B, quantity: MAX_CART_QUANTITY },
    ]);
  });

  it("caps the number of distinct lines", () => {
    const entries = Array.from({ length: MAX_CART_LINES + 5 }, (_, index) => ({
      productId: `${String(index).padStart(8, "0")}-1111-4111-8111-111111111111`,
      quantity: 1,
    }));
    const parsed = parseCartCookie(encode(entries));
    expect(parsed).toHaveLength(MAX_CART_LINES);
  });

  it("uses the first valid occurrence order and ignores extra keys", () => {
    const raw = encode([
      { productId: ID_C, quantity: 1, priceMinor: 1, status: "paid" },
      { productId: ID_A, quantity: 3 },
    ]);
    expect(parseCartCookie(raw)).toEqual([
      { productId: ID_C, quantity: 1 },
      { productId: ID_A, quantity: 3 },
    ]);
  });

  it("serialises an empty cart to an empty string", () => {
    expect(serializeCartCookie([])).toBe("");
  });
});
