import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  CreditCard,
  ExternalLink,
  MapPin,
  Package,
  ShieldAlert,
  UserRound,
} from "lucide-react";
import { OrderActions } from "@/components/admin/order-actions";
import { OrderStatusBadge, PaymentStatusBadge } from "@/components/order-status-badge";
import { ProductImage } from "@/components/product-image";
import type { PaymentSessionStatus } from "@/db/schema";
import { formatDateTime } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { expireStaleOrders } from "@/lib/orders/payments";
import { getAdminOrder } from "@/lib/orders/queries";
import { STATUS_LABELS } from "@/lib/orders/state-machine";

export const metadata: Metadata = { title: "Order · Admin" };

type PageProps = { params: Promise<{ id: string }> };

const SESSION_LABELS: Record<PaymentSessionStatus, string> = {
  pending: "Pending",
  paid: "Paid",
  failed: "Failed",
  cancelled: "Cancelled",
  expired: "Expired",
};

const CANCEL_REASON_LABELS: Record<string, string> = {
  payment_failed: "Payment failed",
  payment_cancelled: "Cancelled by customer on payment page",
  payment_expired: "Payment session expired",
  payment_session_failed: "Could not open payment session",
  admin_cancelled: "Cancelled by admin",
};

function PaymentSessionDetails({ session }: { session: NonNullable<Awaited<ReturnType<typeof getAdminOrder>>>["session"] }) {
  if (!session) {
    return <p className="mt-3 text-xs text-ink-soft">No payment session was created for this order.</p>;
  }
  return (
    <dl className="mt-3 space-y-2.5 text-sm">
      <div className="flex items-center justify-between gap-3">
        <dt className="text-ink-soft">Session status</dt>
        <dd className="font-bold">{SESSION_LABELS[session.status]}</dd>
      </div>
      <div className="flex items-center justify-between gap-3">
        <dt className="text-ink-soft">Session ID</dt>
        <dd className="min-w-0 truncate font-mono text-[11px] font-bold" title={session.providerSessionId}>
          {session.providerSessionId}
        </dd>
      </div>
      <div className="flex items-center justify-between gap-3">
        <dt className="text-ink-soft">Amount</dt>
        <dd className="font-bold">{formatMoney(session.amountMinor, session.currency)}</dd>
      </div>
      <div className="flex items-center justify-between gap-3">
        <dt className="text-ink-soft">Opened</dt>
        <dd className="text-xs font-semibold">{formatDateTime(session.createdAt)}</dd>
      </div>
      <div className="flex items-center justify-between gap-3">
        <dt className="text-ink-soft">Expires</dt>
        <dd className="text-xs font-semibold">{formatDateTime(session.expiresAt)}</dd>
      </div>
      {session.completedAt && (
        <div className="flex items-center justify-between gap-3">
          <dt className="text-ink-soft">Completed</dt>
          <dd className="text-xs font-semibold">{formatDateTime(session.completedAt)}</dd>
        </div>
      )}
      {session.failureCode && (
        <div className="flex items-center justify-between gap-3">
          <dt className="text-ink-soft">Failure code</dt>
          <dd className="font-mono text-xs font-bold">{session.failureCode}</dd>
        </div>
      )}
      {session.failureMessage && (
        <div className="rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
          {session.failureMessage}
        </div>
      )}
    </dl>
  );
}

