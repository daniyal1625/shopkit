export const CURRENCY = "USD";
export const FREE_SHIPPING_THRESHOLD_MINOR = 7500;
export const FLAT_SHIPPING_MINOR = 699;
export const MAX_CART_QUANTITY = 10;
export const MAX_CART_LINES = 25;

export type OrderTotals = {
  subtotalMinor: number;
  shippingMinor: number;
  totalMinor: number;
};

export function calculateShipping(subtotalMinor: number): number {
  if (subtotalMinor <= 0) return 0;
  return subtotalMinor >= FREE_SHIPPING_THRESHOLD_MINOR ? 0 : FLAT_SHIPPING_MINOR;
}

export function calculateTotals(subtotalMinor: number): OrderTotals {
  const shippingMinor = calculateShipping(subtotalMinor);
  return {
    subtotalMinor,
    shippingMinor,
    totalMinor: subtotalMinor + shippingMinor,
  };
}

export function formatMoney(minor: number, currency = CURRENCY): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
  }).format(minor / 100);
}

export function parsePriceToMinor(value: string): number | null {
  const normalized = value.trim();
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(normalized)) return null;
  const [whole, fraction = ""] = normalized.split(".");
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(minor) || minor <= 0) return null;
  return minor;
}

export function minorToPriceInput(minor: number): string {
  return (minor / 100).toFixed(2);
}
