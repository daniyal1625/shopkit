import { describe, expect, it } from "vitest";
import {
  ADMIN_ACTIONS,
  InvalidOrderTransitionError,
  ORDER_STATUSES,
  ORDER_TRANSITIONS,
  PAID_STATUSES,
  assertTransition,
  availableAdminActions,
  canTransition,
  isOrderStatus,
} from "@/lib/orders/state-machine";
import type { OrderStatus } from "@/db/schema";

describe("order state machine", () => {
  it("allows the happy path from pending payment to delivered", () => {
    const path: OrderStatus[] = ["pending_payment", "paid", "fulfilling", "shipped", "delivered"];
    for (let index = 0; index < path.length - 1; index += 1) {
      expect(canTransition(path[index], path[index + 1])).toBe(true);
    }
  });

  it.each([
    ["pending_payment", "paid"],
    ["pending_payment", "cancelled"],
    ["paid", "fulfilling"],
    ["paid", "refunded"],
    ["fulfilling", "shipped"],
    ["fulfilling", "refunded"],
    ["shipped", "delivered"],
    ["shipped", "refunded"],
    ["delivered", "refunded"],
  ] as const)("permits %s -> %s", (from, to) => {
    expect(canTransition(from, to)).toBe(true);
  });

  it.each([
    ["pending_payment", "fulfilling"],
    ["pending_payment", "shipped"],
    ["pending_payment", "delivered"],
    ["pending_payment", "refunded"],
    ["paid", "shipped"],
    ["paid", "delivered"],
    ["paid", "cancelled"],
    ["fulfilling", "delivered"],
    ["delivered", "shipped"],
    ["cancelled", "paid"],
    ["refunded", "paid"],
  ] as const)("rejects %s -> %s", (from, to) => {
    expect(canTransition(from, to)).toBe(false);
  });

  it("keeps cancelled and refunded terminal", () => {
    expect(ORDER_TRANSITIONS.cancelled).toEqual([]);
    expect(ORDER_TRANSITIONS.refunded).toEqual([]);
  });

  it("throw a typed error for invalid transitions", () => {
    expect(() => assertTransition("cancelled", "paid")).toThrow(InvalidOrderTransitionError);
    try {
      assertTransition("delivered", "paid");
    } catch (error) {
      const typed = error as InvalidOrderTransitionError;
      expect(typed.code).toBe("INVALID_TRANSITION");
      expect(typed.from).toBe("delivered");
      expect(typed.to).toBe("paid");
    }
  });

  it("offers admin actions that match the transition table", () => {
    for (const status of ORDER_STATUSES) {
      const actions = availableAdminActions(status);
      for (const action of actions) {
        expect(ADMIN_ACTIONS[action].from).toContain(status);
        expect(canTransition(status, ADMIN_ACTIONS[action].to)).toBe(true);
      }
    }
    expect(availableAdminActions("paid")).toEqual(["start_fulfillment", "refund"]);
    expect(availableAdminActions("fulfilling")).toEqual(["ship", "refund"]);
    expect(availableAdminActions("shipped")).toEqual(["deliver", "refund"]);
    expect(availableAdminActions("delivered")).toEqual(["refund"]);
    expect(availableAdminActions("pending_payment")).toEqual(["cancel"]);
    expect(availableAdminActions("cancelled")).toEqual([]);
    expect(availableAdminActions("refunded")).toEqual([]);
  });

  it("only cancels unpaid orders and refunds paid ones", () => {
    expect(ADMIN_ACTIONS.cancel.from).toEqual(["pending_payment"]);
    expect([...ADMIN_ACTIONS.refund.from].sort()).toEqual(
      [...PAID_STATUSES].sort(),
    );
  });

  it("recognises valid status strings", () => {
    expect(isOrderStatus("pending_payment")).toBe(true);
    expect(isOrderStatus("delivered")).toBe(true);
    expect(isOrderStatus("archived")).toBe(false);
    expect(isOrderStatus(undefined)).toBe(false);
  });
});
