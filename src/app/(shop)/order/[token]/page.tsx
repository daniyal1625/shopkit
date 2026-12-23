import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  CreditCard,
  MapPin,
  RotateCcw,
  XCircle,
} from "lucide-react";
import { OrderStatusPoller } from "@/components/order-status-poller";
import { OrderStatusBadge, PaymentStatusBadge } from "@/components/order-status-badge";
import { ProductImage } from "@/components/product-image";
import type { Order, PaymentSession } from "@/db/schema";
import { formatDateTime } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { getOrderByPublicToken } from "@/lib/orders/queries";
import { expireStaleOrders } from "@/lib/orders/payments";
import { PAID_STATUSES, STATUS_LABELS } from "@/lib/orders/state-machine";

export const metadata: Metadata = {
  title: "Your order",
  robots: { index: false, follow: false },
};

type OrderPageProps = { params: Promise<{ token: string }> };

type Banner = {
  tone: "success" | "pending" | "danger" | "neutral" | "refund";
  Icon: typeof CheckCircle2;
  eyebrow: string;
  title: string;
  text: string;
};

function cancelledBanner(order: Order, session: PaymentSession | null): Banner {
  switch (order.cancelReason) {
    case "payment_failed":
      return {
        tone: "danger",
        Icon: XCircle,
        eyebrow: "Payment failed",
        title: "That test card didn't go through.",
        text:
          session?.failureMessage ??
          "The demo card was declined. Nothing was charged and your reserved items were released.",
      };
    case "payment_cancelled":
      return {
        tone: "neutral",
        Icon: XCircle,
        eyebrow: "Payment cancelled",
        title: "Demo payment cancelled.",
        text: "You backed out of the payment page. Nothing was charged and your reserved items were released.",
      };
    case "payment_expired":
      return {
        tone: "neutral",
        Icon: Clock,
        eyebrow: "Session expired",
        title: "The payment window closed.",
        text: "Reserved stock was released back to the shelf. Start a new checkout whenever you're ready.",
      };
    case "admin_cancelled":
      return {
        tone: "neutral",
        Icon: XCircle,
        eyebrow: "Order cancelled",
        title: "This order was cancelled by the shop.",
        text: "The unpaid order was cancelled and its reserved stock was released. No payment was taken.",
      };
    default:
      return {
        tone: "neutral",
        Icon: XCircle,
        eyebrow: "Order cancelled",
        title: "This order was cancelled.",
        text: "No payment was taken. Start a new checkout whenever you're ready.",
      };
  }
}

function buildBanner(order: Order, session: PaymentSession | null): Banner {
  if (order.status === "pending_payment") {
    return {
      tone: "pending",
      Icon: Clock,
      eyebrow: "Awaiting payment",
      title: "Your order is reserved.",
      text: session?.expiresAt
        ? `Complete the demo payment before ${formatDateTime(session.expiresAt)} to keep your items. This page updates on its own once the webhook arrives.`
        : "Complete the demo payment to confirm your order. This page updates once payment is confirmed.",
    };
  }
  if ((PAID_STATUSES as readonly string[]).includes(order.status)) {
    return {
      tone: "success",
      Icon: CheckCircle2,
      eyebrow: "Payment received · demo funds",
      title:
        order.status === "delivered"
          ? "Delivered — thanks for shopping."
          : "You're all set — payment confirmed.",
      text: `Order ${order.orderNumber} is ${STATUS_LABELS[order.status].toLowerCase()}. The signed provider webhook was verified, stock was decremented, and everything is recorded in the order timeline below.`,
    };
  }
  if (order.status === "refunded") {
    return {
      tone: "refund",
      Icon: RotateCcw,
      eyebrow: "Refund issued",
      title: "This order has been refunded.",
      text: `A full refund of ${formatMoney(order.totalMinor, order.currency)} was issued through the mock provider. No real funds moved, of course.`,
    };
  }
  return cancelledBanner(order, session);
}

const BANNER_STYLES: Record<Banner["tone"], string> = {
  success: "bg-moss text-cream",
  pending: "bg-honey text-ink",
  danger: "bg-[#7a2e24] text-cream",
  neutral: "bg-[#3b3a36] text-cream",
  refund: "bg-[#3d3355] text-cream",
};

function isSessionPayable(session: PaymentSession | null): boolean {
  return session?.status === "pending" && session.expiresAt.getTime() > Date.now();
}

