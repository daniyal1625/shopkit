# ShopKit — Security & Privacy Audit

**Date:** 2026-12-22
**Scope:** The complete ShopKit codebase in this repository — storefront, checkout, mock payment provider, webhook ingestion, admin back office, image uploads, session/auth, configuration, seed data and CI.
**Audit type:** Self-review performed as part of the build: line-by-line review of every route handler, server library and client component, the automated test suite (154 tests), dependency audits, and a live end-to-end walkthrough of the production build in headless Chrome.

This report records what was checked, how each control is enforced in code, the evidence behind it, what was fixed during development, and what limitations remain.

---

## 1. Result summary

| Area | Result |
|---|---|
| Admin authentication & sessions | Pass |
| Admin authorization (API + pages) | Pass — 401/403 enforced server-side on every admin route |
| CSRF / cross-origin protection | Pass |
| Checkout integrity (server-side pricing, totals, status) | Pass |
| Webhook security (raw-body HMAC, timing-safe, dedupe, amount checks) | Pass |
| Mock payment page (server-side session, no open redirect, no card storage) | Pass |
| Inventory integrity (row locks, no overselling under concurrency) | Pass |
| Order privacy (unguessable token, no enumeration) | Pass |
| Image uploads (magic bytes, allowlist, size, traversal, serving headers) | Pass |
| Injection / XSS / SSRF | Pass — nothing found |
| Security headers & CSP | Pass |
| Rate limiting | Pass |
| Secrets handling & production boot checks | Pass |
| Privacy (no real data, no card data, log hygiene) | Pass |
| Production dependency audit (`npm audit --omit=dev`) | **0 vulnerabilities** |
| Dev-only dependency advisories | 7 (5 moderate, 2 critical) — local test tooling only, not shipped |

