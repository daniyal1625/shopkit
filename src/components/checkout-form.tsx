"use client";

import { ArrowRight, Lock, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent, type InputHTMLAttributes } from "react";
import { ProductImage } from "@/components/product-image";
import type { CartDetails } from "@/lib/cart";
import { formatMoney } from "@/lib/money";

type CheckoutFormProps = {
  details: CartDetails;
};

const INITIAL_FORM = {
  email: "",
  customerName: "",
  phone: "",
  addressLine1: "",
  addressLine2: "",
  city: "",
  region: "",
  postalCode: "",
  country: "US",
};

type FormState = typeof INITIAL_FORM;
type FieldErrors = Record<string, string[] | undefined>;

const COUNTRIES = [
  { code: "US", name: "United States" },
  { code: "CA", name: "Canada" },
  { code: "GB", name: "United Kingdom" },
  { code: "AU", name: "Australia" },
  { code: "DE", name: "Germany" },
  { code: "FR", name: "France" },
];

type FieldProps = InputHTMLAttributes<HTMLInputElement> & {
  id: keyof FormState;
  label: string;
  errors?: string[];
  optional?: boolean;
};

function Field({ id, label, errors, optional, className, ...props }: FieldProps) {
  return (
    <div className={className}>
      <label htmlFor={id} className="field-label">
        {label}
        {optional && <span className="ml-1 font-normal text-ink-soft/70">(optional)</span>}
      </label>
      <input
        id={id}
        name={id}
        aria-invalid={errors && errors.length > 0 ? true : undefined}
        aria-describedby={errors && errors.length > 0 ? `${id}-error` : undefined}
        className={`field-input ${errors && errors.length > 0 ? "border-danger" : ""}`}
        {...props}
      />
      {errors && errors.length > 0 && (
        <p id={`${id}-error`} className="field-error">
          {errors[0]}
        </p>
      )}
    </div>
  );
}

