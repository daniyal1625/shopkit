import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, Clock, Lock, ShieldAlert, XCircle } from "lucide-react";
import { MockPayForm } from "@/components/mock-pay-form";
import type { PaymentSessionStatus } from "@/db/schema";
import { formatDateTime } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { getMockSessionWithOrder } from "@/lib/orders/queries";
import { expireStaleOrders } from "@/lib/orders/payments";

export const metadata: Metadata = {
  title: "DEMO PAY — no real charge",
  robots: { index: false, follow: false },
};

type MockPayPageProps = { params: Promise<{ sessionId: string }> };

const RESULT_COPY: Record<Exclude<PaymentSessionStatus, "pending">, {
  Icon: typeof CheckCircle2;
  ring: string;
  title: string;
  text: string;
}> = {
  paid: {
    Icon: CheckCircle2,
    ring: "bg-emerald-400/15 text-emerald-300 ring-emerald-400/30",
    title: "Test payment approved",
    text: "MockPay delivered a signed payment.succeeded webhook. The storefront verified it and reconciled the order.",
  },
  failed: {
    Icon: XCircle,
    ring: "bg-rose-400/15 text-rose-300 ring-rose-400/30",
    title: "Test payment declined",
    text: "A signed payment.failed webhook was delivered. The order was cancelled and its reserved stock was released.",
  },
  cancelled: {
    Icon: XCircle,
    ring: "bg-slate-400/15 text-slate-300 ring-slate-400/25",
    title: "Demo payment cancelled",
    text: "A signed payment.cancelled webhook was delivered. Nothing was charged and reserved stock was released.",
  },
  expired: {
    Icon: Clock,
    ring: "bg-amber-400/15 text-amber-200 ring-amber-400/30",
    title: "Test session expired",
    text: "A signed payment.expired webhook was delivered. Reserved stock went back to the shelf.",
  },
};

export default async function MockPayPage({ params }: MockPayPageProps) {
  const { sessionId } = await params;
  await expireStaleOrders();
  const row = await getMockSessionWithOrder(sessionId);
  if (!row) notFound();

  const { session, order } = row;
  const amountLabel = formatMoney(session.amountMinor, session.currency);
  const returnUrl = `/order/${order.publicToken}`;
  const resultCopy = session.status === "pending" ? null : RESULT_COPY[session.status];

  return (
    <div className="flex min-h-screen flex-col bg-[#0b1220] text-slate-100">
      <header className="border-b border-white/10">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-5 sm:px-8">
          <Link href="/" className="flex items-center gap-3 focus-ring rounded-xl">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-300 font-display text-base font-bold text-slate-950">
              DP
            </span>
            <span>
              <span className="block text-sm font-extrabold tracking-[0.16em]">DEMO PAY</span>
              <span className="block text-[11px] text-slate-400">Mock payment provider</span>
            </span>
          </Link>
          <span className="inline-flex items-center gap-2 rounded-full border border-white/15 px-3.5 py-2 text-xs font-bold text-slate-300">
            <Lock className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
            Test mode · no real money
          </span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-8 sm:px-8 sm:py-12">
        {resultCopy ? (
          <div className="mx-auto max-w-2xl rounded-3xl bg-white p-8 text-slate-900 shadow-2xl sm:p-10">
            {(() => {
              const copy = resultCopy;
              const { Icon } = copy;
              return (
                <>
                  <div className={`inline-flex h-14 w-14 items-center justify-center rounded-2xl ring-1 ${copy.ring}`}>
                    <Icon className="h-7 w-7" aria-hidden="true" />
                  </div>
                  <p className="mt-6 inline-flex rounded-full bg-amber-100 px-3 py-1.5 text-[11px] font-extrabold uppercase tracking-wider text-amber-950 ring-1 ring-amber-200">
                    DEMO PAYMENT — no real charge
                  </p>
                  <h1 className="mt-4 font-display text-4xl font-semibold tracking-tight">
                    {copy.title}
                  </h1>
                  <p className="mt-3 text-[15px] leading-relaxed text-slate-600">{copy.text}</p>

                  <dl className="mt-7 grid gap-3 rounded-2xl bg-slate-50 p-5 text-sm sm:grid-cols-2">
                    <div>
                      <dt className="text-xs font-bold uppercase tracking-wider text-slate-400">Amount</dt>
                      <dd className="mt-1 text-lg font-extrabold">{amountLabel}</dd>
                    </div>
                    <div>
                      <dt className="text-xs font-bold uppercase tracking-wider text-slate-400">Order</dt>
                      <dd className="mt-1 font-mono text-base font-bold">{order.orderNumber}</dd>
                    </div>
                    {session.failureMessage && (
                      <div className="sm:col-span-2">
                        <dt className="text-xs font-bold uppercase tracking-wider text-slate-400">Provider message</dt>
                        <dd className="mt-1 text-sm font-semibold text-slate-700">{session.failureMessage}</dd>
                      </div>
                    )}
                  </dl>

                  <Link
                    href={returnUrl}
                    className="mt-7 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-6 py-3.5 text-sm font-extrabold text-white transition hover:bg-slate-800 sm:w-auto"
                  >
                    Return to ShopKit
                  </Link>
                </>
              );
            })()}
          </div>
        ) : (
          <MockPayForm
            sessionId={session.providerSessionId}
            amountLabel={amountLabel}
            orderNumber={order.orderNumber}
            expiresAtLabel={formatDateTime(session.expiresAt)}
          />
        )}
      </main>

      <footer className="border-t border-white/10">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-2 px-5 py-5 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <p className="flex items-center gap-2">
            <ShieldAlert className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
            Built-in mock PSP · accepts demo test cards only
          </p>
          <p>Card fields are never stored, logged or sent anywhere.</p>
        </div>
      </footer>
    </div>
  );
}
