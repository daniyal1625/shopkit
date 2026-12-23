import { createHash } from "node:crypto";
import { and, asc, eq, lte, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  orders,
  orderItems,
  orderStatusHistory,
  paymentSessions,
  products,
  webhookEvents,
  type OrderStatus,
  type PaymentStatus,
  type PaymentSessionStatus,
} from "@/db/schema";
import {
  isKnownPaymentEventType,
  type PaymentWebhookEvent,
} from "@/lib/payments/types";
import { lockProducts, releaseReservedStock } from "./stock";

export type ReconcileOutcome = "processed" | "duplicate" | "ignored";

export type ReconcileResult = {
  outcome: ReconcileOutcome;
  detail: string;
  orderStatus?: OrderStatus;
};

type FailureMapping = {
  sessionStatus: PaymentSessionStatus;
  paymentStatus: PaymentStatus;
  cancelReason: string;
  baseNote: string;
};

function mapFailureEvent(
  type: "payment.failed" | "payment.cancelled" | "payment.expired",
): FailureMapping {
  switch (type) {
    case "payment.failed":
      return {
        sessionStatus: "failed",
        paymentStatus: "failed",
        cancelReason: "payment_failed",
        baseNote: "Payment failed",
      };
    case "payment.cancelled":
      return {
        sessionStatus: "cancelled",
        paymentStatus: "cancelled",
        cancelReason: "payment_cancelled",
        baseNote: "Payment cancelled by customer",
      };
    case "payment.expired":
      return {
        sessionStatus: "expired",
        paymentStatus: "expired",
        cancelReason: "payment_expired",
        baseNote: "Payment session expired",
      };
  }
}

/**
 * Idempotent, transactional webhook reconciliation. The event row insert and
 * all order/stock mutations share one transaction: a duplicate delivery hits
 * the primary-key conflict and changes nothing; a mid-flight failure rolls
 * back both the event record and the stock changes so the PSP can retry.
 */