export default async function AdminOrderDetailPage({ params }: PageProps) {
  const { id } = await params;
  await expireStaleOrders();
  const data = await getAdminOrder(id);
  if (!data) notFound();

  const { order, items, history, session } = data;
  const address = order.shippingAddress;

  const milestones: { label: string; at: Date | null }[] = [
    { label: "Placed", at: order.createdAt },
    { label: "Paid", at: order.paidAt },
    { label: "Fulfilling", at: order.fulfillingAt },
    { label: "Shipped", at: order.shippedAt },
    { label: "Delivered", at: order.deliveredAt },
    { label: "Cancelled", at: order.cancelledAt },
    { label: "Refunded", at: order.refundedAt },
  ].filter((milestone) => milestone.at !== null);

  return (
    <div>
      <Link
        href="/admin/orders"
        className="focus-ring inline-flex items-center gap-1.5 rounded-lg text-xs font-bold uppercase tracking-[0.14em] text-ink-soft transition hover:text-ink"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        Orders
      </Link>

      <div className="mt-3 flex flex-wrap items-start justify-between gap-5">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-mono text-3xl font-bold tracking-tight sm:text-4xl">{order.orderNumber}</h1>
            <OrderStatusBadge status={order.status} />
            <PaymentStatusBadge status={order.paymentStatus} />
          </div>
          <p className="mt-2 text-sm text-ink-soft">
            Placed {formatDateTime(order.createdAt)} · {items.reduce((sum, item) => sum + item.quantity, 0)} item
            {items.reduce((sum, item) => sum + item.quantity, 0) === 1 ? "" : "s"} · {" "}
            <span className="font-bold text-ink">{formatMoney(order.totalMinor, order.currency)}</span>
          </p>
        </div>
        <Link
          href={`/order/${order.publicToken}`}
          target="_blank"
          className="btn-ghost focus-ring border-ink/15 bg-cream px-4 py-2 text-xs"
        >
          Customer view
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      <section className="mt-7 rounded-[1.5rem] border border-line/80 bg-cream p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-semibold tracking-tight">Next steps</h2>
            <p className="mt-1 text-xs text-ink-soft">
              Current state: <span className="font-bold text-ink">{STATUS_LABELS[order.status]}</span>. Only valid transitions are offered; the server re-validates every action.
            </p>
          </div>
        </div>
        <div className="mt-4">
          <OrderActions
            orderId={order.id}
            orderNumber={order.orderNumber}
            status={order.status}
            totalLabel={formatMoney(order.totalMinor, order.currency)}
          />
        </div>
      </section>

      <div className="mt-6 grid gap-6 xl:grid-cols-12">
        <div className="space-y-6 xl:col-span-7">
          <section className="rounded-[1.5rem] border border-line/80 bg-cream p-6">
            <div className="flex items-center gap-2.5">
              <Package className="h-[18px] w-[18px] text-clay" aria-hidden="true" />
              <h2 className="font-display text-xl font-semibold tracking-tight">Items</h2>
            </div>
            <ul className="mt-4 divide-y divide-line/70">
              {items.map((item) => (
                <li key={item.id} className="flex items-center gap-4 py-3.5 first:pt-1 last:pb-1">
                  <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-line/70 bg-mist">
                    <ProductImage src={item.imageUrl} alt={item.productName} className="h-full w-full object-cover" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold">{item.productName}</p>
                    <p className="mt-0.5 text-xs text-ink-soft">
                      {formatMoney(item.unitPriceMinor, order.currency)} × {item.quantity}
                      <span className="font-mono"> · {item.productSlug}</span>
                    </p>
                  </div>
                  <p className="text-sm font-extrabold">{formatMoney(item.lineTotalMinor, order.currency)}</p>
                </li>
              ))}
            </ul>
            <dl className="mt-4 space-y-2 border-t border-line pt-4 text-sm">
              <div className="flex justify-between">
                <dt className="text-ink-soft">Subtotal</dt>
                <dd className="font-bold">{formatMoney(order.subtotalMinor, order.currency)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-soft">Shipping</dt>
                <dd className="font-bold">
                  {order.shippingMinor === 0 ? "Free" : formatMoney(order.shippingMinor, order.currency)}
                </dd>
              </div>
              <div className="flex justify-between border-t border-line pt-2.5 text-base">
                <dt className="font-extrabold">Total</dt>
                <dd className="font-extrabold">{formatMoney(order.totalMinor, order.currency)}</dd>
              </div>
            </dl>
          </section>

          <section className="rounded-[1.5rem] border border-line/80 bg-cream p-6">
            <h2 className="font-display text-xl font-semibold tracking-tight">Timeline</h2>
            <ol className="mt-5 space-y-5">
              {history.map((entry, index) => (
                <li key={entry.id} className="relative flex gap-4">
                  <div className="flex flex-col items-center">
                    <span
                      className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${
                        index === history.length - 1 ? "bg-clay" : "bg-ink/25"
                      }`}
                    />
                    {index < history.length - 1 && <span className="mt-1 w-px flex-1 bg-line" />}
                  </div>
                  <div className="pb-1">
                    <p className="text-sm font-bold">{entry.note}</p>
                    <p className="mt-0.5 text-xs text-ink-soft">
                      {entry.fromStatus
                        ? `${STATUS_LABELS[entry.fromStatus as keyof typeof STATUS_LABELS] ?? entry.fromStatus} → `
                        : ""}
                      {STATUS_LABELS[entry.toStatus as keyof typeof STATUS_LABELS] ?? entry.toStatus}
                      {" · "}
                      {formatDateTime(entry.createdAt)}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <div className="space-y-6 xl:col-span-5">
          <section className="rounded-[1.5rem] border border-line/80 bg-cream p-6">
            <div className="flex items-center gap-2.5">
              <UserRound className="h-[18px] w-[18px] text-clay" aria-hidden="true" />
              <h2 className="font-display text-xl font-semibold tracking-tight">Customer</h2>
            </div>
            <dl className="mt-4 space-y-2 text-sm">
              <div>
                <dt className="text-xs font-bold uppercase tracking-[0.1em] text-ink-soft">Name</dt>
                <dd className="mt-0.5 font-bold">{order.customerName}</dd>
              </div>
              <div>
                <dt className="text-xs font-bold uppercase tracking-[0.1em] text-ink-soft">Email</dt>
                <dd className="mt-0.5 break-all font-semibold">{order.email}</dd>
              </div>
              {order.phone && (
                <div>
                  <dt className="text-xs font-bold uppercase tracking-[0.1em] text-ink-soft">Phone</dt>
                  <dd className="mt-0.5 font-semibold">{order.phone}</dd>
                </div>
              )}
            </dl>

            <div className="mt-5 border-t border-line pt-5">
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-clay" aria-hidden="true" />
                <h3 className="text-xs font-bold uppercase tracking-[0.12em] text-ink-soft">Shipping address</h3>
              </div>
              <address className="mt-2.5 text-sm not-italic leading-relaxed text-ink-soft">
                <p>{address.addressLine1}</p>
                {address.addressLine2 && <p>{address.addressLine2}</p>}
                <p>
                  {address.city}, {address.region} {address.postalCode}
                </p>
                <p>{address.country}</p>
              </address>
            </div>
          </section>

          <section className="rounded-[1.5rem] border border-line/80 bg-cream p-6">
            <div className="flex items-center gap-2.5">
              <CreditCard className="h-[18px] w-[18px] text-clay" aria-hidden="true" />
              <h2 className="font-display text-xl font-semibold tracking-tight">Payment &amp; stock</h2>
            </div>
            <dl className="mt-4 space-y-2.5 text-sm">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-ink-soft">Provider</dt>
                <dd className="font-bold">{order.paymentProvider === "mock" ? "MockPay (DEMO)" : order.paymentProvider}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-ink-soft">Stock reserved</dt>
                <dd className="font-bold">{order.stockReserved ? `Yes · until ${formatDateTime(order.paymentExpiresAt)}` : "No"}</dd>
              </div>
              {order.cancelReason && (
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-ink-soft">Cancel reason</dt>
                  <dd className="text-right text-xs font-bold">
                    {CANCEL_REASON_LABELS[order.cancelReason] ?? order.cancelReason}
                    <span className="block font-mono text-[10px] font-medium text-ink-soft">{order.cancelReason}</span>
                  </dd>
                </div>
              )}
              {order.refundId && (
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-ink-soft">Refund ID</dt>
                  <dd className="min-w-0 truncate font-mono text-[11px] font-bold" title={order.refundId}>{order.refundId}</dd>
                </div>
              )}
            </dl>
            <p className="mt-4 text-xs font-bold uppercase tracking-[0.12em] text-ink-soft">Payment session</p>
            <PaymentSessionDetails session={session} />
          </section>

          {milestones.length > 0 && (
            <section className="rounded-[1.5rem] border border-line/80 bg-cream p-6">
              <div className="flex items-center gap-2.5">
                <ShieldAlert className="h-[18px] w-[18px] text-clay" aria-hidden="true" />
                <h2 className="font-display text-xl font-semibold tracking-tight">Milestones</h2>
              </div>
              <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                {milestones.map((milestone) => (
                  <div key={milestone.label}>
                    <dt className="text-xs font-bold uppercase tracking-[0.1em] text-ink-soft">{milestone.label}</dt>
                    <dd className="mt-0.5 text-xs font-semibold">{formatDateTime(milestone.at)}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
