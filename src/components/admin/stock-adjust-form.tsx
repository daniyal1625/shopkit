"use client";

import { Loader2, SlidersHorizontal } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

export function StockAdjustForm({
  productId,
  reserved,
}: {
  productId: string;
  reserved: number;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"add" | "remove">("add");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    const magnitude = Number(amount);
    if (!Number.isInteger(magnitude) || magnitude <= 0) {
      setError("Enter a whole number greater than zero.");
      return;
    }
    const delta = mode === "add" ? magnitude : -magnitude;
    setPending(true);
    try {
      const response = await fetch(`/api/admin/products/${productId}/stock`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ delta, reason }),
      });
      const data = (await response.json().catch(() => null)) as
        | { product?: { stock: number }; error?: string }
        | null;
      if (!response.ok || !data?.product) {
        setError(data?.error ?? "Could not adjust stock.");
        setPending(false);
        return;
      }
      setNotice(
        `Stock updated: ${data.product.stock} on hand (${Math.max(0, data.product.stock - reserved)} available after reservations).`,
      );
      setAmount("");
      setReason("");
      setPending(false);
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="mt-4 space-y-4" noValidate>
      {error && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-semibold text-red-800">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="rounded-xl border border-success/30 bg-sage/60 px-3.5 py-2.5 text-sm font-semibold text-moss-deep">
          {notice}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-paper p-1" role="group" aria-label="Adjustment direction">
          <button
            type="button"
            onClick={() => setMode("add")}
            aria-pressed={mode === "add"}
            disabled={pending}
            className={`rounded-lg px-3 py-2 text-xs font-extrabold transition ${
              mode === "add" ? "bg-moss text-cream" : "text-ink-soft hover:text-ink"
            }`}
          >
            Add stock
          </button>
          <button
            type="button"
            onClick={() => setMode("remove")}
            aria-pressed={mode === "remove"}
            disabled={pending}
            className={`rounded-lg px-3 py-2 text-xs font-extrabold transition ${
              mode === "remove" ? "bg-clay text-white" : "text-ink-soft hover:text-ink"
            }`}
          >
            Remove stock
          </button>
        </div>
        <div>
          <label htmlFor="stock-amount" className="sr-only">Quantity</label>
          <input
            id="stock-amount"
            value={amount}
            onChange={(event) => setAmount(event.target.value.replace(/[^\d]/g, ""))}
            inputMode="numeric"
            placeholder={mode === "add" ? "Units to add" : "Units to remove"}
            disabled={pending}
            className="field-input"
          />
        </div>
      </div>

      <div>
        <label htmlFor="stock-reason" className="field-label">Reason</label>
        <input
          id="stock-reason"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          maxLength={120}
          placeholder={mode === "add" ? "Restock delivery" : "Damaged in storage"}
          disabled={pending}
          className="field-input"
        />
      </div>

      <p className="text-xs leading-relaxed text-ink-soft">
        Stock cannot go below zero or below the {reserved} unit{reserved === 1 ? "" : "s"} reserved by unpaid checkouts.
      </p>

      <button type="submit" disabled={pending} className="btn-primary focus-ring w-full py-2.5">
        {pending ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Updating…
          </>
        ) : (
          <>
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
            Apply adjustment
          </>
        )}
      </button>
    </form>
  );
}