export async function reconcilePaymentEvent(
  event: PaymentWebhookEvent,
  rawBody: string,
): Promise<ReconcileResult> {
  const payloadHash = createHash("sha256").update(rawBody).digest("hex");

  return getDb().transaction(async (tx) => {
    const inserted = await tx
      .insert(webhookEvents)
      .values({
        eventId: event.id,
        provider: event.provider,
        type: event.type,
        sessionId: event.data.sessionId ?? null,
        status: "processing",
        payloadHash,
      })
      .onConflictDoNothing({ target: webhookEvents.eventId })
      .returning({ eventId: webhookEvents.eventId });

    if (inserted.length === 0) {
      return { outcome: "duplicate", detail: "duplicate_event" };
    }

    const finish = async (
      status: "processed" | "ignored",
      detail: string,
      orderStatus?: OrderStatus,
    ): Promise<ReconcileResult> => {
      const now = new Date();
      await tx
        .update(webhookEvents)
        .set({ status, outcome: detail, processedAt: now })
        .where(eq(webhookEvents.eventId, event.id));
      return {
        outcome: status === "processed" ? "processed" : "ignored",
        detail,
        orderStatus,
      };
    };

    if (!isKnownPaymentEventType(event.type)) {
      return finish("ignored", "unknown_event");
    }
    const sessionId = event.data.sessionId;
    if (!sessionId) {
      return finish("ignored", "missing_session");
    }

    const [session] = await tx
      .select()
      .from(paymentSessions)
      .where(
        and(
          eq(paymentSessions.providerSessionId, sessionId),
          eq(paymentSessions.provider, event.provider),
        ),
      )
      .for("update");
    if (!session) {
      return finish("ignored", "session_not_found");
    }

    const [order] = await tx
      .select()
      .from(orders)
      .where(eq(orders.id, session.orderId))
      .for("update");
    if (!order) {
      return finish("ignored", "order_not_found");
    }

    const items = await tx
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, order.id))
      .orderBy(asc(orderItems.productId));
    const now = new Date();

    const eventType = event.type;
    if (eventType === "payment.succeeded") {
      if (
        event.data.amountMinor !== undefined &&
        event.data.amountMinor !== session.amountMinor
      ) {
        return finish("ignored", "amount_mismatch", order.status);
      }
      if (
        event.data.currency !== undefined &&
        event.data.currency !== session.currency
      ) {
        return finish("ignored", "currency_mismatch", order.status);
      }
      if (session.status === "paid") {
        return finish("ignored", "session_already_paid", order.status);
      }
      if (session.status !== "pending") {
        return finish("ignored", "session_not_pending", order.status);
      }
      if (order.status !== "pending_payment") {
        return finish("ignored", "order_not_pending_payment", order.status);
      }
      if (!order.stockReserved) {
        throw new Error(`Order ${order.id} is pending payment without a stock reservation`);
      }

      const locked = await lockProducts(
        tx,
        items.map((item) => item.productId),
      );
      const perProduct = new Map<string, number>();
      for (const item of items) {
        perProduct.set(item.productId, (perProduct.get(item.productId) ?? 0) + item.quantity);
      }
      for (const [productId, quantity] of perProduct) {
        const product = locked.get(productId);
        if (!product || product.stock < quantity || product.reserved < quantity) {
          throw new Error(`Stock reservation invariant violated for product ${productId}`);
        }
      }
      for (const [productId, quantity] of perProduct) {
        await tx
          .update(products)
          .set({
            stock: sql`${products.stock} - ${quantity}`,
            reserved: sql`${products.reserved} - ${quantity}`,
            updatedAt: now,
          })
          .where(eq(products.id, productId));
      }

      await tx
        .update(orders)
        .set({
          status: "paid",
          paymentStatus: "paid",
          stockReserved: false,
          paidAt: now,
          updatedAt: now,
        })
        .where(eq(orders.id, order.id));
      await tx
        .update(paymentSessions)
        .set({
          status: "paid",
          completedAt: now,
          failureCode: null,
          failureMessage: null,
        })
        .where(eq(paymentSessions.id, session.id));
      await tx.insert(orderStatusHistory).values({
        orderId: order.id,
        fromStatus: "pending_payment",
        toStatus: "paid",
        note: "Payment confirmed via signed provider webhook",
        createdAt: now,
      });

      return finish("processed", "order_paid", "paid");
    }

    // payment.failed | payment.cancelled | payment.expired
    if (session.status !== "pending") {
      return finish("ignored", "session_not_pending", order.status);
    }
    if (order.status !== "pending_payment") {
      return finish("ignored", "order_not_pending_payment", order.status);
    }

    if (order.stockReserved) {
      await releaseReservedStock(tx, items);
    }
    const mapping = mapFailureEvent(eventType);
    const failureDetail =
      eventType === "payment.failed" && event.data.failureMessage
        ? ` (${event.data.failureCode ?? "declined"})`
        : "";

    await tx
      .update(paymentSessions)
      .set({
        status: mapping.sessionStatus,
        failureCode: event.data.failureCode ?? null,
        failureMessage: event.data.failureMessage ?? null,
        completedAt: now,
      })
      .where(eq(paymentSessions.id, session.id));
    await tx
      .update(orders)
      .set({
        status: "cancelled",
        paymentStatus: mapping.paymentStatus,
        cancelReason: mapping.cancelReason,
        stockReserved: false,
        cancelledAt: now,
        updatedAt: now,
      })
      .where(eq(orders.id, order.id));
    await tx.insert(orderStatusHistory).values({
      orderId: order.id,
      fromStatus: "pending_payment",
      toStatus: "cancelled",
      note: `${mapping.baseNote}${failureDetail} — reserved stock released`,
      createdAt: now,
    });

    return finish("processed", `order_cancelled:${mapping.cancelReason}`, "cancelled");
  });
}

/**
 * Opportunistic sweep for abandoned checkouts. Locks orders with SKIP LOCKED
 * so concurrent sweeps and webhooks do not block each other.
 */
export async function expireStaleOrders(limit = 25): Promise<number> {
  return getDb().transaction(async (tx) => {
    const now = new Date();
    const stale = await tx
      .select()
      .from(orders)
      .where(
        and(eq(orders.status, "pending_payment"), lte(orders.paymentExpiresAt, now)),
      )
      .orderBy(asc(orders.createdAt))
      .limit(limit)
      .for("update", { skipLocked: true });

    for (const order of stale) {
      const items = await tx
        .select()
        .from(orderItems)
        .where(eq(orderItems.orderId, order.id));
      if (order.stockReserved) {
        await releaseReservedStock(tx, items);
      }
      await tx
        .update(paymentSessions)
        .set({
          status: "expired",
          completedAt: now,
          failureMessage: "Payment session expired",
        })
        .where(
          and(
            eq(paymentSessions.orderId, order.id),
            eq(paymentSessions.status, "pending"),
          ),
        );
      await tx
        .update(orders)
        .set({
          status: "cancelled",
          paymentStatus: "expired",
          cancelReason: "payment_expired",
          stockReserved: false,
          cancelledAt: now,
          updatedAt: now,
        })
        .where(eq(orders.id, order.id));
      await tx.insert(orderStatusHistory).values({
        orderId: order.id,
        fromStatus: "pending_payment",
        toStatus: "cancelled",
        note: "Payment session expired — reserved stock released",
        createdAt: now,
      });
    }

    return stale.length;
  });
}
