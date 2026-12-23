"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function LogoutButton({ variant = "sidebar" }: { variant?: "sidebar" | "compact" }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function logout() {
    setPending(true);
    try {
      await fetch("/api/admin/logout", { method: "POST" });
    } finally {
      router.replace("/admin/login");
      router.refresh();
    }
  }

  if (variant === "compact") {
    return (
      <button
        type="button"
        onClick={logout}
        disabled={pending}
        className="focus-ring inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs font-bold text-ink transition hover:bg-paper disabled:opacity-50"
      >
        <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
        {pending ? "Signing out…" : "Sign out"}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={logout}
      disabled={pending}
      className="focus-ring inline-flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 px-3.5 py-2.5 text-sm font-bold text-cream/80 transition hover:bg-white/10 hover:text-cream disabled:opacity-50"
    >
      <LogOut className="h-4 w-4" aria-hidden="true" />
      {pending ? "Signing out…" : "Sign out"}
    </button>
  );
}