export default async function OrderPage({ params }: OrderPageProps) {
  const { token } = await params;
  await expireStaleOrders();
  const data = await getOrderByPublicToken(token);
  if (!data) notFound();

  const { order, items, history, session } = data;
  const banner = buildBanner(order, session);
  const { Icon } = banner;
  const isPending = order.status === "pending_payment";
  const payableSession = isPending && session && isSessionPayable(session) ? session : null;

  return (
    <div className="container-page max-w-5xl py-10 lg:py-14">
      {isPending && <OrderStatusPoller />}

      <div className={`relative overflow-hidden rounded-[2.25rem] p-7 sm:p-10 ${BANNER_STYLES[banner.tone]}`}>
        <div className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-white/10 blur-2xl" />
        <div className="relative flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2.5">
              <Icon className="h-6 w-6" aria-hidden="true" />
              <p className="eyebrow opacity-80">{banner.eyebrow}</p>
            </div>
            <h1 className="mt-3 font-display text-4xl font-semibold leading-[1.05] tracking-tight sm:text-5xl">
              {banner.title}
            </h1>
            <p className="mt-4 text-sm leading-relaxed opacity-85 sm:text-[15px]">{banner.text}</p>
          </div>
          <div className="shrink-0 rounded-2xl bg-black/15 px-4 py-3 text-left sm:text-right">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] opacity-65">Order number</p>
            <p className="mt-1 font-mono text-lg font-bold">{order.orderNumber}</p>
            <p className="mt-1 text-xs opacity-75">{formatDateTime(order.createdAt)}</p>
          </div>
        </div>

        {payableSession && (
          <div className="relative mt-7 flex flex-wrap items-center gap-3">
            <Link
              href={`/mock-pay/${payableSession.providerSessionId}`}
              className="focus-ring inline-flex items-center gap-2 rounded-full bg-ink px-6 py-3 text-sm font-bold text-cream transition hover:bg-moss"
            >
              <CreditCard className="h-4 w-4" aria-hidden="true" />
              Complete demo payment
            </Link>
            <span className="text-xs font-semibold opacity-80">
              Amount due: {formatMoney(order.totalMinor, order.currency)}
            </span>
          </div>
        )}
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          <section className="rounded-[1.75rem] border border-line bg-cream p-6">
            <div className="flex items-center justify-between gap-4">
              <h2 className="font-display text-2xl font-semibold tracking-tight">In this order</h2>
              <OrderStatusBadge status={order.status} />
            </div>
            <ul className="mt-5 divide-y divide-line/70">
              {items.map((item) => (
                <li key={item.id} className="flex items-center gap-4 py-4 first:pt-0 last:pb-0">
                  <div className="h-16 w-16 shrink-0 overflow-hidden rounded-2xl bg-mist">
                    <ProductImage
                      src={item.imageUrl}
                      alt={item.productName}
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/products/${item.productSlug}`}
                      className="focus-ring rounded font-bold leading-snug hover:text-moss"
                    >
                      {item.productName}
                    </Link>
                    <p className="mt-0.5 text-xs text-ink-soft">
                      {formatMoney(item.unitPriceMinor, order.currency)} × {item.quantity}
                    </p>
                  </div>
                  <p className="text-sm font-extrabold">
                    {formatMoney(item.lineTotalMinor, order.currency)}
                  </p>
                </li>
              ))}
            </ul>

            <dl className="mt-5 space-y-2.5 border-t border-line pt-5 text-sm">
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
              <div className="flex justify-between border-t border-line pt-3 text-lg">
                <dt className="font-extrabold">Total</dt>
                <dd className="font-extrabold">{formatMoney(order.totalMinor, order.currency)}</dd>
              </div>
            </dl>
          </section>

          <section className="rounded-[1.75rem] border border-line bg-cream p-6">
            <h2 className="font-display text-2xl font-semibold tracking-tight">Order activity</h2>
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
                      {entry.fromStatus ? `${STATUS_LABELS[entry.fromStatus as keyof typeof STATUS_LABELS] ?? entry.fromStatus} → ` : ""}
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

        <div className="space-y-6 lg:col-span-5">
          <section className="rounded-[1.75rem] border border-line bg-cream p-6">
            <div className="flex items-center gap-2.5">
              <MapPin className="h-[18px] w-[18px] text-clay" aria-hidden="true" />
              <h2 className="font-display text-2xl font-semibold tracking-tight">Delivery details</h2>
            </div>
            <address className="mt-4 text-sm not-italic leading-relaxed text-ink-soft">
              <p className="font-bold text-ink">{order.customerName}</p>
              <p>{order.shippingAddress.addressLine1}</p>
              {order.shippingAddress.addressLine2 && <p>{order.shippingAddress.addressLine2}</p>}
              <p>
                {order.shippingAddress.city}, {order.shippingAddress.region}{" "}
                {order.shippingAddress.postalCode}
              </p>
              <p>{order.shippingAddress.country}</p>
              <p className="mt-2">{order.email}</p>
              {order.phone && <p>{order.phone}</p>}
            </address>
          </section>

          <section className="rounded-[1.75rem] border border-line bg-cream p-6">
            <div className="flex items-center gap-2.5">
              <CreditCard className="h-[18px] w-[18px] text-clay" aria-hidden="true" />
              <h2 className="font-display text-2xl font-semibold tracking-tight">Payment</h2>
            </div>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-ink-soft">Status</dt>
                <dd><PaymentStatusBadge status={order.paymentStatus} /></dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-ink-soft">Method</dt>
                <dd className="text-right font-bold">MockPay (DEMO)</dd>
              </div>
              {session?.failureCode && (
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-ink-soft">Failure code</dt>
                  <dd className="font-mono text-xs font-bold">{session.failureCode}</dd>
                </div>
              )}
              {order.refundId && (
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-ink-soft">Refund ID</dt>
                  <dd className="truncate font-mono text-xs font-bold">{order.refundId}</dd>
                </div>
              )}
            </dl>
            <p className="mt-4 rounded-xl bg-paper/80 px-3.5 py-2.5 text-xs leading-relaxed text-ink-soft">
              This was a test payment. No real card was charged, stored or
              transmitted to any external service.
            </p>
          </section>

          <div className="rounded-[1.75rem] border border-line/80 bg-cream/60 p-5 text-xs leading-relaxed text-ink-soft">
            <span className="font-bold text-ink">Private link.</span> This confirmation
            page uses an unguessable order token. Keep it to yourself — it&apos;s the
            only way to view this order.
          </div>
        </div>
      </div>

      <div className="mt-8 flex flex-wrap items-center gap-3">
        <Link href="/products" className="btn-clay focus-ring">
          {isPending || order.status === "cancelled" ? "Back to the shop" : "Keep shopping"}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
        <Link href="/" className="btn-ghost focus-ring">
          Home
        </Link>
      </div>
    </div>
  );
}
