import "dotenv/config";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import {
  adminUsers,
  categories,
  orderItems,
  orders,
  orderStatusHistory,
  paymentSessions,
  products,
  stockAdjustments,
  type OrderStatus,
  type PaymentSessionStatus,
  type PaymentStatus,
  type ShippingAddress,
} from "../src/db/schema";
import { hashPassword } from "../src/lib/auth/password";
import { calculateTotals, parsePriceToMinor } from "../src/lib/money";

const PLACEHOLDER_PATTERN =
  /(replace[-_ ]?with|change[-_ ]?me|placeholder|your[-_ ]?(secret|password|webhook)|ci-only)/i;

const TABLES = [
  "webhook_events",
  "stock_adjustments",
  "order_status_history",
  "order_items",
  "payment_sessions",
  "orders",
  "admin_sessions",
  "admin_users",
  "products",
  "categories",
].join(", ");

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

type SeedProduct = {
  slug: string;
  name: string;
  sku: string;
  category: string;
  price: string;
  stock: number;
  reserved: number;
  featured: boolean;
  description: string;
};

const CATEGORY_SEEDS = [
  {
    name: "Home & Kitchen",
    slug: "home-kitchen",
    description: "Slow mornings and long dinners: honest materials for the heart of the home.",
  },
  {
    name: "Desk & Office",
    slug: "desk-office",
    description: "Quiet, sturdy tools that make the workday feel a little more considered.",
  },
  {
    name: "On the Go",
    slug: "on-the-go",
    description: "Carry-anything staples for market runs, trailheads and long weekends.",
  },
  {
    name: "Self-Care",
    slug: "self-care",
    description: "Small rituals for winding down, made from simple, gentle ingredients.",
  },
];

const PRODUCT_SEEDS: SeedProduct[] = [
  {
    slug: "stoneware-pour-over-set",
    name: "Stoneware Pour-Over Set",
    sku: "SK-HK-01",
    category: "home-kitchen",
    price: "48.00",
    stock: 14,
    reserved: 1,
    featured: true,
    description:
      "A hand-thrown stoneware dripper and glass carafe for slow, unhurried coffee. The ridged cone takes standard paper filters, and the glaze is a warm, speckled clay that looks better with every brew.",
  },
  {
    slug: "linen-table-runner",
    name: "Linen Table Runner",
    sku: "SK-HK-02",
    category: "home-kitchen",
    price: "32.00",
    stock: 9,
    reserved: 0,
    featured: false,
    description:
      "Stonewashed European linen with a hand-knotted fringe and a single rust stripe. It softens a weekday table and still looks right for a holiday spread. Machine washable, gets better with age.",
  },
  {
    slug: "copper-herb-scissors",
    name: "Copper Herb Scissors",
    sku: "SK-HK-03",
    category: "home-kitchen",
    price: "22.00",
    stock: 22,
    reserved: 0,
    featured: false,
    description:
      "Five pairs of micro-serrated blades snip cilantro, chives and basil in one pass. Solid copper-plated steel with comfortable loop handles and a small cleaning comb tucked into the gift box.",
  },
  {
    slug: "oak-desk-riser",
    name: "Oak Desk Riser",
    sku: "SK-DO-01",
    category: "desk-office",
    price: "64.00",
    stock: 6,
    reserved: 1,
    featured: true,
    description:
      "Raise your monitor to eye level and reclaim the space underneath. Solid white oak with hand-oiled edges, felt pads to protect the desk, and a generous shelf for a keyboard, notebook or a small plant.",
  },
  {
    slug: "grid-notebook-trio",
    name: "Grid Notebook Trio",
    sku: "SK-DO-02",
    category: "desk-office",
    price: "18.00",
    stock: 40,
    reserved: 0,
    featured: false,
    description:
      "Three pocket-sized notebooks — moss, clay and honey — with 64 pages of 5 mm grid and a sturdy sewn binding. Lay-flat pages, a back pocket and a colorful elastic band on each.",
  },
  {
    slug: "brass-task-lamp",
    name: "Brass Task Lamp",
    sku: "SK-DO-03",
    category: "desk-office",
    price: "89.00",
    stock: 4,
    reserved: 0,
    featured: false,
    description:
      "A weighted brass base and articulated arm put warm light exactly where you need it. The adjustable shade takes a standard LED bulb, and the finish develops a soft patina with use.",
  },
  {
    slug: "canvas-utility-tote",
    name: "Canvas Utility Tote",
    sku: "SK-OG-01",
    category: "on-the-go",
    price: "42.00",
    stock: 18,
    reserved: 0,
    featured: true,
    description:
      "Sixteen-ounce cotton canvas, boxed corners and long webbing handles that sit comfortably on the shoulder. A rust patch pocket keeps keys and cards in reach; the base is reinforced for books and groceries.",
  },
  {
    slug: "trail-flask-750ml",
    name: "Trail Flask 750ml",
    sku: "SK-OG-02",
    category: "on-the-go",
    price: "28.00",
    stock: 3,
    reserved: 0,
    featured: false,
    description:
      "Double-wall stainless steel keeps drinks cold for 24 hours or hot for 12. A wide mouth fits ice cubes, the leak-proof cap has a carry loop, and the powder-coated band is easy to grip with gloves.",
  },
  {
    slug: "packable-picnic-blanket",
    name: "Packable Picnic Blanket",
    sku: "SK-OG-03",
    category: "on-the-go",
    price: "54.00",
    stock: 11,
    reserved: 0,
    featured: false,
    description:
      "A water-resistant-backed plaid blanket that folds into its own carry roll with a moss-green strap. Big enough for four at the park, light enough to forget it's in the basket.",
  },
  {
    slug: "cedar-hand-balm",
    name: "Cedar Hand Balm",
    sku: "SK-SC-01",
    category: "self-care",
    price: "16.00",
    stock: 30,
    reserved: 0,
    featured: true,
    description:
      "A rich, fast-absorbing balm of shea butter, jojoba and cedarwood oil for hard-working hands. No synthetic fragrance, just a dry, woodsy scent that lingers for a few quiet minutes. 60 g glass jar.",
  },
  {
    slug: "cotton-spa-headband",
    name: "Cotton Spa Headband",
    sku: "SK-SC-02",
    category: "self-care",
    price: "12.00",
    stock: 0,
    reserved: 0,
    featured: false,
    description:
      "A plush, absorbent cotton-terry headband with a soft bow that keeps hair back during skincare and baths. Gentle elastic, no clips to dig in, machine washable in a laundry bag.",
  },
  {
    slug: "ceramic-incense-holder",
    name: "Ceramic Incense Holder",
    sku: "SK-SC-03",
    category: "self-care",
    price: "24.00",
    stock: 12,
    reserved: 0,
    featured: false,
    description:
      "A low, speckled ceramic dish that catches every bit of ash. The angled rest fits standard incense sticks, and the glazed interior wipes clean in seconds. A calm little object even when unlit.",
  },
];

