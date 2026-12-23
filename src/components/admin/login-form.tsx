"use client";

import { ArrowRight, Loader2, LockKeyhole } from "lucide-react";
import { useState, type FormEvent } from "react";

export function LoginForm({ next }: { next: string }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, next }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; redirect?: string; error?: string }
        | null;
      if (!response.ok || !data?.ok) {
        setError(data?.error ?? "Sign in failed. Please try again.");
        setPending(false);
        return;
      }
      window.location.assign(data.redirect ?? "/admin");
    } catch {
      setError("Network error. Please try again.");
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800"
        >
          {error}
        </div>
      )}

      <div>
        <label htmlFor="admin-email" className="field-label">Email address</label>
        <input
          id="admin-email"
          name="email"
          type="email"
          autoComplete="username"
          inputMode="email"
          required
          maxLength={254}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="admin@example.com"
          disabled={pending}
          className="field-input h-12"
        />
      </div>

      <div>
        <label htmlFor="admin-password" className="field-label">Password</label>
        <input
          id="admin-password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          maxLength={200}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="••••••••••••"
          disabled={pending}
          className="field-input h-12"
        />
      </div>

      <button type="submit" disabled={pending} className="btn-primary h-12 w-full">
        {pending ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Signing in…
          </>
        ) : (
          <>
            <LockKeyhole className="h-4 w-4" aria-hidden="true" />
            Sign in to back office
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </>
        )}
      </button>

      <p className="text-center text-xs leading-relaxed text-ink-soft">
        Credentials come from the seed script&apos;s{" "}
        <code className="rounded bg-paper px-1.5 py-0.5 font-mono text-[11px]">ADMIN_EMAIL</code>{" "}
        and{" "}
        <code className="rounded bg-paper px-1.5 py-0.5 font-mono text-[11px]">ADMIN_PASSWORD</code>{" "}
        environment variables.
      </p>
    </form>
  );
}
