import type { OrderStatus } from "@/db/schema";

export const ORDER_STATUSES: readonly OrderStatus[] = [
  "pending_payment",
  "paid",
  "fulfilling",
  "shipped",
  "delivered",
  "cancelled",
  "refunded",
];

/**
 * The single source of truth for order lifecycle rules. Every status change
 * (webhook, admin action, expiry sweep) must pass through this map.
 */
export const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending_payment: ["paid", "cancelled"],
  paid: ["fulfilling", "refunded"],
  fulfilling: ["shipped", "refunded"],
  shipped: ["delivered", "refunded"],
  delivered: ["refunded"],
  cancelled: [],
  refunded: [],
};

export const STATUS_TIMESTAMP_FIELD: Partial<Record<OrderStatus, string>> = {
  paid: "paidAt",
  fulfilling: "fulfillingAt",
  shipped: "shippedAt",
  delivered: "deliveredAt",
  cancelled: "cancelledAt",
  refunded: "refundedAt",
};

export const STATUS_LABELS: Record<OrderStatus, string> = {
  pending_payment: "Awaiting payment",
  paid: "Paid",
  fulfilling: "Fulfilling",
  shipped: "Shipped",
  delivered: "Delivered",
  cancelled: "Cancelled",
  refunded: "Refunded",
};

export const PAID_STATUSES: readonly OrderStatus[] = [
  "paid",
  "fulfilling",
  "shipped",
  "delivered",
];

export type AdminOrderAction =
  | "start_fulfillment"
  | "ship"
  | "deliver"
  | "cancel"
  | "refund";

export const ADMIN_ACTIONS: Record<
  AdminOrderAction,
  { to: OrderStatus; from: readonly OrderStatus[]; label: string; note: string }
> = {
  start_fulfillment: {
    to: "fulfilling",
    from: ["paid"],
    label: "Start fulfillment",
    note: "Picking and packing started",
  },
  ship: {
    to: "shipped",
    from: ["fulfilling"],
    label: "Mark as shipped",
    note: "Order handed to carrier",
  },
  deliver: {
    to: "delivered",
    from: ["shipped"],
    label: "Mark as delivered",
    note: "Order delivered to customer",
  },
  cancel: {
    to: "cancelled",
    from: ["pending_payment"],
    label: "Cancel order",
    note: "Unpaid order cancelled by admin",
  },
  refund: {
    to: "refunded",
    from: ["paid", "fulfilling", "shipped", "delivered"],
    label: "Refund order",
    note: "Refund issued via payment provider",
  },
};

export class InvalidOrderTransitionError extends Error {
  readonly code = "INVALID_TRANSITION";
  readonly from: OrderStatus;
  readonly to: OrderStatus;

  constructor(from: OrderStatus, to: OrderStatus) {
    super(`Order cannot move from "${from}" to "${to}"`);
    this.name = "InvalidOrderTransitionError";
    this.from = from;
    this.to = to;
  }
}

export function isOrderStatus(value: unknown): value is OrderStatus {
  return typeof value === "string" && (ORDER_STATUSES as readonly string[]).includes(value);
}

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS[from].includes(to);
}

export function assertTransition(from: OrderStatus, to: OrderStatus): void {
  if (!canTransition(from, to)) {
    throw new InvalidOrderTransitionError(from, to);
  }
}

export function availableAdminActions(status: OrderStatus): AdminOrderAction[] {
  return (Object.keys(ADMIN_ACTIONS) as AdminOrderAction[]).filter((action) =>
    ADMIN_ACTIONS[action].from.includes(status),
  );
}
