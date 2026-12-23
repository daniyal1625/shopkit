"use client";

import { Loader2, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function DeleteProductButton({
  productId,
  productName,
  archived,
}: {
  productId: string;
  productName: string;
  archived: boolean;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setPending(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/products/${productId}`, { method: "DELETE" });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; mode?: "deleted" | "archived"; message?: string; error?: string }
        | null;
      if (!response.ok || !data?.ok) {
        setError(data?.error ?? "Could not delete the product.");
        setPending(false);
        return;
      }
      if (data.mode === "archived") {
        setConfirming(false);
        setPending(false);
        router.refresh();
        return;
      }
      router.push("/admin/products");
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
      setPending(false);
    }
  }

  if (!confirming) {
    return (
      <div>
        {error && <p className="field-error">{error}</p>}
        <button
          type="button"
          onClick={() => setConfirming(true)}
          disabled={pending}
          className="focus-ring inline-flex items-center gap-2 rounded-full border border-line px-4 py-2 text-xs font-bold text-ink-soft transition hover:border-clay hover:text-clay"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          {archived ? "Delete permanently" : "Delete product"}
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-red-200 bg-red-50 p-4">
      <p className="text-sm font-bold text-red-900">
        Delete “{productName}”?
      </p>
      <p className="mt-1 text-xs leading-relaxed text-red-800">
        Products that appear on past orders are archived instead of deleted. Otherwise this cannot be undone.
      </p>
      {error && <p className="mt-2 text-xs font-semibold text-red-800">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={remove}
          disabled={pending}
          className="focus-ring inline-flex items-center gap-2 rounded-full bg-[#b42318] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#8f1c13] disabled:opacity-50"
        >
          {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
          {pending ? "Deleting…" : "Yes, delete"}
        </button>
        <button
          type="button"
          onClick={() => setConfirming(false)}
          disabled={pending}
          className="focus-ring rounded-full border border-red-200 bg-white px-4 py-2 text-xs font-bold text-red-900 transition hover:bg-red-100"
        >
          Keep product
        </button>
      </div>
    </div>
  );
}
