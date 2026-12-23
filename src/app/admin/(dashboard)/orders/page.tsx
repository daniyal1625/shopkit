import type { Metadata } from "next";
import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { ArrowUpRight, Inbox } from "lucide-react";
import { OrderStatusBadge, PaymentStatusBadge } from "@/components/order-status-badge";
import { getDb } from "@/db";
import { orders, type OrderStatus } from "@/db/schema";
import { formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { ORDER_STATUSES, isOrderStatus } from "@/lib/orders/state-machine";

export const metadata: Metadata = { title: "Orders · Admin" };

const STATUS_TABS: { value: string; label: string }[] = [
  { value: "all", label: "All" },
  ...ORDER_STATUSES.map((status) => ({
    value: status,
    label: status === "pending_payment" ? "Awaiting payment" : status[0].toUpperCase() + status.slice(1),
  })),
];

type PageProps = {
  searchParams: Promise<{ status?: string | string[] }>;
};

export default async function AdminOrdersPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const rawStatus = typeof params.status === "string" ? params.status : undefined;
  const activeStatus: OrderStatus | null = isOrderStatus(rawStatus) ? rawStatus : null;

  const [countRows, filtered] = await Promise.all([
    getDb().select({ status: orders.status }).from(orders),
    activeStatus
      ? getDb()
          .select()
          .from(orders)
          .where(eq(orders.status, activeStatus))
          .orderBy(desc(orders.createdAt))
      : getDb().select().from(orders).orderBy(desc(orders.createdAt)),
  ]);

  const counts = new Map<string, number>();
  for (const row of countRows) {
    counts.set(row.status, (counts.get(row.status) ?? 0) + 1);
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div>
          <p className="eyebrow text-clay">Operations</p>
          <h1 className="mt-2 font-display text-4xl font-semibold tracking-tight sm:text-5xl">Orders</h1>
          <p className="mt-2 text-sm text-ink-soft">
            Every order, every state. Open one to advance fulfillment, cancel an unpaid order or issue a demo refund.
          </p>
        </div>
      </div>

      <nav aria-label="Filter orders by status" className="mt-7 flex flex-wrap gap-2">
        {STATUS_TABS.map((tab) => {
          const count = tab.value === "all" ? countRows.length : counts.get(tab.value) ?? 0;
          const active = tab.value === "all" ? activeStatus === null : activeStatus === tab.value;
          return (
            <Link
              key={tab.value}
              href={tab.value === "all" ? "/admin/orders" : `/admin/orders?status=${tab.value}`}
              aria-current={active ? "page" : undefined}
              className={`focus-ring inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold transition ${
                active
                  ? "border-ink bg-ink text-cream"
                  : "border-line bg-cream text-ink-soft hover:border-ink/35 hover:text-ink"
              }`}
            >
              {tab.label}
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                  active ? "bg-white/15 text-cream" : "bg-paper text-ink-soft"
                }`}
              >
                {count}
              </span>
            </Link>
          );
        })}
      </nav>

      <div className="mt-5 overflow-hidden rounded-[1.5rem] border border-line/80 bg-cream">
        {filtered.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <Inbox className="mx-auto h-9 w-9 text-ink-soft" aria-hidden="true" />
            <p className="mt-3 font-display text-xl font-semibold">
              {activeStatus ? "No orders in this state" : "No orders yet"}
            </p>
            <p className="mt-1 text-sm text-ink-soft">
              {activeStatus
                ? "Try another filter, or wait for the next checkout."
                : "Place a test order from the storefront or run the seed script."}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead className="border-b border-line/70 bg-paper/50 text-[11px] font-bold uppercase tracking-[0.1em] text-ink-soft">
                <tr>
                  <th className="px-6 py-3.5">Order</th>
                  <th className="px-4 py-3.5">Customer</th>
                  <th className="px-4 py-3.5">Placed</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-4 py-3.5">Payment</th>
                  <th className="px-4 py-3.5 text-right">Total</th>
                  <th className="px-6 py-3.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {filtered.map((order) => (
                  <tr key={order.id} className="transition hover:bg-paper/40">
                    <td className="px-6 py-4">
                      <Link
                        href={`/admin/orders/${order.id}`}
                        className="focus-ring rounded font-mono text-xs font-bold underline-offset-4 hover:underline"
                      >
                        {order.orderNumber}
                      </Link>
                    </td>
                    <td className="px-4 py-4">
                      <p className="font-bold">{order.customerName}</p>
                      <p className="text-xs text-ink-soft">{order.email}</p>
                    </td>
                    <td className="px-4 py-4 text-xs font-semibold text-ink-soft">
                      {formatDate(order.createdAt)}
                    </td>
                    <td className="px-4 py-4"><OrderStatusBadge status={order.status} /></td>
                    <td className="px-4 py-4"><PaymentStatusBadge status={order.paymentStatus} /></td>
                    <td className="px-4 py-4 text-right font-extrabold">{formatMoney(order.totalMinor)}</td>
                    <td className="px-6 py-4 text-right">
                      <Link
                        href={`/admin/orders/${order.id}`}
                        aria-label={`Open order ${order.orderNumber}`}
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
      </div>
    </div>
  );
}
