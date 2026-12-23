"use client";

import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  Loader2,
  Lock,
  XCircle,
} from "lucide-react";
import { useState, type FormEvent } from "react";

type MockPayFormProps = {
  sessionId: string;
  amountLabel: string;
  orderNumber: string;
  expiresAtLabel: string;
};

const TEST_CARDS = [
  {
    number: "4242 4242 4242 4242",
    label: "Approve payment",
    className: "border-emerald-200 bg-emerald-50 text-emerald-900 hover:border-emerald-400",
    dot: "bg-emerald-500",
  },
  {
    number: "4000 0000 0000 0002",
    label: "Decline card",
    className: "border-rose-200 bg-rose-50 text-rose-900 hover:border-rose-400",
    dot: "bg-rose-500",
  },
  {
    number: "4000 0000 0000 9995",
    label: "Insufficient funds",
    className: "border-amber-200 bg-amber-50 text-amber-900 hover:border-amber-400",
    dot: "bg-amber-500",
  },
];

function formatCardNumber(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 19);
  return digits.replace(/(\d{4})(?=\d)/g, "$1 ").trim();
}

function formatExpiry(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
}

export function MockPayForm({
  sessionId,
  amountLabel,
  orderNumber,
  expiresAtLabel,
}: MockPayFormProps) {
  const [cardNumber, setCardNumber] = useState("");
  const [expiry, setExpiry] = useState("");
  const [cvc, setCvc] = useState("");
  const [nameOnCard, setNameOnCard] = useState("");
  const [pending, setPending] = useState<"pay" | "cancel" | "expire" | null>(null);
  const [error, setError] = useState<string | null>(null);

  function fillTestCard(number: string) {
    setCardNumber(number);
    setExpiry("12/34");
    setCvc("123");
    setNameOnCard("Demo Shopper");
    setError(null);
  }

  async function run(action: "pay" | "cancel" | "expire") {
    if (action === "pay" && (!cardNumber.trim() || !expiry.trim() || !cvc.trim() || !nameOnCard.trim())) {
      setError("Fill in the card fields, or pick one of the test cards below.");
      return;
    }
    setPending(action);
    setError(null);
    try {
      const payload =
        action === "pay"
          ? { action, cardNumber, expiry, cvc, nameOnCard }
          : { action };
      const response = await fetch(`/api/mock-pay/${sessionId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; redirectUrl?: string; error?: string }
        | null;
      if (!response.ok || !data?.redirectUrl) {
        setError(data?.error ?? "The demo payment could not be processed. Please try again.");
        setPending(null);
        return;
      }
      window.location.assign(data.redirectUrl);
    } catch {
      setError("Network error. Please try again.");
      setPending(null);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run("pay");
  }

  const busy = pending !== null;

  return (
    <div className="grid gap-6 lg:grid-cols-12 lg:gap-8">
      <aside className="rounded-3xl border border-white/10 bg-white/[0.05] p-6 sm:p-7 lg:col-span-5">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-slate-400">Amount due</p>
        <p className="mt-2 font-display text-5xl font-semibold tracking-tight text-white sm:text-[3.5rem]">
          {amountLabel}
        </p>
        <p className="mt-2 text-sm text-slate-300">ShopKit demo store · order {orderNumber}</p>

        <dl className="mt-7 space-y-3.5 border-t border-white/10 pt-6 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-slate-400">Merchant</dt>
            <dd className="font-semibold text-slate-100">ShopKit (demo)</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-slate-400">Reference</dt>
            <dd className="font-mono text-xs font-semibold text-slate-100">{orderNumber}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-slate-400">Hold expires</dt>
            <dd className="text-right font-semibold text-slate-100">{expiresAtLabel}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-slate-400">Mode</dt>
            <dd>
              <span className="rounded-full bg-amber-300 px-2.5 py-1 text-[11px] font-extrabold text-slate-950">
                TEST / DEMO
              </span>
            </dd>
          </div>
        </dl>

        <div className="mt-7 rounded-2xl border border-amber-300/25 bg-amber-300/10 p-4 text-xs leading-relaxed text-amber-100">
          <p className="font-extrabold text-amber-200">No real charge. Ever.</p>
          <p className="mt-1.5 text-amber-100/80">
            This is ShopKit&apos;s built-in mock provider. Card fields stay in memory
            for a single test decision and are never stored, logged or sent to a
            payment network.
          </p>
        </div>

        <p className="mt-5 flex items-center gap-2 text-xs text-slate-400">
          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
          Amount is loaded from the server-side payment session.
        </p>
      </aside>

      <section className="rounded-3xl bg-white p-6 text-slate-900 shadow-2xl sm:p-8 lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2 rounded-full bg-amber-100 px-3 py-1.5 text-[11px] font-extrabold uppercase tracking-wider text-amber-950 ring-1 ring-amber-200">
            <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
            DEMO PAYMENT — no real charge
          </span>
          <span className="text-xs font-semibold text-slate-400">MockPay PSP</span>
        </div>

        <h1 className="mt-5 font-display text-3xl font-semibold tracking-tight sm:text-4xl">
          Pay with a test card
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          Enter one of the demo cards below, or tap a scenario to fill the form.
          Other numbers are rejected — real card numbers will not work.
        </p>

        {error && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold leading-relaxed text-rose-800"
          >
            <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {error}
          </div>
        )}

        <form onSubmit={onSubmit} noValidate className="mt-6 space-y-4">
          <div>
            <label htmlFor="mock-card-number" className="mb-1.5 block text-sm font-bold text-slate-800">
              Card number
            </label>
            <div className="relative">
              <CreditCard
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="mock-card-number"
                name="mock-card-number"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                spellCheck={false}
                maxLength={23}
                placeholder="4242 4242 4242 4242"
                value={cardNumber}
                onChange={(event) => setCardNumber(formatCardNumber(event.target.value))}
                disabled={busy}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3 pl-10 pr-4 font-mono text-base font-semibold tracking-wide text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:ring-2 focus:ring-slate-900/10 disabled:opacity-60"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="mock-card-expiry" className="mb-1.5 block text-sm font-bold text-slate-800">
                Expiry
              </label>
              <input
                id="mock-card-expiry"
                name="mock-card-expiry"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                maxLength={5}
                placeholder="MM/YY"
                value={expiry}
                onChange={(event) => setExpiry(formatExpiry(event.target.value))}
                disabled={busy}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 font-mono text-base font-semibold text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:ring-2 focus:ring-slate-900/10 disabled:opacity-60"
              />
            </div>
            <div>
              <label htmlFor="mock-card-cvc" className="mb-1.5 block text-sm font-bold text-slate-800">
                CVC
              </label>
              <input
                id="mock-card-cvc"
                name="mock-card-cvc"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                maxLength={4}
                placeholder="123"
                value={cvc}
                onChange={(event) => setCvc(event.target.value.replace(/\D/g, "").slice(0, 4))}
                disabled={busy}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 font-mono text-base font-semibold text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:ring-2 focus:ring-slate-900/10 disabled:opacity-60"
              />
            </div>
          </div>

          <div>
            <label htmlFor="mock-card-name" className="mb-1.5 block text-sm font-bold text-slate-800">
              Name on card
            </label>
            <input
              id="mock-card-name"
              name="mock-card-name"
              type="text"
              autoComplete="off"
              maxLength={80}
              placeholder="Demo Shopper"
              value={nameOnCard}
              onChange={(event) => setNameOnCard(event.target.value)}
              disabled={busy}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-base font-medium text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:ring-2 focus:ring-slate-900/10 disabled:opacity-60"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="mt-2 flex h-13 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-6 py-3.5 text-sm font-extrabold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {pending === "pay" ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Sending signed webhook…
              </>
            ) : (
              <>
                <Lock className="h-4 w-4" aria-hidden="true" />
                Pay {amountLabel} (demo)
              </>
            )}
          </button>

          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={() => void run("cancel")}
              disabled={busy}
              className="flex-1 rounded-xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-700 transition hover:border-slate-400 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {pending === "cancel" ? "Cancelling…" : "Cancel and return"}
            </button>
            <button
              type="button"
              onClick={() => void run("expire")}
              disabled={busy}
              className="flex-1 rounded-xl border border-dashed border-slate-300 px-4 py-3 text-sm font-bold text-slate-500 transition hover:border-slate-400 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {pending === "expire" ? "Expiring…" : "Simulate expiry"}
            </button>
          </div>
        </form>

        <div className="mt-7 border-t border-slate-100 pt-6">
          <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-slate-400">
            Test scenarios — tap to fill
          </p>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
            {TEST_CARDS.map((card) => (
              <button
                key={card.number}
                type="button"
                onClick={() => fillTestCard(card.number)}
                disabled={busy}
                className={`rounded-2xl border p-3 text-left transition disabled:opacity-50 ${card.className}`}
              >
                <span className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wide">
                  <span className={`h-1.5 w-1.5 rounded-full ${card.dot}`} />
                  {card.label}
                </span>
                <span className="mt-1.5 block font-mono text-[13px] font-bold">
                  {card.number}
                </span>
              </button>
            ))}
          </div>
          <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-slate-500">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
            Expiry 12/34 and CVC 123 are filled automatically. Never enter a real
            card on this page.
          </p>
        </div>
      </section>
    </div>
  );
}
