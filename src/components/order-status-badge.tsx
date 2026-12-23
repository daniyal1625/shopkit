import type { OrderStatus, PaymentStatus } from "@/db/schema";
import { STATUS_LABELS } from "@/lib/orders/state-machine";

const ORDER_STYLES: Record<OrderStatus, string> = {
  pending_payment: "bg-amber-100 text-amber-900 ring-amber-200",
  paid: "bg-emerald-100 text-emerald-900 ring-emerald-200",
  fulfilling: "bg-sky-100 text-sky-900 ring-sky-200",
  shipped: "bg-indigo-100 text-indigo-900 ring-indigo-200",
  delivered: "bg-moss text-cream ring-moss",
  cancelled: "bg-stone-200 text-stone-700 ring-stone-300",
  refunded: "bg-rose-100 text-rose-900 ring-rose-200",
};

const PAYMENT_LABELS: Record<PaymentStatus, string> = {
  pending: "Payment pending",
  paid: "Payment paid",
  failed: "Payment failed",
  cancelled: "Payment cancelled",
  expired: "Payment expired",
  refunded: "Payment refunded",
};

const PAYMENT_STYLES: Record<PaymentStatus, string> = {
  pending: "bg-amber-50 text-amber-800 ring-amber-200",
  paid: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  failed: "bg-red-50 text-red-800 ring-red-200",
  cancelled: "bg-stone-100 text-stone-700 ring-stone-300",
  expired: "bg-stone-100 text-stone-700 ring-stone-300",
  refunded: "bg-rose-50 text-rose-800 ring-rose-200",
};

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold ring-1 ring-inset ${ORDER_STYLES[status]}`}
    >
      {STATUS_LABELS[status]}
    </span>
  );
}

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold ring-1 ring-inset ${PAYMENT_STYLES[status]}`}
    >
      {PAYMENT_LABELS[status]}
    </span>
  );
}
