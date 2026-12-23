import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import {
  orders,
  orderStatusHistory,
  type Order,
  type OrderStatus,
} from "@/db/schema";
import {
  getPaymentProvider,
  type PaymentProvider,
} from "@/lib/payments";
import {
  ADMIN_ACTIONS,
  InvalidOrderTransitionError,
  STATUS_TIMESTAMP_FIELD,
  canTransition,
  type AdminOrderAction,
} from "./state-machine";
import { getOrderItems, releaseReservedStock, restockItems } from "./stock";

export class OrderActionError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number, message: string) {
    super(message);
    this.name = "OrderActionError";
    this.code = code;
    this.status = status;
  }
}

type TimestampField = "fulfillingAt" | "shippedAt" | "deliveredAt" | "cancelledAt" | "refundedAt";

/**
 * Applies an admin-initiated transition with row locks. Refunds call
 * `provider.refund()` before committing state, and early refunds (before
 * shipment) put stock back on the shelf.
 */
export async function applyAdminOrderAction(
  orderId: string,
  action: AdminOrderAction,
  provider: PaymentProvider = getPaymentProvider(),
): Promise<Order> {
  const definition = ADMIN_ACTIONS[action];
  if (!definition) {
    throw new OrderActionError("INVALID_ACTION", 400, "Unknown order action.");
  }

  return getDb().transaction(async (tx) => {
    const [order] = await tx
      .select()
      .from(orders)
      .where(eq(orders.id, orderId))
      .for("update");
    if (!order) {
      throw new OrderActionError("ORDER_NOT_FOUND", 404, "Order not found.");
    }

    const from = order.status;
    const to = definition.to;
    if (!definition.from.includes(from) || !canTransition(from, to)) {
      throw new InvalidOrderTransitionError(from, to);
    }

    const items = await getOrderItems(tx, order.id);
    const now = new Date();
    const updates: Partial<typeof orders.$inferInsert> = {
      status: to,
      updatedAt: now,
    };
    const timestampField = STATUS_TIMESTAMP_FIELD[to] as TimestampField | undefined;
    if (timestampField) updates[timestampField] = now;

    let note = definition.note;

    if (action === "cancel") {
      if (order.stockReserved) {
        await releaseReservedStock(tx, items);
      }
      updates.stockReserved = false;
      updates.paymentStatus = "cancelled";
      updates.cancelReason = "admin_cancelled";
      note = `${definition.note} — reserved stock released`;
    }

    if (action === "refund") {
      const refund = await provider.refund({
        orderId: order.id,
        orderNumber: order.orderNumber,
        amountMinor: order.totalMinor,
        currency: order.currency,
        idempotencyKey: `refund:${order.id}`,
      });
      if (refund.status !== "succeeded") {
        throw new OrderActionError(
          "REFUND_FAILED",
          502,
          `The payment provider did not complete the refund (${refund.status}).`,
        );
      }
      updates.paymentStatus = "refunded";
      updates.refundId = refund.refundId;
      note = `Refund issued via ${refund.provider} provider (${refund.refundId})`;

      // Shipped/delivered goods are not automatically restocked.
      if (from === "paid" || from === "fulfilling") {
        await restockItems(tx, items);
        note += " — stock returned to shelf";
      }
    }

    const [updated] = await tx
      .update(orders)
      .set(updates)
      .where(eq(orders.id, order.id))
      .returning();

    await tx.insert(orderStatusHistory).values({
      orderId: order.id,
      fromStatus: from,
      toStatus: to,
      note,
      createdAt: now,
    });

    return updated;
  });
}

export function transitionErrorStatus(error: unknown): number {
  if (error instanceof InvalidOrderTransitionError) return 409;
  if (error instanceof OrderActionError) return error.status;
  return 500;
}

export type { OrderStatus };
