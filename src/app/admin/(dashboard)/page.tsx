import {
  ArrowRight,
  ArrowUpRight,
  Clock,
  DollarSign,
  Package,
  Plus,
  ShoppingBag,
  TriangleAlert,
} from "lucide-react";
import Link from "next/link";
import { desc } from "drizzle-orm";
import { OrderStatusBadge } from "@/components/order-status-badge";
import { getDb } from "@/db";
import { orders, products } from "@/db/schema";
import { formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { PAID_STATUSES } from "@/lib/orders/state-machine";
import { availableStock } from "@/lib/products";

function compactMoney(minor: number): string {
  if (minor === 0) return "$0";
  if (minor >= 100_000) return `$${(minor / 100_000).toFixed(1)}k`;
  return formatMoney(minor);
}

export default async function AdminDashboardPage() {
  const [orderRows, productRows] = await Promise.all([
    getDb().select().from(orders).orderBy(desc(orders.createdAt)),
    getDb().select().from(products).orderBy(desc(products.featured)),
  ]);

  const paidSet = new Set<string>(PAID_STATUSES);
  const grossRevenueMinor = orderRows
    .filter((order) => paidSet.has(order.status))
    .reduce((sum, order) => sum + order.totalMinor, 0);
  const awaitingPayment = orderRows.filter((order) => order.status === "pending_payment").length;
  const activeProducts = productRows.filter((product) => product.active);
  const lowStock = activeProducts
    .map((product) => ({ ...product, available: availableStock(product) }))
    .filter((product) => product.available <= 5)
    .sort((a, b) => a.available - b.available)
    .slice(0, 5);

  const recentOrders = orderRows.slice(0, 6);

  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const days = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(today);
    day.setUTCDate(today.getUTCDate() - (6 - index));
    return day;
  });
  const weekdayFormat = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" });
  const buckets = days.map((day) => {
    const key = day.toISOString().slice(0, 10);
    const totalMinor = orderRows
      .filter((order) => {
        if (!paidSet.has(order.status)) return false;
        const stamp = order.paidAt ?? order.createdAt;
        return stamp.toISOString().slice(0, 10) === key;
      })
      .reduce((sum, order) => sum + order.totalMinor, 0);
    return { key, label: weekdayFormat.format(day), totalMinor };
  });
  const maxDayMinor = Math.max(1, ...buckets.map((bucket) => bucket.totalMinor));

  const stats = [
    {
      label: "Gross paid revenue",
      value: formatMoney(grossRevenueMinor),
      hint: "Paid, fulfilling, shipped & delivered",
      Icon: DollarSign,
      tone: "bg-moss text-cream",
    },
    {
      label: "Total orders",
      value: String(orderRows.length),
      hint: `${orderRows.filter((order) => order.status === "refunded").length} refunded`,
      Icon: ShoppingBag,
      tone: "bg-clay text-white",
    },
    {
      label: "Awaiting payment",
      value: String(awaitingPayment),
      hint: "Stock reserved, session open",
      Icon: Clock,
      tone: "bg-honey text-ink",
    },
    {
      label: "Active products",
      value: String(activeProducts.length),
      hint: `${lowStock.filter((product) => product.available <= 0).length} sold out · ${lowStock.length} low`,
      Icon: Package,
      tone: "bg-sage text-moss-deep",
    },
  ];

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div>
          <p className="eyebrow text-clay">Overview</p>
          <h1 className="mt-2 font-display text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
            The shop at a glance.
          </h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-soft">
            Live figures straight from PostgreSQL. This is a demo store, so every
            dollar here is pretend — and every state transition is real.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Link href="/admin/products/new" className="btn-primary focus-ring">
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add product
          </Link>
          <Link href="/admin/orders" className="btn-ghost focus-ring border-ink/15 bg-cream">
            View orders
          </Link>
        </div>
      </div>

      <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map(({ label, value, hint, Icon, tone }) => (
          <div key={label} className="rounded-[1.5rem] border border-line/80 bg-cream p-5">
            <div className="flex items-start justify-between gap-3">
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-ink-soft">
                {label}
              </p>
              <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${tone}`}>
                <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-4 font-display text-4xl font-semibold tracking-tight">{value}</p>
            <p className="mt-1.5 text-xs font-medium text-ink-soft">{hint}</p>
          </div>
        ))}
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-12">
        <section className="rounded-[1.5rem] border border-line/80 bg-cream p-6 xl:col-span-7">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl font-semibold tracking-tight">Paid revenue, last 7 days</h2>
              <p className="mt-1 text-xs text-ink-soft">
                Orders that reached paid or beyond, bucketed by payment date (UTC).
              </p>
            </div>
            <p className="font-display text-2xl font-semibold">{compactMoney(buckets.reduce((sum, bucket) => sum + bucket.totalMinor, 0))}</p>
          </div>

          <div className="mt-7 flex h-52 items-end gap-2.5 sm:gap-4">
            {buckets.map((bucket, index) => {
              const heightPercent =
                bucket.totalMinor > 0
                  ? Math.max(10, Math.round((bucket.totalMinor / maxDayMinor) * 100))
                  : 4;
              return (
                <div key={bucket.key} className="flex h-full flex-1 flex-col items-center justify-end gap-2">
                  <span className="text-[10px] font-extrabold text-ink-soft">
                    {bucket.totalMinor > 0 ? compactMoney(bucket.totalMinor) : "—"}
                  </span>
                  <div className="flex w-full flex-1 items-end justify-center">
                    <div
                      title={`${bucket.label}: ${formatMoney(bucket.totalMinor)}`}
                      className={`animate-bar w-full max-w-12 rounded-t-xl ${
                        index === buckets.length - 1 ? "bg-clay" : "bg-moss/80"
                      }`}
                      style={{ height: `${heightPercent}%`, animationDelay: `${index * 45}ms` }}
                    />
                  </div>
                  <span className="text-[11px] font-bold text-ink-soft">{bucket.label}</span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="rounded-[1.5rem] border border-line/80 bg-cream p-6 xl:col-span-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl font-semibold tracking-tight">Needs a restock</h2>
              <p className="mt-1 text-xs text-ink-soft">Available = on hand minus reserved.</p>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-clay-soft text-clay">
              <TriangleAlert className="h-[18px] w-[18px]" aria-hidden="true" />
            </span>
          </div>

          {lowStock.length === 0 ? (
            <p className="mt-6 rounded-2xl bg-sage/60 px-4 py-4 text-sm font-semibold text-moss-deep">
              Everything is comfortably stocked. Nice.
            </p>
          ) : (
            <ul className="mt-5 space-y-2">
              {lowStock.map((product) => (
                <li key={product.id}>
                  <Link
                    href={`/admin/products/${product.id}`}
                    className="focus-ring group flex items-center justify-between gap-3 rounded-2xl border border-line/70 bg-paper/50 px-4 py-3 transition hover:border-ink/25 hover:bg-paper"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold">{product.name}</p>
                      <p className="mt-0.5 text-xs text-ink-soft">
                        {product.stock} on hand · {product.reserved} reserved
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-extrabold ${
                        product.available <= 0
                          ? "bg-stone-200 text-stone-700"
                          : "bg-clay-soft text-clay"
                      }`}
                    >
                      {product.available <= 0 ? "Sold out" : `${product.available} left`}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <Link
            href="/admin/products"
            className="focus-ring mt-5 inline-flex items-center gap-1.5 rounded-lg text-sm font-bold text-ink underline decoration-clay decoration-2 underline-offset-4 hover:text-clay"
          >
            Manage inventory
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </section>
      </div>

      <section className="mt-6 overflow-hidden rounded-[1.5rem] border border-line/80 bg-cream">
        <div className="flex items-center justify-between gap-4 px-6 pb-2 pt-6">
          <div>
            <h2 className="font-display text-2xl font-semibold tracking-tight">Recent orders</h2>
            <p className="mt-1 text-xs text-ink-soft">Newest first. Click through for timeline and actions.</p>
          </div>
          <Link href="/admin/orders" className="focus-ring rounded-lg text-sm font-bold text-clay underline underline-offset-4">
            All orders
          </Link>
        </div>

        {recentOrders.length === 0 ? (
          <p className="px-6 pb-6 pt-4 text-sm text-ink-soft">No orders yet. Seed the demo data or place a test order.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="mt-2 w-full min-w-[680px] text-left text-sm">
              <thead className="border-y border-line/70 bg-paper/50 text-[11px] font-bold uppercase tracking-[0.1em] text-ink-soft">
                <tr>
                  <th className="px-6 py-3">Order</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-6 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {recentOrders.map((order) => (
                  <tr key={order.id} className="transition hover:bg-paper/40">
                    <td className="px-6 py-4 font-mono text-xs font-bold">{order.orderNumber}</td>
                    <td className="px-4 py-4">
                      <p className="font-bold">{order.customerName}</p>
                      <p className="text-xs text-ink-soft">{order.email}</p>
                    </td>
                    <td className="px-4 py-4 text-xs font-semibold text-ink-soft">{formatDate(order.createdAt)}</td>
                    <td className="px-4 py-4"><OrderStatusBadge status={order.status} /></td>
                    <td className="px-4 py-4 text-right font-extrabold">{formatMoney(order.totalMinor)}</td>
                    <td className="px-6 py-4 text-right">
                      <Link
                        href={`/admin/orders/${order.id}`}
                        aria-label={`View order ${order.orderNumber}`}
                        className="focus-ring inline-flex h-8 w-8 items-center justify-center rounded-full border border-line text-ink-soft transition hover:border-ink hover:text-ink"
                      >
                        <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
