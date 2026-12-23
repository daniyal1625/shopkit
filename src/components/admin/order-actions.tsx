"use client";

import { Ban, Check, Loader2, Package, RotateCcw, Truck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { OrderStatus } from "@/db/schema";
import {
  ADMIN_ACTIONS,
  availableAdminActions,
  type AdminOrderAction,
} from "@/lib/orders/state-machine";

const ACTION_ICONS: Record<AdminOrderAction, typeof Package> = {
  start_fulfillment: Package,
  ship: Truck,
  deliver: Check,
  cancel: Ban,
  refund: RotateCcw,
};

const ACTION_CONFIRM: Partial<Record<AdminOrderAction, { title: string; body: string; confirmLabel: string }>> = {
  cancel: {
    title: "Cancel this unpaid order?",
    body: "Reserved stock is released back to the shelf and the order becomes terminal. The payment session stays open on the mock page but can no longer complete.",
    confirmLabel: "Yes, cancel order",
  },
  refund: {
    title: "Refund the full order total?",
    body: "This calls the payment provider's refund method and marks the order refunded. Stock is returned only if the order hasn't shipped yet. This cannot be undone.",
    confirmLabel: "Issue refund",
  },
};

const ACTION_STYLES: Record<AdminOrderAction, string> = {
  start_fulfillment: "btn-primary focus-ring",
  ship: "btn-primary focus-ring",
  deliver: "btn-primary focus-ring",
  cancel: "btn-ghost focus-ring border-ink/20 bg-cream hover:border-clay hover:text-clay",
  refund: "btn-clay focus-ring",
};

export function OrderActions({
  orderId,
  orderNumber,
  status,
  totalLabel,
}: {
  orderId: string;
  orderNumber: string;
  status: OrderStatus;
  totalLabel: string;
}) {
  const router = useRouter();
  const actions = availableAdminActions(status);
  const [pendingAction, setPendingAction] = useState<AdminOrderAction | null>(null);
  const [confirming, setConfirming] = useState<AdminOrderAction | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(action: AdminOrderAction) {
    setPendingAction(action);
    setError(null);
    try {
      const response = await fetch(`/api/admin/orders/${orderId}/transition`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (response.status === 401) {
        router.replace(`/admin/login?next=${encodeURIComponent(`/admin/orders/${orderId}`)}`);
        router.refresh();
        return;
      }
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;
      if (!response.ok || !data?.ok) {
        setError(data?.error ?? "Could not update the order.");
        setPendingAction(null);
        if (response.status === 409) router.refresh();
        return;
      }
      setConfirming(null);
      setPendingAction(null);
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
      setPendingAction(null);
    }
  }

  if (actions.length === 0) {
    return (
      <p className="rounded-2xl bg-paper/80 px-4 py-3 text-xs leading-relaxed text-ink-soft">
        This order is in a terminal state. No further actions are available.
      </p>
    );
  }

  const confirmation = confirming ? ACTION_CONFIRM[confirming] : undefined;

  return (
    <div>
      {error && (
        <div role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-semibold text-red-800">
          {error}
        </div>
      )}

      {confirmation && confirming ? (
        <div className="rounded-2xl border border-clay/30 bg-clay-soft/60 p-4">
          <p className="text-sm font-extrabold text-ink">{confirmation.title}</p>
          <p className="mt-1.5 text-xs leading-relaxed text-ink-soft">
            Order {orderNumber} · {totalLabel}. {confirmation.body}
          </p>
          <div className="mt-3.5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => run(confirming)}
              disabled={pendingAction !== null}
              className="btn-clay focus-ring px-4 py-2 text-xs"
            >
              {pendingAction === confirming ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  Working…
                </>
              ) : (
                confirmation.confirmLabel
              )}
            </button>
            <button
              type="button"
              onClick={() => setConfirming(null)}
              disabled={pendingAction !== null}
              className="btn-ghost focus-ring border-ink/15 bg-cream px-4 py-2 text-xs"
            >
              Never mind
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2.5">
          {actions.map((action) => {
            const Icon = ACTION_ICONS[action];
            const needsConfirm = Boolean(ACTION_CONFIRM[action]);
            const busy = pendingAction === action;
            return (
              <button
                key={action}
                type="button"
                onClick={() => {
                  setError(null);
                  if (needsConfirm) {
                    setConfirming(action);
                  } else {
                    run(action);
                  }
                }}
                disabled={pendingAction !== null}
                className={`${ACTION_STYLES[action]} px-5 py-2.5 text-xs`}
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Icon className="h-4 w-4" aria-hidden="true" />
                )}
                {ADMIN_ACTIONS[action].label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
