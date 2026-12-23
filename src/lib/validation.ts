import { z } from "zod";
import { MAX_CART_QUANTITY, parsePriceToMinor } from "@/lib/money";

const trimmed = (min: number, max: number, label: string) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .min(min, `${label} is required`)
    .max(max, `${label} is too long`);

const optionalTrimmed = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((value) => (value ? value : undefined));

export const cartItemAddSchema = z.object({
  productId: z.string().uuid("Invalid product"),
  quantity: z
    .number()
    .int()
    .min(1, "Quantity must be at least 1")
    .max(MAX_CART_QUANTITY, `You can add at most ${MAX_CART_QUANTITY} of an item`),
});

export const cartItemUpdateSchema = z.object({
  quantity: z
    .number()
    .int()
    .min(0)
    .max(MAX_CART_QUANTITY, `You can add at most ${MAX_CART_QUANTITY} of an item`),
});

export const checkoutSchema = z.object({
  email: z
    .string({ error: "Email is required" })
    .trim()
    .toLowerCase()
    .email("Enter a valid email address")
    .max(254),
  customerName: trimmed(2, 100, "Full name"),
  phone: optionalTrimmed(30),
  addressLine1: trimmed(3, 120, "Address"),
  addressLine2: optionalTrimmed(120),
  city: trimmed(2, 80, "City"),
  region: trimmed(2, 80, "State / region"),
  postalCode: trimmed(2, 20, "Postal code"),
  country: z
    .string({ error: "Country is required" })
    .trim()
    .length(2, "Use a 2-letter country code")
    .transform((value) => value.toUpperCase()),
});

export const adminLoginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email").max(254),
  password: z.string().min(1, "Password is required").max(200),
  next: z.string().max(200).optional(),
});

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, "Slug is required")
  .max(80, "Slug is too long")
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and hyphens");

export const skuSchema = z
  .string()
  .trim()
  .toUpperCase()
  .min(3, "SKU is required")
  .max(24, "SKU is too long")
  .regex(/^[A-Z0-9-]+$/, "SKU may contain letters, numbers and hyphens");

export const priceSchema = z
  .string()
  .trim()
  .regex(/^\d{1,5}(\.\d{1,2})?$/, "Enter a price like 48 or 48.00")
  .transform((value) => parsePriceToMinor(value) ?? 0)
  .refine((minor) => minor > 0, "Price must be greater than zero")
  .refine((minor) => minor <= 10_000_000, "Price is too large");

const imageUrlSchema = z
  .string()
  .trim()
  .max(500)
  .optional()
  .default("")
  .refine(
    (value) =>
      value === "" ||
      /^\/products\/[a-z0-9-]+\.svg$/.test(value) ||
      /^\/uploads\/[a-f0-9]{32}\.(png|jpg|webp)$/.test(value),
    "Image must be an uploaded file or a bundled illustration",
  );

const productFields = {
  name: trimmed(2, 120, "Name"),
  slug: slugSchema,
  sku: skuSchema,
  description: trimmed(10, 2000, "Description"),
  price: priceSchema,
  categoryId: z.string().uuid("Choose a category"),
  imageUrl: imageUrlSchema,
  active: z.boolean().default(true),
  featured: z.boolean().default(false),
};

export const productCreateSchema = z.object({
  ...productFields,
  stock: z.coerce
    .number()
    .int("Stock must be a whole number")
    .min(0, "Stock cannot be negative")
    .max(100_000, "Stock is too large"),
});

export const productUpdateSchema = z.object(productFields);

export const stockAdjustmentSchema = z.object({
  delta: z.coerce
    .number()
    .int("Adjustment must be a whole number")
    .min(-100_000)
    .max(100_000)
    .refine((value) => value !== 0, "Adjustment cannot be zero"),
  reason: trimmed(2, 120, "Reason"),
});

export const orderActionSchema = z.object({
  action: z.enum(["start_fulfillment", "ship", "deliver", "cancel", "refund"]),
});

export const mockPaySchema = z.object({
  cardNumber: z
    .string()
    .trim()
    .transform((value) => value.replace(/[\s-]/g, ""))
    .pipe(z.string().regex(/^\d{12,19}$/, "Enter a test card number")),
  expiry: z
    .string()
    .trim()
    .regex(/^(0[1-9]|1[0-2])\/\d{2}$/, "Use MM/YY"),
  cvc: z.string().trim().regex(/^\d{3,4}$/, "CVC must be 3 or 4 digits"),
  nameOnCard: trimmed(2, 80, "Name on card"),
});

export const mockCancelSchema = z.object({
  action: z.literal("cancel"),
});

export const mockExpireSchema = z.object({
  action: z.literal("expire"),
});