type SeedOrder = {
  orderNumber: string;
  email: string;
  customerName: string;
  phone?: string;
  address: ShippingAddress;
  items: { slug: string; quantity: number }[];
  createdAt: Date;
  expiresAt?: Date;
  history: { status: OrderStatus; note: string; at: Date }[];
  sessionStatus: PaymentSessionStatus;
  paymentStatus: PaymentStatus;
  stockReserved: boolean;
  cancelReason?: string;
  sessionFailure?: { code: string; message: string };
};

const HERO_ADDRESSES: ShippingAddress[] = [
  {
    addressLine1: "742 Maple Grove Avenue",
    city: "Portland",
    region: "OR",
    postalCode: "97205",
    country: "US",
  },
  {
    addressLine1: "1180 Juniper Lane",
    addressLine2: "Apt 4B",
    city: "Austin",
    region: "TX",
    postalCode: "78702",
    country: "US",
  },
  {
    addressLine1: "35 Harbor View Street",
    city: "Chicago",
    region: "IL",
    postalCode: "60611",
    country: "US",
  },
  {
    addressLine1: "902 Birchwood Court",
    city: "Asheville",
    region: "NC",
    postalCode: "28801",
    country: "US",
  },
];

function timeline(entries: [OrderStatus, string, number][]): {
  status: OrderStatus;
  note: string;
  at: Date;
}[] {
  return entries.map(([status, note, offsetMs]) => ({
    status,
    note,
    at: new Date(offsetMs),
  }));
}

