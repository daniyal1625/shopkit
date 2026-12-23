import Link from "next/link";
import { Logo } from "@/components/logo";

export default function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-paper px-5 py-16">
      <div className="w-full max-w-lg text-center">
        <div className="flex justify-center">
          <Logo />
        </div>
        <p className="mt-10 font-display text-7xl font-semibold tracking-tight text-clay">404</p>
        <h1 className="mt-3 font-display text-4xl font-semibold tracking-tight">
          This shelf is empty.
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-ink-soft">
          The page or order you were looking for doesn&apos;t exist. Order links are
          private and unguessable, so double-check you have the full link.
        </p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <Link href="/products" className="btn-clay focus-ring">Browse the shop</Link>
          <Link href="/" className="btn-ghost focus-ring">Go home</Link>
        </div>
      </div>
    </div>
  );
}