export function CheckoutForm({ details }: CheckoutFormProps) {
  const [form, setForm] = useState<FormState>(INITIAL_FORM);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    if (fieldErrors[key]) {
      setFieldErrors((current) => ({ ...current, [key]: undefined }));
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setFieldErrors({});
    try {
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = (await response.json().catch(() => null)) as
        | { error?: string; fieldErrors?: FieldErrors; redirectUrl?: string }
        | null;
      if (!response.ok || !data?.redirectUrl) {
        setError(data?.error ?? "Checkout could not be started. Please try again.");
        if (data?.fieldErrors) setFieldErrors(data.fieldErrors);
        setPending(false);
        return;
      }
      // Redirect to the mock provider's hosted-style page. Keep the button
      // disabled while the browser navigates.
      window.location.assign(data.redirectUrl);
    } catch {
      setError("Network error. Please try again.");
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="mt-9 grid gap-8 lg:grid-cols-12">
      <div className="space-y-6 lg:col-span-7">
        {error && (
          <div
            role="alert"
            className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3.5 text-sm font-semibold leading-relaxed text-danger"
          >
            {error}
            {Object.keys(fieldErrors).length > 0 && (
              <span className="mt-1 block font-medium">Check the highlighted fields below.</span>
            )}
          </div>
        )}

        <section className="rounded-[1.75rem] border border-line bg-cream p-5 sm:p-7">
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-ink font-display text-sm font-semibold text-cream">
              1
            </span>
            <div>
              <h2 className="font-display text-2xl font-semibold tracking-tight">Contact</h2>
              <p className="text-xs text-ink-soft">Guest checkout — no account needed.</p>
            </div>
          </div>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <Field
              id="email"
              label="Email address"
              type="email"
              autoComplete="email"
              inputMode="email"
              maxLength={254}
              placeholder="you@example.com"
              value={form.email}
              onChange={(event) => update("email", event.target.value)}
              errors={fieldErrors.email}
              className="sm:col-span-2"
              required
            />
            <Field
              id="customerName"
              label="Full name"
              type="text"
              autoComplete="name"
              maxLength={100}
              placeholder="Jordan Demo"
              value={form.customerName}
              onChange={(event) => update("customerName", event.target.value)}
              errors={fieldErrors.customerName}
              required
            />
            <Field
              id="phone"
              label="Phone"
              optional
              type="tel"
              autoComplete="tel"
              maxLength={30}
              placeholder="+1 555 0100"
              value={form.phone}
              onChange={(event) => update("phone", event.target.value)}
              errors={fieldErrors.phone}
            />
          </div>
          <p className="mt-4 text-xs leading-relaxed text-ink-soft">
            Demo data only — use an @example.com address if you&apos;d like to stay
            fully anonymous. This demo never sends email.
          </p>
        </section>

        <section className="rounded-[1.75rem] border border-line bg-cream p-5 sm:p-7">
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-ink font-display text-sm font-semibold text-cream">
              2
            </span>
            <div>
              <h2 className="font-display text-2xl font-semibold tracking-tight">Shipping address</h2>
              <p className="text-xs text-ink-soft">Used for this demo order only.</p>
            </div>
          </div>
          <div className="mt-5 grid gap-4 sm:grid-cols-6">
            <Field
              id="addressLine1"
              label="Street address"
              type="text"
              autoComplete="address-line1"
              maxLength={120}
              placeholder="100 Demo Street"
              value={form.addressLine1}
              onChange={(event) => update("addressLine1", event.target.value)}
              errors={fieldErrors.addressLine1}
              className="sm:col-span-6"
              required
            />
            <Field
              id="addressLine2"
              label="Apartment, suite, etc."
              optional
              type="text"
              autoComplete="address-line2"
              maxLength={120}
              placeholder="Apt 4B"
              value={form.addressLine2}
              onChange={(event) => update("addressLine2", event.target.value)}
              errors={fieldErrors.addressLine2}
              className="sm:col-span-6"
            />
            <Field
              id="city"
              label="City"
              type="text"
              autoComplete="address-level2"
              maxLength={80}
              placeholder="Sampleville"
              value={form.city}
              onChange={(event) => update("city", event.target.value)}
              errors={fieldErrors.city}
              className="sm:col-span-3"
              required
            />
            <Field
              id="region"
              label="State / region"
              type="text"
              autoComplete="address-level1"
              maxLength={80}
              placeholder="CA"
              value={form.region}
              onChange={(event) => update("region", event.target.value)}
              errors={fieldErrors.region}
              className="sm:col-span-3"
              required
            />
            <Field
              id="postalCode"
              label="Postal code"
              type="text"
              autoComplete="postal-code"
              maxLength={20}
              placeholder="90001"
              value={form.postalCode}
              onChange={(event) => update("postalCode", event.target.value)}
              errors={fieldErrors.postalCode}
              className="sm:col-span-3"
              required
            />
            <div className="sm:col-span-3">
              <label htmlFor="country" className="field-label">Country</label>
              <select
                id="country"
                name="country"
                autoComplete="country"
                value={form.country}
                onChange={(event) => update("country", event.target.value)}
                aria-invalid={fieldErrors.country && fieldErrors.country.length > 0 ? true : undefined}
                className={`field-input ${fieldErrors.country?.length ? "border-danger" : ""}`}
              >
                {COUNTRIES.map((country) => (
                  <option key={country.code} value={country.code}>
                    {country.name}
                  </option>
                ))}
              </select>
              {fieldErrors.country?.[0] && (
                <p id="country-error" className="field-error">{fieldErrors.country[0]}</p>
              )}
            </div>
          </div>
        </section>

        <div className="flex items-start gap-3 rounded-2xl border border-clay/20 bg-clay-soft/60 px-4 py-4 text-sm leading-relaxed text-ink">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-clay" aria-hidden="true" />
          <p>
            <span className="font-extrabold">Next: DEMO PAY.</span> Submitting creates
            your order and holds stock for 30 minutes, then opens a clearly labeled
            test payment page. No real charge can ever be made.
          </p>
        </div>
      </div>

      <aside className="lg:col-span-5">
        <div className="sticky top-36 rounded-[1.75rem] border border-line bg-cream p-6">
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-display text-2xl font-semibold tracking-tight">Your order</h2>
            <Link href="/cart" className="focus-ring rounded-lg text-xs font-bold text-clay underline underline-offset-4">
              Edit bag
            </Link>
          </div>

          <ul className="mt-5 space-y-3.5">
            {details.lines.map((line) => (
              <li key={line.productId} className="flex items-center gap-3.5">
                <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-mist">
                  <ProductImage
                    src={line.imageUrl}
                    alt={line.name}
                    className="h-full w-full object-cover"
                  />
                  <span className="absolute right-1 top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-ink px-1 text-[10px] font-extrabold text-cream">
                    {line.quantity}
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold">{line.name}</p>
                  <p className="text-xs text-ink-soft">{formatMoney(line.unitPriceMinor)} each</p>
                </div>
                <p className="text-sm font-extrabold">{formatMoney(line.lineTotalMinor)}</p>
              </li>
            ))}
          </ul>

          <dl className="mt-5 space-y-3 border-t border-line pt-5 text-sm">
            <div className="flex items-center justify-between">
              <dt className="text-ink-soft">Subtotal</dt>
              <dd className="font-bold">{formatMoney(details.subtotalMinor)}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-ink-soft">Shipping</dt>
              <dd className="font-bold">
                {details.shippingMinor === 0 ? "Free" : formatMoney(details.shippingMinor)}
              </dd>
            </div>
            <div className="flex items-center justify-between border-t border-line pt-3 text-lg">
              <dt className="font-extrabold">Total due</dt>
              <dd className="font-extrabold">{formatMoney(details.totalMinor)}</dd>
            </div>
          </dl>

          <button type="submit" disabled={pending} className="btn-clay focus-ring mt-6 h-12 w-full">
            {pending ? (
              "Starting secure demo session…"
            ) : (
              <>
                <Lock className="h-4 w-4" aria-hidden="true" />
                Continue to demo payment
              </>
            )}
          </button>
          <p className="mt-3 flex items-center justify-center gap-1.5 text-[11px] font-semibold text-ink-soft">
            Total is calculated again on the server from database prices.
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </p>
        </div>
      </aside>
    </form>
  );
}