function buildOrders(now: number): SeedOrder[] {
  return [
    {
      orderNumber: "SK-7D4A19C2",
      email: "avery.brooks@example.com",
      customerName: "Avery Brooks",
      address: HERO_ADDRESSES[0],
      items: [
        { slug: "stoneware-pour-over-set", quantity: 1 },
        { slug: "linen-table-runner", quantity: 1 },
        { slug: "cedar-hand-balm", quantity: 2 },
      ],
      createdAt: new Date(now - 6 * DAY - 3 * HOUR),
      history: timeline([
        ["pending_payment", "Order created — awaiting payment (stock reserved)", now - 6 * DAY - 3 * HOUR],
        ["paid", "Payment confirmed by signed webhook — stock decremented", now - 6 * DAY - 3 * HOUR + 2 * MINUTE],
        ["fulfilling", "Picking and packing started", now - 5 * DAY - 6 * HOUR],
        ["shipped", "Order handed to carrier", now - 5 * DAY + 4 * HOUR],
        ["delivered", "Order delivered to customer", now - 3 * DAY],
      ]),
      sessionStatus: "paid",
      paymentStatus: "paid",
      stockReserved: false,
    },
    {
      orderNumber: "SK-2B8E53F0",
      email: "jordan.lane@example.com",
      customerName: "Jordan Lane",
      address: HERO_ADDRESSES[1],
      items: [
        { slug: "canvas-utility-tote", quantity: 1 },
        { slug: "trail-flask-750ml", quantity: 1 },
      ],
      createdAt: new Date(now - 2 * DAY - 2 * HOUR),
      history: timeline([
        ["pending_payment", "Order created — awaiting payment (stock reserved)", now - 2 * DAY - 2 * HOUR],
        ["paid", "Payment confirmed by signed webhook — stock decremented", now - 2 * DAY - 2 * HOUR + 3 * MINUTE],
        ["fulfilling", "Picking and packing started", now - 2 * DAY + 4 * HOUR],
        ["shipped", "Order handed to carrier", now - 1 * DAY - 5 * HOUR],
      ]),
      sessionStatus: "paid",
      paymentStatus: "paid",
      stockReserved: false,
    },
    {
      orderNumber: "SK-9C1F6A47",
      email: "riley.parker@example.com",
      customerName: "Riley Parker",
      phone: "+1 555-0142",
      address: HERO_ADDRESSES[2],
      items: [
        { slug: "brass-task-lamp", quantity: 1 },
        { slug: "grid-notebook-trio", quantity: 2 },
      ],
      createdAt: new Date(now - 1 * DAY - 1 * HOUR),
      history: timeline([
        ["pending_payment", "Order created — awaiting payment (stock reserved)", now - 1 * DAY - 1 * HOUR],
        ["paid", "Payment confirmed by signed webhook — stock decremented", now - 1 * DAY - 1 * HOUR + 2 * MINUTE],
        ["fulfilling", "Picking and packing started", now - 5 * HOUR],
      ]),
      sessionStatus: "paid",
      paymentStatus: "paid",
      stockReserved: false,
    },
    {
      orderNumber: "SK-5E3D82B6",
      email: "casey.morgan@example.com",
      customerName: "Casey Morgan",
      address: HERO_ADDRESSES[3],
      items: [
        { slug: "oak-desk-riser", quantity: 1 },
        { slug: "canvas-utility-tote", quantity: 1 },
        { slug: "ceramic-incense-holder", quantity: 1 },
      ],
      createdAt: new Date(now - 5 * HOUR),
      history: timeline([
        ["pending_payment", "Order created — awaiting payment (stock reserved)", now - 5 * HOUR],
        ["paid", "Payment confirmed by signed webhook — stock decremented", now - 5 * HOUR + 2 * MINUTE],
      ]),
      sessionStatus: "paid",
      paymentStatus: "paid",
      stockReserved: false,
    },
    {
      orderNumber: "SK-A06C47D1",
      email: "taylor.reed@example.com",
      customerName: "Taylor Reed",
      address: HERO_ADDRESSES[0],
      items: [
        { slug: "copper-herb-scissors", quantity: 1 },
        { slug: "cedar-hand-balm", quantity: 1 },
      ],
      createdAt: new Date(now - 2 * HOUR),
      history: timeline([
        ["pending_payment", "Order created — awaiting payment (stock reserved)", now - 2 * HOUR],
        ["paid", "Payment confirmed by signed webhook — stock decremented", now - 2 * HOUR + 2 * MINUTE],
      ]),
      sessionStatus: "paid",
      paymentStatus: "paid",
      stockReserved: false,
    },
    {
      orderNumber: "SK-3F90B25E",
      email: "morgan.ellis@example.com",
      customerName: "Morgan Ellis",
      address: HERO_ADDRESSES[1],
      items: [
        { slug: "stoneware-pour-over-set", quantity: 1 },
        { slug: "oak-desk-riser", quantity: 1 },
      ],
      createdAt: new Date(now - 8 * MINUTE),
      expiresAt: new Date(now + 30 * MINUTE),
      history: timeline([
        ["pending_payment", "Order created — awaiting payment (stock reserved)", now - 8 * MINUTE],
      ]),
      sessionStatus: "pending",
      paymentStatus: "pending",
      stockReserved: true,
    },
    {
      orderNumber: "SK-8B25E7A3",
      email: "quinn.harper@example.com",
      customerName: "Quinn Harper",
      address: HERO_ADDRESSES[2],
      items: [
        { slug: "packable-picnic-blanket", quantity: 1 },
        { slug: "trail-flask-750ml", quantity: 1 },
      ],
      createdAt: new Date(now - 3 * DAY - 2 * HOUR),
      history: timeline([
        ["pending_payment", "Order created — awaiting payment (stock reserved)", now - 3 * DAY - 2 * HOUR],
        ["cancelled", "Payment failed — reserved stock released", now - 3 * DAY - 2 * HOUR + 4 * MINUTE],
      ]),
      sessionStatus: "failed",
      paymentStatus: "failed",
      stockReserved: false,
      cancelReason: "payment_failed",
      sessionFailure: {
        code: "card_declined",
        message: "The card was declined by the issuer (demo scenario).",
      },
    },
    {
      orderNumber: "SK-C48A17F9",
      email: "sam.whitaker@example.com",
      customerName: "Sam Whitaker",
      address: HERO_ADDRESSES[3],
      items: [
        { slug: "linen-table-runner", quantity: 1 },
        { slug: "grid-notebook-trio", quantity: 1 },
      ],
      createdAt: new Date(now - 4 * DAY - 1 * HOUR),
      history: timeline([
        ["pending_payment", "Order created — awaiting payment (stock reserved)", now - 4 * DAY - 1 * HOUR],
        ["paid", "Payment confirmed by signed webhook — stock decremented", now - 4 * DAY - 1 * HOUR + 2 * MINUTE],
        ["fulfilling", "Picking and packing started", now - 4 * DAY + 5 * HOUR],
        ["refunded", "Refund issued via mock provider — stock returned to shelf", now - 3 * DAY],
      ]),
      sessionStatus: "paid",
      paymentStatus: "refunded",
      stockReserved: false,
    },
  ];
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is not set");
  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD;
  if (!adminEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail)) {
    throw new Error("ADMIN_EMAIL must be set to a valid email address");
  }
  if (!adminPassword || adminPassword.length < 8 || PLACEHOLDER_PATTERN.test(adminPassword)) {
    throw new Error(
      "ADMIN_PASSWORD must be set to a non-placeholder value of at least 8 characters",
    );
  }

  const pool = new Pool({ connectionString: databaseUrl, max: 2 });
  const db = drizzle(pool);

  try {
    const passwordHash = await hashPassword(adminPassword);
    const now = Date.now();
    const publicBaseUrl = (process.env.APP_URL ?? "http://localhost:3001").replace(/\/+$/, "");

    await pool.query(`TRUNCATE TABLE ${TABLES} RESTART IDENTITY CASCADE`);

    await db.transaction(async (tx) => {
      const nowDate = new Date(now);
      await tx.insert(adminUsers).values({
        email: adminEmail,
        passwordHash,
        role: "admin",
        createdAt: nowDate,
        updatedAt: nowDate,
      });

      const insertedCategories = await tx
        .insert(categories)
        .values(
          CATEGORY_SEEDS.map((category) => ({
            ...category,
            createdAt: nowDate,
          })),
        )
        .returning();
      const categoryBySlug = new Map(insertedCategories.map((category) => [category.slug, category]));

      const productRows = PRODUCT_SEEDS.map((seed, index) => {
        const category = categoryBySlug.get(seed.category);
        const priceMinor = parsePriceToMinor(seed.price);
        if (!category) throw new Error(`Unknown category for ${seed.slug}`);
        if (!priceMinor) throw new Error(`Invalid price for ${seed.slug}`);
        return {
          categoryId: category.id,
          name: seed.name,
          slug: seed.slug,
          sku: seed.sku,
          description: seed.description,
          priceMinor,
          currency: "USD",
          stock: seed.stock,
          reserved: seed.reserved,
          imageUrl: `/products/${seed.slug}.svg`,
          active: true,
          featured: seed.featured,
          createdAt: new Date(now - (PRODUCT_SEEDS.length - index) * 3 * DAY),
          updatedAt: nowDate,
        };
      });
      const insertedProducts = await tx.insert(products).values(productRows).returning();
      const productBySlug = new Map(insertedProducts.map((product) => [product.slug, product]));

      await tx.insert(stockAdjustments).values(
        insertedProducts.map((product) => ({
          productId: product.id,
          delta: product.stock + product.reserved,
          reason: "Seed opening stock",
          createdAt: new Date(now - 12 * DAY),
        })),
      );

      for (const seedOrder of buildOrders(now)) {
        const orderId = randomUUID();
        const publicToken = randomBytes(24).toString("base64url");
        const lines = seedOrder.items.map((item) => {
          const product = productBySlug.get(item.slug);
          if (!product) throw new Error(`Unknown product in seed order: ${item.slug}`);
          return {
            productId: product.id,
            productName: product.name,
            productSlug: product.slug,
            imageUrl: product.imageUrl,
            unitPriceMinor: product.priceMinor,
            quantity: item.quantity,
            lineTotalMinor: product.priceMinor * item.quantity,
          };
        });
        const subtotalMinor = lines.reduce((sum, line) => sum + line.lineTotalMinor, 0);
        const totals = calculateTotals(subtotalMinor);

        const times = new Map(seedOrder.history.map((entry) => [entry.status, entry.at]));
        const lastAt = seedOrder.history[seedOrder.history.length - 1].at;
        const createdAt = seedOrder.createdAt;
        const providerSessionId = `mps_${randomBytes(24).toString("base64url")}`;
        const sessionCreatedAt = new Date(createdAt.getTime() + 1500);
        const sessionExpiresAt =
          seedOrder.expiresAt ?? new Date(createdAt.getTime() + 30 * MINUTE);
        const refundId =
          seedOrder.paymentStatus === "refunded"
            ? `mrf_${createHash("sha256")
                .update(`refund:${orderId}:${totals.totalMinor}:USD`)
                .digest("hex")
                .slice(0, 20)}`
            : undefined;

        await tx.insert(orders).values({
          id: orderId,
          orderNumber: seedOrder.orderNumber,
          publicToken,
          email: seedOrder.email,
          customerName: seedOrder.customerName,
          phone: seedOrder.phone ?? null,
          shippingAddress: seedOrder.address,
          subtotalMinor: totals.subtotalMinor,
          shippingMinor: totals.shippingMinor,
          totalMinor: totals.totalMinor,
          currency: "USD",
          status: seedOrder.history[seedOrder.history.length - 1].status,
          paymentStatus: seedOrder.paymentStatus,
          paymentProvider: "mock",
          paymentSessionId: providerSessionId,
          stockReserved: seedOrder.stockReserved,
          cancelReason: seedOrder.cancelReason ?? null,
          refundId: refundId ?? null,
          paymentExpiresAt: sessionExpiresAt,
          paidAt: times.get("paid") ?? null,
          fulfillingAt: times.get("fulfilling") ?? null,
          shippedAt: times.get("shipped") ?? null,
          deliveredAt: times.get("delivered") ?? null,
          cancelledAt: times.get("cancelled") ?? null,
          refundedAt: times.get("refunded") ?? null,
          createdAt,
          updatedAt: lastAt,
        });

        await tx.insert(orderItems).values(
          lines.map((line) => ({
            orderId,
            ...line,
          })),
        );

        await tx.insert(orderStatusHistory).values(
          seedOrder.history.map((entry, index) => ({
            orderId,
            fromStatus: index === 0 ? null : seedOrder.history[index - 1].status,
            toStatus: entry.status,
            note: entry.note,
            createdAt: entry.at,
          })),
        );

        await tx.insert(paymentSessions).values({
          orderId,
          provider: "mock",
          providerSessionId,
          amountMinor: totals.totalMinor,
          currency: "USD",
          status: seedOrder.sessionStatus,
          returnUrl: `${publicBaseUrl}/order/${publicToken}`,
          expiresAt: sessionExpiresAt,
          failureCode: seedOrder.sessionFailure?.code ?? null,
          failureMessage: seedOrder.sessionFailure?.message ?? null,
          createdAt: sessionCreatedAt,
          completedAt:
            seedOrder.sessionStatus === "pending"
              ? null
              : new Date(sessionCreatedAt.getTime() + 2 * MINUTE),
        });
      }
    });

    const orderCount = buildOrders(now).length;
    console.log("Seed complete.");
    console.log(`  Admin login: ${adminEmail} (password from ADMIN_PASSWORD)`);
    console.log(`  Categories: ${CATEGORY_SEEDS.length}`);
    console.log(`  Products: ${PRODUCT_SEEDS.length} (${PRODUCT_SEEDS.filter((p) => p.featured).length} featured, 1 sold out, 3 low stock)`);
    console.log(`  Orders: ${orderCount} across all lifecycle states`);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