No open high- or medium-severity findings remain in application code. Residual risks are listed in [§9](#9-residual-risks--accepted-limitations).

---

## 2. Methodology

1. **Threat-model walk** of every entry point: storefront pages, cart/checkout APIs, mock-pay page + API, webhook endpoint, uploads endpoint, admin APIs and pages, auth endpoints.
2. **Code review** of every file in `src/app`, `src/lib`, `src/db`, `src/components`, `scripts`, config (`next.config.ts`, `eslint.config.mjs`, `drizzle.config.ts`, `vitest.config.ts`), `.github/workflows/ci.yml`, `docker-compose.yml`, `.env.example`, `.gitignore`.
3. **Automated tests** — 10 Vitest suites, 154 tests, including negative/abuse cases and real concurrent database transactions (see [§8](#8-test-evidence)).
4. **Dependency audits** — `npm audit --omit=dev` and full `npm audit`.
5. **Live verification** — production build (`npm run build && npm run start`) exercised in headless Chrome: full purchase flows (approve, decline, cancel, expire, pending-polling), admin login/logout, product create with real image upload, stock adjustments, fulfillment through refund, admin cancel, product deletion; console and page-error logs monitored across every page (zero unexpected errors).

---

## 3. Controls verified

### 3.1 Authentication & session management

| Control | Implementation | Evidence |
|---|---|---|
| Admin-only login, guest-only shopping | Customers never authenticate; only `/api/admin/login` issues a session, and only for rows with `role = "admin"` (`src/lib/auth/session.ts:76`, `src/app/api/admin/login/route.ts`). Non-admin roles get 403. | `tests/integration/admin.test.ts` |
| Password hashing | argon2id via `@node-rs/argon2` with OWASP-recommended parameters (19 MiB memory, 2 iterations, 1 lane, 32-byte output) — `src/lib/auth/password.ts`. | Manual review; used by seed + login |
| No user enumeration / timing leaks | Unknown email performs a dummy argon2id verification (`fakeVerifyPassword`, constant `DUMMY_PASSWORD_HASH`) and every failure returns the same `401 "Invalid email or password."`. | `src/app/api/admin/login/route.ts` |
| Brute-force resistance | Login rate-limited per account per IP (5 / 15 min) and per IP (30 / 15 min) before password verification. | `src/app/api/admin/login/route.ts:42-47` |
| Session cookie integrity | Cookie `shopkit_admin_session` = `<token>.<hmac>`; `token` is 32 random bytes (base64url), `hmac = HMAC-SHA256(token, SESSION_SECRET)`, compared timing-safely. Forged or tampered cookies are rejected without a DB lookup. | `src/lib/auth/session.ts` |
| Token storage | Only `sha256(token)` (`tokenHash`) is stored in `admin_sessions`; a database leak does not yield usable cookies. Expired sessions are pruned at login. | `src/lib/auth/session.ts` |
| Cookie flags | `httpOnly`, `SameSite=Lax`, `Secure` in production, `Path=/`, 8-hour TTL. | `src/lib/auth/session.ts:45` |
| Logout | `POST /api/admin/logout` deletes the session row and clears the cookie. Live check: after logout `/admin` redirects to login and `document.cookie` is empty. | Live walkthrough |

### 3.2 Authorization (admin routes & pages)

- **API routes:** every admin handler calls `requireAdminApi(request)` before reading the body or multipart data (`src/lib/auth/guard.ts`). Anonymous, forged-cookie and non-admin callers get `401`/`403`; cross-origin mutations get `403`. Applied to:
  - `/api/admin/orders/[id]/transition`
  - `/api/admin/products` (GET list/POST create)
  - `/api/admin/products/[id]` (PATCH/DELETE)
  - `/api/admin/products/[id]/stock`
  - `/api/admin/uploads` (guard runs **before** parsing the multipart body, so anonymous uploads can't consume parsing resources)
- **Pages:** `src/app/admin/(dashboard)/layout.tsx` calls `requireAdminPage()`, so every dashboard page redirects anonymous visitors to `/admin/login?next=…`. Live check: visiting `/admin` anonymously redirects to `/admin/login?next=%2Fadmin`.
- `next` redirect targets are sanitised by `safeAdminNextPath` — only `/admin*` paths, rejecting `//` and backslashes (no open redirect).
- Tests in `tests/integration/admin.test.ts` assert 401/403 for anonymous and non-admin callers across these routes.

### 3.3 CSRF / cross-origin requests

- All state-changing browser-facing APIs (admin writes, login, cart mutations, checkout, mock-pay actions) call `isSameOrigin(request)`: a request with an `Origin` header must match the request URL origin or the configured `APP_URL` origin; mismatches are rejected with 403. Requests without an `Origin` header (same-site navigations, server-to-server) pass this check but still require authentication where applicable.
- Admin session and cart cookies are `SameSite=Lax`, so cross-site `POST`s do not carry them.
- The webhook endpoint deliberately does not use cookies or the same-origin check — it is authenticated by HMAC signature instead (§3.5).

### 3.4 Checkout integrity — never trust the client

- `POST /api/checkout` accepts only `{ items: [{ productId, quantity }], customer, shippingAddress }` validated by `checkoutSchema`. **No prices, totals, currency, status or amounts are accepted from the client.**
- `createCheckout` (`src/lib/orders/checkout.ts`):
  - caps cart lines (25) and quantity per line (10);
  - runs the expiry sweep first;
  - inside one transaction, locks products `FOR UPDATE` in sorted id order, rejects inactive or insufficiently available items (`available = stock − reserved`), reads prices from the database, recomputes subtotal/shipping/total in integer cents (`calculateTotals`), generates the order number and a 192-bit `publicToken` (`randomBytes(24).toString("base64url")`) and increments `reserved`;
  - then calls `provider.createSession(...)`; if session creation fails the order is cancelled and the reservation released.
- Cart cookies store only product IDs and quantities; totals are recomputed from the database on every render/API response.
- Order status is only ever changed by the state machine (§3.6) inside transactions.

### 3.5 Webhook endpoint — `POST /api/webhooks/payments`

| Requirement | Implementation |
|---|---|
| Raw body required | Reads `await request.text()` once; the exact raw string is what gets verified (no re-serialisation). |
| Size cap | Declared `content-length` and actual body both capped at 64 KB; oversized → 413. |
| Signature verification | Header `x-shopkit-signature: t=<unix>,v1=<hex>`; expected HMAC-SHA256 over `${timestamp}.${rawBody}` with `MOCK_WEBHOOK_SECRET`; compared with `crypto.timingSafeEqual` on equal-length buffers. Missing, malformed, stale (±300 s) or mismatched → **401**. |
| No session cookie needed | Webhook is cookie-independent, so it works PSP-to-server. |
| Rate limiting | 120 requests / minute per client IP (`rateLimitRequest(request, "webhook", 120, 60_000)`). |
| Idempotency | Inside the reconciliation transaction, the event envelope's `id` is inserted into `webhook_events` with `ON CONFLICT DO NOTHING`; a conflict returns `duplicate` and changes nothing. |
| Re-validated against the database | Event must reference a known pending session; amount and currency must match the session/order exactly; order must still be `pending_payment`; stock invariant `stock >= qty && reserved >= qty` must hold for every line. |
| Atomic reconciliation | Session, order and products are locked `FOR UPDATE`; on success the order becomes `paid`, session becomes `paid`, `stock` and `reserved` are decremented, and a history row is appended — all in one transaction. Failure/cancel/expiry events release the reservation and cancel the order with an explicit `cancelReason`. |
| Unknown/unhandled events | Ignored safely (`ignored`) and acknowledged. Internal errors return 500 so the PSP retries. |
| Log hygiene | Logs include only event ID, event type and a short outcome message — never payload bodies, secrets or card data. |

Evidence: `tests/unit/webhook-signature.test.ts` (17 tests: signing, tolerance, tampering, malformed headers, wrong secret, replay window) and `tests/integration/checkout-webhooks.test.ts` (18 tests: happy path, duplicate delivery, concurrent duplicate delivery, amount/currency mismatch, unknown session, already-paid session, wrong order status, stock invariant violation, failure events, expiry sweep, concurrency inventory).

### 3.6 Order state machine

`src/lib/orders/state-machine.ts` defines the only legal transitions:

```
pending_payment → paid | cancelled
paid            → fulfilling | refunded
fulfilling      → shipped | refunded
shipped         → delivered | refunded
delivered       → refunded
cancelled, refunded → (terminal)
```

- All status changes (webhook reconciler, admin transitions, expiry sweep) validate against this map, write the corresponding timestamp column and append an `order_status_history` row.
- Admin actions are mapped to legal targets by `availableAdminActions(status)`; the API re-validates server-side (a stale or forged action returns 409 and the UI refreshes).
- Refunds call `provider.refund()` first and store the returned provider refund ID (`mrf_…`) on the order. Restocking on refund happens only when the order has not shipped yet.
- Admin cancel is only available for unpaid orders and releases the reservation.
- Evidence: `tests/unit/state-machine.test.ts` (26 tests, incl. exhaustive allowed/forbidden pairs) and the transition sections of `tests/integration/admin.test.ts`.

### 3.7 Mock payment provider & demo page

- **Server-side session lookup.** `/mock-pay/[sessionId]` renders amount, currency, order number, merchant name and state exclusively from the `payment_sessions` row looked up by the unguessable `mps_<base64url>` ID. Nothing displayed is taken from query parameters; unknown IDs → 404; already-completed sessions render a read-only state.
- **No tampering surface.** `POST /api/mock-pay/[sessionId]` accepts only `{ action: "pay" | "cancel" | "expire" }` (+ card fields for `pay`), validated by Zod (`mockPaySchema`). Amount and currency come from the session row, never from the request.
- **No open redirects.** The response `redirectUrl` is always `getAppUrl("/order/" + order.publicToken)`. The provider's `returnUrl` is stored when the session is created from the server (`getAppUrl`), and the webhook delivery URL is fixed to `/api/webhooks/payments` on the configured base URL (allowed origins: `INTERNAL_APP_URL` / `APP_URL`) — never derived from request input.
- **Card data is never persisted, logged or transmitted.** The pay endpoint strips and normalises the card number only to look it up in the fixed `MOCK_TEST_CARDS` table (`4242…` approve, `4000…0002` decline, `4000…0002`/`9995` insufficient funds). Unknown numbers return 422. Expiry/CVC/name are validated for shape only and discarded. The UI is branded **DEMO PAYMENT — no real charge** and states that no real card should be entered.
- **Rate limit:** 40 actions / minute per IP, plus same-origin check. Already-paid/completed sessions are no-ops.
- **Refund:** `provider.refund()` produces a deterministic `mrf_` ID from `sha256(idempotencyKey:amount:currency)` so retries are idempotent.
- Evidence: `tests/integration/mock-payments.test.ts` (14 tests).

### 3.8 Inventory & concurrency

- Row locks via Drizzle `.for("update")` on products in a deterministic order (sorted by id) during checkout; expiry sweep uses `.for("update", { skipLocked: true })` so concurrent sweeps do not block each other.
- Available stock is `stock − reserved`. Checkout requires `available >= qty`; payment success asserts `stock >= qty && reserved >= qty` before decrementing; failure/cancel/expiry releases `reserved` only.
- Cart add/update rejects quantities above available stock and caps quantity at 10 per line.
- Admin stock adjustments require a reason, record an audit row in `stock_adjustments`, and cannot drive `stock` below zero.
- Evidence: concurrency tests in `tests/integration/checkout-webhooks.test.ts` run parallel checkouts/payments against PostgreSQL and assert exactly one winner and never-negative inventory; see [§8](#8-test-evidence).

### 3.9 Order privacy

- Confirmation/summary pages are addressed only by `/order/<publicToken>` where `publicToken` is 24 random bytes base64url (192 bits). Order IDs are UUIDs never exposed in URLs.
- No endpoint or page allows lookup by order number, email or ID without the token.
- Order pages set `robots: { index: false, follow: false }` and carry a "Private link" notice.
- `tests/integration/cart-and-public.test.ts` verifies unknown tokens get 404 and data is only returned for the exact token.

### 3.10 Image uploads

| Control | Implementation (`src/lib/uploads.ts`, `src/app/api/admin/uploads/route.ts`, `src/app/uploads/[key]/route.ts`) |
|---|---|
| Authentication first | `requireAdminApi` runs before the multipart body is read. |
| Allowlist by content | Magic-byte sniffing for PNG (`89 50 4E 47 0D 0A 1A 0A`), JPEG (`FF D8 FF`) and WebP (`RIFF`…`WEBP`). SVG, HTML, PDF, GIF and everything else → 415. |
| Declared type consistency | If a `Content-Type` is supplied it must equal the sniffed type, else 415 `TYPE_MISMATCH`. |
| Size caps | Requests over 3 MB (plus 256 KB multipart overhead) rejected early by `content-length` and again on actual bytes; empty files → 400. |
| Random keys | `randomBytes(16).toString("hex")` + extension from the sniffed type — no user-controlled filename ever touches disk. Writes use `flag: "wx"` (fail if exists). |
| Path traversal | `resolveUploadPath` requires the key to match `/^[a-f0-9]{32}\.(png|jpg|webp)$/` and checks `path.dirname(resolved) === base`. Applies to both write and read. |
| Serving headers | `/uploads/[key]` sets `Content-Type` from the key extension only, `X-Content-Type-Options: nosniff`, `Content-Disposition: inline`, immutable cache; invalid/missing keys → 404. |
| Rate limit | 30 uploads / 10 min per IP; admin writes 120 / min. |

Evidence: `tests/unit/uploads.test.ts` (21 tests: each format accepted, SVG/HTML/text rejected, type mismatch, empty, size boundary, key pattern, traversal variants) and `tests/integration/admin.test.ts` (anonymous upload rejected 401).

### 3.11 Injection, XSS, SSRF

- **SQL:** Drizzle ORM query builder and parameterised tagged templates only; no string-concatenated SQL anywhere in application code. `pgErrorCode` walks Drizzle's error `cause` chain to map database errors (e.g. unique violations) to appropriate HTTP responses (409) instead of 500s, avoiding error-detail leakage.
- **XSS:** No `dangerouslySetInnerHTML`, no `innerHTML`, no `eval`. React escapes all rendered values. Product descriptions are rendered as text. User-supplied URLs (image URLs) are validated to be local `/uploads/...` or `/products/...` paths by product schemas.
- **Open redirects:** `safeAdminNextPath` (admin login) and `getAppUrl`-only redirects (mock pay, checkout) — both server-constrained.
- **SSRF:** The only outbound network call is the mock provider delivering its webhook to the fixed path on the configured base URL; destination origins are restricted to `INTERNAL_APP_URL` / `APP_URL`. No user input influences outbound destinations. No webhooks to user URLs, no remote image fetching.
- **Input validation:** Every JSON body is parsed with `parseJsonSafely` (size/parse guard) then validated by Zod 4 schemas in `src/lib/validation.ts`.

### 3.12 Security headers

Configured in `next.config.ts` for all responses:

- `Content-Security-Policy`: `default-src 'self'; script-src 'self' 'unsafe-inline'` (`'unsafe-eval'` added only in development); `style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`; `upgrade-insecure-requests` in production.
- `X-Frame-Options: DENY`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()`
- `Cross-Origin-Opener-Policy: same-origin`
- `poweredByHeader: false`
- HSTS is intentionally not set by the app and should be enabled at the hosting platform/TLS terminator.

### 3.13 Rate limiting

Fixed-window per-IP limiter (`src/lib/rate-limit.ts`, `src/lib/api.ts`), returning `429` with `Retry-After`:

| Scope | Limit | Window |
|---|---|---|
| Admin login (per account + IP pair) | 5 | 15 min |
| Admin login (per IP) | 30 | 15 min |
| Checkout creation | 10 | 10 min |
| Cart mutations | 120 | 1 min |
| Mock-pay actions | 40 | 1 min |
| Admin writes (products, stock, transitions) | 120 | 1 min |
| Admin uploads | 30 | 10 min |
| Webhooks | 120 | 1 min |

### 3.14 Secrets, configuration & production safeguards

- `.env` is gitignored; `.env.example` contains placeholder-only values and is committed.
- `src/lib/env.ts` validates all env vars with Zod at first use. `assertProductionEnv()` (invoked through `getServerEnv()`) throws in production if `SESSION_SECRET`, `MOCK_WEBHOOK_SECRET` or `DATABASE_URL` are missing/malformed or still match placeholder patterns, or if `APP_URL` is not HTTPS (localhost excepted).
- CI secrets are throwaway test values scoped to the ephemeral workflow and are clearly named as test-only fixtures; no real credentials exist in the repository.
- Seed script rejects placeholder `ADMIN_PASSWORD` values and any password shorter than 8 characters.
- No secrets are printed in logs; the seed script prints the admin email only and refers to `ADMIN_PASSWORD` by variable name.
- `scripts/seed.ts` truncates and repopulates tables deliberately (dev/demo tool); it is not exposed via any HTTP route.

### 3.15 Privacy

- **Zero personal data.** Seeds use `@example.com` addresses, fictional names and generic invented products; there is no real person, company or brand referenced in code, config, seeds or docs.
- **No card data.** The mock payment form accepts only test scenario numbers; the server never writes, logs or forwards card fields. The order confirmation page states no real card was charged, stored or transmitted.
- **Minimal collection.** Guest checkout collects contact/shipping solely to store the demo order; nothing is sent to third parties, there are no analytics/tracking scripts and no external fonts/CDNs (CSP `default-src 'self'`).
- **Logging.** Server logs contain event metadata (IDs, outcomes, error codes) — not customer PII, not credentials, not request bodies.

---

## 4. Dependency audit

**`npm run audit:prod` (`npm audit --omit=dev`) → `found 0 vulnerabilities`.**

Full `npm audit` (including dev dependencies) reports **7 vulnerabilities (5 moderate, 2 critical)** confined to the local test tooling chain:

| Package | Severity | Notes |
|---|---|---|
| `esbuild <=0.24.2` | Moderate | Dev-server request exposure (GHSA-67mh-4wv8-2f99); only used by Vite/Vitest during local test runs, never shipped |
| `tinypool <=2.1.1` | Critical (dev) | Reachable only through Vitest's worker pool |
| `@vitest/mocker <=4.1.11` | Moderate/Critical (dev) | Pulled in by the installed Vitest major |

`npm audit fix --force` would upgrade Vitest across a breaking major; this was deliberately deferred because the affected code never runs in production or CI deployment artifacts. Production dependencies were upgraded during the build (Next.js 16.5.3, React 19.3.1, drizzle-orm 0.45.4, zod 4.6.7, eslint-config-next 16.5.3) specifically to reach zero runtime advisories.

---

## 5. Findings resolved during development

| # | Finding | Resolution |
|---|---|---|
| 1 | Drizzle 0.44+ wraps driver errors, so Postgres unique-violation errors surfaced as generic 500s | Added `src/lib/pg-errors.ts` to walk the `cause` chain and map known codes (e.g. `23505` → 409). Verified by admin/product integration tests. |
| 2 | Production dependency audit initially reported vulnerabilities in Next/React/Drizzle/Zod/lint tooling | Upgraded to current patched releases until `npm audit --omit=dev` reported 0. |
| 3 | Turbopack build-time tracing warned/errored on runtime-resolved paths (`UPLOAD_DIR`) | Marked dynamic paths with `/* turbopackIgnore: true */` after validating and confining them with `path.dirname` checks. |
| 4 | React Compiler lint rules flagged unsafe patterns in client components (manual cookie/document effects, list keys) | Refactored to `router.replace`/`router.refresh`, proper `key` props and server-driven cookies; lint clean. |
| 5 | ESLint 9 flat-config incompatibility with legacy `.eslintrc` | Migrated to `eslint.config.mjs` flat config with `eslint-config-next` 16. |
| 6 | Admin UI could show actions that a concurrent change had made invalid | API re-validates against the state machine and returns 409; the client refreshes on conflict. Upload guard moved before multipart parsing to avoid unauthenticated body parsing. |

---

## 6. Abuse-case walkthrough (what an attacker cannot do)

- **Forge an order as paid without paying:** webhook requires a valid HMAC over the raw body with `MOCK_WEBHOOK_SECRET`; the pay button path always goes through the same signed delivery. Flipping status client-side affects nothing — status is only read from the DB.
- **Replay or duplicate a webhook:** timestamps older than 300 s are rejected; event IDs are deduplicated; already-paid sessions and non-pending orders are refused (`session_already_paid`, `order_not_pending_payment`), and duplicate deliveries return `duplicate` without side effects.
- **Pay a different amount:** amounts/currency come from the server-side session; webhook amounts are compared with the session/order and mismatches are rejected.
- **Tamper with the mock-pay page:** amount, order, merchant and return URL come from the DB row keyed by the unguessable session ID; query params are ignored; redirects are always to the configured app URL.
- **Access admin APIs anonymously:** every admin route responds 401/403 before doing any work; admin pages redirect to login.
- **Ride a victim admin's session from another site:** `SameSite=Lax` cookie + same-origin `Origin` check on mutations; session token also HMAC-signed.
- **Brute-force login:** per-account and per-IP limits; argon2id cost; uniform error message and timing equalisation.
- **Upload a web shell / SVG/HTML:** rejected by magic-byte sniffing and allowlist; files stored under random keys with inert raster extensions and served with `nosniff` and fixed `Content-Type`.
- **Traverse the filesystem via upload key:** key regex + directory check on both read and write; every variant tested.
- **Oversell the last unit:** row locking in checkout and payment, available = `stock − reserved`, concurrency tests.
- **Enumerate orders:** 192-bit token only; 404 otherwise; pages `noindex`.
- **Open redirect via `next` or return URL:** path allowlist for admin `next`; app-URL-only redirects elsewhere.
- **Inject SQL/XSS/SSRF:** Drizzle parameterisation, React escaping, no HTML injection sinks, no user-controlled outbound requests.

---

## 7. Rate-limit & header verification

- Rate limits verified by `tests/unit/rate-limit.test.ts` and targeted integration assertions (login lockout after 5 failures for the same account, checkout limiter).
- Security headers verified in live responses during the headless-Chrome walkthrough (CSP, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, no `X-Powered-By`).

---

## 8. Test evidence

Final run (`npm run test`): **10 files passed, 154 tests passed** (~18 s).

| Suite | Tests | Security-relevant coverage |
|---|---|---|
| `tests/unit/state-machine.test.ts` | 26 | Exhaustive legal/illegal transitions; admin action mapping; terminal states |
| `tests/unit/webhook-signature.test.ts` | 17 | HMAC computation/verification, timestamp window, tampered body/header/secret, malformed envelopes |
| `tests/unit/uploads.test.ts` | 21 | Magic-byte detection for PNG/JPEG/WebP; SVG/HTML/GIF/empty rejection; declared-vs-actual mismatch; 3 MB limit; key pattern & path traversal variants |
| `tests/unit/money-validation.test.ts` | 15 | Integer-cent math, free-shipping threshold, strict price parsing, checkout/admin schema bounds |
| `tests/unit/cart-cookie.test.ts` | 7 | Cookie encode/decode round-trip, malformed/tampered payloads, quantity limits |
| `tests/unit/rate-limit.test.ts` | 6 | Window enforcement, reset, IP extraction |
| `tests/integration/checkout-webhooks.test.ts` | 18 | Server-side pricing, reservation/release, **concurrent checkout no-oversell**, signed webhook reconciliation, idempotent/duplicate/concurrent deliveries, amount/currency mismatch, stock invariant, failure events, expiry sweep |
| `tests/integration/mock-payments.test.ts` | 14 | Session creation/lookup, test-card scenarios, unknown card 422, cancel/expire, non-pending no-ops, refund idempotency, fixed webhook destination |
| `tests/integration/admin.test.ts` | 23 | Anonymous/non-admin 401/403 across admin APIs; login/logout; CSRF origin checks; product CRUD; stock adjustments; order transitions; upload authorization |
| `tests/integration/cart-and-public.test.ts` | 7 | Cart API behaviour, stock-limited adds, public order access only via valid token |

**Live walkthrough (production build, headless Chrome):** home → catalog → search → product → add to cart → checkout → mock pay (approve → `paid`, stock 18→16, cart cleared; decline → `cancelled`/`card_declined`, stock released; cancel; expire) → pending page with auto-refresh after webhook; admin login → dashboard → product create with real PNG upload → stock adjustments (−2 damaged, +4 restock, audited) → orders list → fulfill → ship → deliver → refund (`mrf_…` recorded) → admin cancel of pending order (stock released) → product delete → logout (session revoked, `/admin` redirects). Console/page-error log across all pages: zero issues.

Lint (`npm run lint`), typecheck (`npm run typecheck`) and production build (`npm run build`) are clean; CI runs the same pipeline plus `npm run audit:prod`.

---

## 9. Residual risks & accepted limitations

| Risk / limitation | Assessment & mitigation |
|---|---|
| **Mock PSP is not a real payment provider** | It is intentionally demo-only and labelled as such everywhere. It must not be used to process real payments. A real integration must replace `MockPaymentProvider` with a provider that follows the same `PaymentProvider` contract (signature verification, server-side amount/currency, idempotency). |
| **In-memory rate limiter** | Per-process only; resets on restart and is not shared across multiple instances. Adequate for a single-instance demo; replace with a shared store (Redis/Upstash) before horizontal scaling. |
| **Client IP trust** | `getClientIp` uses the first `X-Forwarded-For` hop (or `X-Real-IP`). Behind a proxy that does not overwrite these headers, an attacker could spoof rate-limit keys. Deploy behind a proxy that sets them authoritatively. |
| **Local upload storage** | `UPLOAD_DIR` is local disk; ephemeral on serverless platforms and not shared across instances. Use object storage for production deployments. |
| **Magic-byte-only image validation** | Files are confirmed to be real PNG/JPEG/WebP with correct signatures but are not decoded/re-encoded, so malformed-but-valid-header files are not sanitised. Residual risk is low because files are served only as inert images with `nosniff` and a fixed `Content-Type`; add re-encoding (e.g. `sharp`) if untrusted admins are ever introduced. |
| **HSTS not set by the app** | Must be enabled at the host/reverse proxy where TLS terminates. |
| **CSP allows `'unsafe-inline'` for scripts/styles** | Required for Next.js inline bootstrap/hydration scripts and Tailwind-injected styles in this setup. Framing is blocked (`frame-ancestors 'none'`), `object-src`/`base-uri`/`form-action` are locked down, and there are no HTML-injection sinks. Nonce-based CSP is a possible hardening step. |
| **Single seeded admin, no OTP/MFA/reset flow** | Deliberate v1 scope: one admin created from env by the seed script. Add MFA and a rotation workflow before multi-admin production use. |
| **Dev-only dependency advisories** | 7 advisories in Vitest's tooling chain (`esbuild`, `tinypool`, `@vitest/mocker`); none are part of the production bundle (`npm audit --omit=dev` = 0). Revisit when upgrading Vitest. |
| **Seed script is destructive** | `npm run db:seed` truncates all tables; it is a CLI-only dev tool and not reachable over HTTP. Never point it at production data you want to keep. |
| **Order token is a bearer capability** | Anyone with the link can view that order (by design, no accounts). Tokens are 192-bit random, `noindex`, and never logged in order URLs by the app. |

---

## 10. Sign-off

All security and privacy requirements for the ShopKit v1 brief were verified in code, tests and a live walkthrough of the production build. Production runtime dependencies audit to **0 vulnerabilities**; the only remaining advisories are dev-only test tooling. The residual items in §9 are documented limitations with clear mitigation paths, none of which block using the project as a portfolio demo.
