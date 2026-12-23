# ShopKit

A portfolio-quality consumer storefront with a complete checkout flow, a self-contained **mock payment provider**, and a role-gated admin back office — built with Next.js App Router, TypeScript, PostgreSQL and Drizzle ORM.

No real payment account, no real customer data, no external services required. Every payment is a clearly labelled **DEMO** that runs through the same server-to-server, HMAC-signed webhook flow a real PSP would use, so the mock provider can be swapped for a real one without touching the order lifecycle.

**Live demo:** [shopkit-pi-eight.vercel.app](https://shopkit-pi-eight.vercel.app) (mock payments only — never enter real card details)

**GitHub:** [github.com/daniyal1625/shopkit](https://github.com/daniyal1625/shopkit)

---

## Table of contents

- [Highlights](#highlights)
- [Screenshots](#screenshots)
- [Tech stack](#tech-stack)
- [Architecture](#architecture)
- [Payment flow](#payment-flow)
- [Order state machine](#order-state-machine)
- [Stock reservation model](#stock-reservation-model)
- [Getting started](#getting-started)
- [Trying the demo](#trying-the-demo)
- [Environment variables](#environment-variables)
- [Scripts](#scripts)
- [Testing](#testing)
- [Security model](#security-model)
- [Project structure](#project-structure)
- [Design decisions](#design-decisions)
- [Deployment notes](#deployment-notes)
- [Out of scope & limitations](#out-of-scope--limitations)
- [License](#license)

---

## Highlights

**Storefront**
- Catalog with category filters, search, sorting and pagination-ready cards; product detail pages with stock status, gallery and quantity picker.
- Cart persisted in an `httpOnly` cookie; quantities and totals are always recomputed on the server from database prices (the client never sends a price).
- Guest checkout: contact + shipping form creates a `pending_payment` order, reserves stock, and opens a payment session.
- Hosted-style demo payment page (`/mock-pay/[sessionId]`) branded **DEMO PAYMENT — no real charge**, accepting only fixed test card numbers. Includes buttons to simulate **pay**, **cancel** and **session expiry**.
- Payment confirmation arrives via a server-to-server webhook signed with HMAC-SHA256 over the raw request body, verified with a timing-safe compare and deduplicated by event ID.
- Private order confirmation page at `/order/[token]` using an unguessable 24-byte token. Pending orders poll and update themselves when the webhook lands. Shows approved, declined, cancelled, expired, refunded and in-fulfilment states.

**Admin back office** (`/admin`, role-gated)
- Email + password login (argon2id). Session is a signed `httpOnly` cookie; the database stores only a SHA-256 hash of the session token.
- Dashboard with live stats (revenue, orders by state, low stock, sold out).
- Product CRUD with validated fields, image upload (magic-byte verified PNG/JPEG/WebP only, max 3 MB, random storage keys), and an audited stock-adjustment trail.
- Order list and detail with only the **valid** next actions for the current status: start fulfillment, ship, deliver, admin-cancel (unpaid orders), and full refund via `provider.refund()`.

**Engineering**
- 154 Vitest tests across 10 files (6 unit, 4 integration against a real PostgreSQL database), including concurrency tests proving stock never oversells.
- Strict TypeScript, ESLint 9 flat config, Tailwind CSS v4, Zod validation at every boundary.
- Security headers including a strict CSP, `X-Frame-Options`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`.
- Rate limiting on login, checkout, cart mutations, uploads, mock-pay actions and webhooks.
- GitHub Actions CI: lint → typecheck → test → build → production dependency audit.
- `npm audit --omit=dev` reports **0 vulnerabilities**.

---

## Screenshots

All screenshots were captured from a real headless Chrome session against the production build (`npm run build && npm run start`) with seeded data — see [`docs/screenshots`](docs/screenshots).

### Storefront & checkout

| | |
|---|---|
| **Home page** — editorial hero, featured products, categories | **Catalog** — search, category filter, sort |
| ![Home page](docs/screenshots/01-home.png) | ![Catalog](docs/screenshots/02-catalog.png) |
| **Search** — "ceramic" narrows the catalog | **Product detail** — pricing, stock, add to cart |
| ![Search results](docs/screenshots/03-catalog-search.png) | ![Product detail](docs/screenshots/04-product-detail.png) |
| **Cart** — server-computed totals, free-shipping progress | **Checkout** — guest contact & shipping form |
| ![Cart](docs/screenshots/05-cart.png) | ![Checkout](docs/screenshots/06-checkout.png) |
| **Demo payment page** — clearly labelled, test cards only | **Order paid** — signed webhook confirmed |
| ![Mock payment page](docs/screenshots/07-mock-pay.png) | ![Paid order](docs/screenshots/08-order-paid.png) |
| **Order declined** — test card declined, stock released | **Order pending** — auto-refreshes when webhook arrives |
| ![Declined order](docs/screenshots/09-order-declined.png) | ![Pending order](docs/screenshots/10-order-pending.png) |

### Admin back office

| | |
|---|---|
| **Admin login** — argon2id, rate-limited | **Dashboard** — live stats |
| ![Admin login](docs/screenshots/11-admin-login.png) | ![Admin dashboard](docs/screenshots/12-admin-dashboard.png) |
| **Products** — stock badges and quick actions | **New product** — validated form with image upload |
| ![Admin products](docs/screenshots/13-admin-products.png) | ![New product](docs/screenshots/14-admin-product-new.png) |
| **Edit product** — uploaded image + stock adjustment trail | **Orders** — every lifecycle state |
| ![Edit product](docs/screenshots/15-admin-product-edit.png) | ![Admin orders](docs/screenshots/16-admin-orders.png) |
| **Order detail** — only valid transitions are offered | **Delivered** — timeline with all timestamps |
| ![Order detail](docs/screenshots/17-admin-order-detail.png) | ![Delivered order](docs/screenshots/18-admin-order-delivered.png) |
| **Refunded** — provider refund ID recorded | Full-length home page |
| ![Refunded order](docs/screenshots/19-admin-order-refunded.png) | ![Home full page](docs/screenshots/01-home-full.png) |

---

## Tech stack

| Layer | Choice |
|---|---|
| Framework | Next.js 16.5.3 (App Router, Route Handlers on the Node runtime) |
| UI | React 19.3.1, Tailwind CSS v4, lucide-react |
| Language | TypeScript (strict) |
| Database | PostgreSQL 17 |
| ORM | Drizzle ORM 0.45.4 + drizzle-kit, `pg` driver |
| Validation | Zod 4.6.7 |
| Auth | `@node-rs/argon2` (argon2id) + signed `httpOnly` session cookie |
| Payments | `PaymentProvider` interface with a self-contained `MockPaymentProvider` |
| Testing | Vitest 3.2.7 against a dedicated `shopkit_test` database |
| CI | GitHub Actions |

---

## Architecture

```mermaid
flowchart TB
  subgraph Browser["Browser"]
    Shop["Storefront<br/>(catalog, cart, checkout)"]
    Pay["Demo payment page<br/>/mock-pay/[sessionId]"]
    Admin["Admin back office<br/>/admin/*"]
  end

  subgraph Next["Next.js app (Node runtime)"]
    Pages["Server Components<br/>(shop + admin pages)"]
    API["Route handlers<br/>/api/*"]
    Guard["Auth & CSRF guard<br/>requireAdminApi / requireAdminPage"]
    Cart["Cart lib<br/>(cookie + DB prices)"]
    Checkout["Checkout service<br/>(reserve stock + create session)"]
    Orders["Order state machine<br/>(transitions + timestamps)"]
    Recon["Webhook reconciler<br/>(dedupe + locking)"]
    PSP["PaymentProvider"]
    Mock["MockPaymentProvider"]
    Uploads["Upload service<br/>(magic bytes, 3 MB cap)"]
  end

  subgraph Data["Storage"]
    PG[("PostgreSQL<br/>products, orders, sessions,<br/>webhook_events, history")]
    FS[("Local upload dir<br/>UPLOAD_DIR")]
  end

  Shop --> Pages
  Shop -->|"/api/cart, /api/checkout"| API
  Pay -->|"pay / cancel / expire"| API
  Admin --> Pages
  Admin -->|"/api/admin/*"| API

  API --> Guard
  API --> Cart --> PG
  API --> Checkout --> Orders --> PG
  Checkout --> PSP --> Mock
  Mock -->|"signed webhook (HMAC-SHA256)"| API
  API --> Recon --> Orders
  Recon --> PG
  API --> Uploads --> FS
  Mock --> PG
```

**Storage model**
- **PostgreSQL** is the source of truth for catalog, stock, carts' referenced products, orders, payment sessions, webhook events, admin sessions and stock adjustments.
- **Cart** lives only in an `httpOnly` cookie (`shopkit_cart`) storing product IDs and quantities — never prices.
- **Uploaded images** live in `UPLOAD_DIR` under random 128-bit hex names and are served by `/uploads/[key]` with a strict key pattern.
- **Payment sessions** are stored in `payment_sessions` and referenced from the browser only by an unguessable provider session ID.

---

## Payment flow

The mock provider is shaped like a real hosted PSP: the storefront redirects the customer to the provider's page, the provider owns the session, and payment outcomes reach the store **only** through a signed server-to-server webhook.

```mermaid
sequenceDiagram
  autonumber
  participant C as Customer (browser)
  participant S as ShopKit server
  participant DB as PostgreSQL
  participant P as MockPaymentProvider
  participant W as Webhook endpoint<br/>/api/webhooks/payments

  C->>S: POST /api/checkout (contact, address, cart cookie)
  S->>DB: expire stale pending orders (FOR UPDATE SKIP LOCKED)
  S->>DB: BEGIN · lock products FOR UPDATE (sorted by id)
  S->>DB: verify active + available = stock - reserved
  S->>DB: insert order (pending_payment) + items + history<br/>reserved += qty, pricing and totals from DB
  S->>P: createSession(orderId, amountMinor, currency, returnUrl, idempotencyKey)
  P->>DB: insert payment_session (mps_…)
  P-->>S: session { providerSessionId, redirectUrl: /mock-pay/mps_… }
  S-->>C: 201 { redirectUrl }
  C->>P: GET /mock-pay/mps_… (session looked up server-side)
  C->>S: POST /api/mock-pay/mps_… { action: "pay", card… }
  Note over S,P: Test card is matched to a scenario, card data is never stored or logged
  S->>P: simulatePayment(session)
  P->>W: POST signed event: x-shopkit-signature: t=…,v1=HMAC(t.body)
  W->>W: rate-limit, ≤64 KB body, verify HMAC (timing-safe, ±300 s)
  W->>DB: BEGIN · insert webhook_event ON CONFLICT DO NOTHING (dedupe)
  W->>DB: lock session, order, products FOR UPDATE
  W->>DB: amount/currency checks, payment.succeeded →<br/>stock -= qty, reserved -= qty, order → paid, history
  W-->>P: 200 { ok, result: "processed" }
  P-->>C: { ok, redirectUrl: /order/[publicToken] }
  C->>S: GET /order/[token] (private token, noindex)
  S-->>C: Paid confirmation with timeline
```

Failure events (`payment.failed`, `payment.cancelled`, `payment.expired`) follow the same path and release reserved stock, moving the order to `cancelled` with a recorded `cancelReason`. A background sweep (`expireStaleOrders`, also triggered on order page views) cancels sessions past their TTL and releases their stock.

**How the mock provider behaves**

| Test card | Result | Order outcome |
|---|---|---|
| `4242 4242 4242 4242` | Payment approved | `paid` (stock decremented, reservation cleared) |
| `4000 0000 0000 0002` | Card declined | `cancelled` (`payment_failed`, `card_declined`) |
| `4000 0000 0000 9995` | Insufficient funds | `cancelled` (`payment_failed`, `insufficient_funds`) |
| Any other number | Rejected on the mock page | Session stays pending |

The demo page also offers **Cancel payment** and **Simulate expiry** buttons that drive `payment.cancelled` and `payment.expired` events. Expiry is prefilled as `12/34`, CVC `123`. The demo page never persists, logs or transmits card fields anywhere — it only matches the card number to a fixed scenario.

---

## Order state machine

Every status change — webhook, admin action or expiry sweep — goes through [`src/lib/orders/state-machine.ts`](src/lib/orders/state-machine.ts), which is the single source of truth for allowed transitions.

```mermaid
stateDiagram-v2
  [*] --> pending_payment: checkout creates order<br/>(stock reserved)
  pending_payment --> paid: payment.succeeded<br/>(stock decremented)
  pending_payment --> cancelled: payment.failed / cancelled / expired<br/>admin cancel (stock released)
  paid --> fulfilling: admin: start fulfillment
  fulfilling --> shipped: admin: mark as shipped
  shipped --> delivered: admin: mark as delivered
  paid --> refunded: admin: refund via provider.refund()
  fulfilling --> refunded: admin: refund (stock returned)
  shipped --> refunded: admin: refund (stock NOT returned)
  delivered --> refunded: admin: refund (stock NOT returned)
  cancelled --> [*]
  refunded --> [*]
```

| From | Allowed next states | Trigger |
|---|---|---|
| `pending_payment` | `paid` | Verified `payment.succeeded` webhook |
| `pending_payment` | `cancelled` | Verified failure/cancel/expiry webhook, TTL sweep, or admin cancel (releases reservation) |
| `paid` | `fulfilling`, `refunded` | Admin action |
| `fulfilling` | `shipped`, `refunded` | Admin action |
| `shipped` | `delivered`, `refunded` | Admin action |
| `delivered` | `refunded` | Admin action |
| `cancelled` | — | Terminal |
| `refunded` | — | Terminal |

Each transition records a timestamp column (`paidAt`, `fulfillingAt`, `shippedAt`, `deliveredAt`, `cancelledAt`, `refundedAt`) and appends a row to `order_status_history` with the previous status, next status and a human-readable note. Refunds call `provider.refund()` first and store the provider's refund ID (`mrf_…`) on the order. Stock is restocked on refund only when the order has not shipped yet.

The customer-facing order page shows the same timeline, so the entire lifecycle is visible from both sides.

---

## Stock reservation model

ShopKit uses a two-number inventory model on `products`:

- `stock` — physical units on hand.
- `reserved` — units held by pending orders that have not been paid yet.
- **Available to sell = `stock − reserved`.**

Rules enforced inside SQL transactions with row-level locks (`SELECT … FOR UPDATE`):

1. **Checkout** locks all referenced products in a deterministic (sorted by id) order to avoid deadlocks, then checks `active` and `stock − reserved >= quantity` for every line. If anything fails, nothing is reserved. If the payment-session creation fails after the order is written, the order is cancelled and the reservation released in a compensating transaction.
2. **Payment success** re-locks the session, order and products, asserts `stock >= qty && reserved >= qty`, then decrements both `stock` and `reserved` by the ordered quantity. Payment cannot succeed twice.
3. **Failure / cancel / expiry** releases `reserved` only. Stock never goes negative.
4. **Adding to cart** is also rejected beyond available stock, so the cart cannot hold more than the shop can sell.

The test suite proves the guarantees with real concurrent transactions against PostgreSQL: parallel checkouts for the last units produce exactly one winner and never a negative available count, and duplicate/concurrent webhook deliveries for the same event or session are processed exactly once.

---

## Getting started

**Prerequisites:** Node.js ≥ 20 (22 recommended), Docker (for the bundled PostgreSQL container) or your own PostgreSQL 14+ instance, and `openssl` (or any way to generate random hex secrets).

```bash
# 0. Clone the repository
git clone https://github.com/daniyal1625/shopkit.git
cd shopkit

# 1. Install dependencies
npm install

# 2. Start PostgreSQL (published on 127.0.0.1:5434, with shopkit + shopkit_test DBs)
docker compose up -d

# 3. Create your local environment file
cp .env.example .env
#    then edit .env: set SESSION_SECRET and MOCK_WEBHOOK_SECRET
#    e.g. `openssl rand -hex 32` — production refuses to boot with placeholders
#    and set a strong ADMIN_PASSWORD for the seeded admin account

# 4. Apply migrations and seed demo data
npm run db:migrate
npm run db:seed

# 5. Run the app (http://localhost:3001)
npm run dev
#    or a production build:
npm run build && npm run start
```

`npm run db:seed` creates 4 categories, 12 generic fake products (featured, low-stock and sold-out examples), 8 orders spread across every lifecycle state, and the admin account defined by `ADMIN_EMAIL` / `ADMIN_PASSWORD`. It truncates and repopulates all tables, so it is safe to re-run at any time.

> All demo data is fictional: products like "Linen Desk Tray" or "Stoneware Pour-Over Mug" and `@example.com` addresses only.

---

## Trying the demo

**As a shopper**
1. Open `/products`, search or filter, open a product and add it to the cart.
2. Go to `/checkout`, fill in the demo contact/shipping form and submit. You land on the **DEMO PAYMENT** page.
3. Pick a test card and click **Pay**:
   - `4242 4242 4242 4242` → order is **paid**, stock is decremented.
   - `4000 0000 0000 0002` → order is **cancelled** with `card_declined`, stock is released.
   - `4000 0000 0000 9995` → **cancelled** with `insufficient_funds`.
   - Or click **Cancel payment** / **Simulate expiry** to see those outcomes instead.
4. You are redirected to `/order/[token]` — a private, unguessable confirmation page that updates itself while payment is pending.

**As an admin**
1. Open `/admin` → you are redirected to `/admin/login`.
2. Sign in with the `ADMIN_EMAIL` / `ADMIN_PASSWORD` you configured.
3. Explore the dashboard, create or edit a product (upload a real PNG/JPEG/WebP up to 3 MB, adjust stock with a reason), then open an order and walk it through fulfillment → shipped → delivered → refund, or cancel a pending order.

### Hosted demo notes (Vercel + Neon)

The live demo at [shopkit-pi-eight.vercel.app](https://shopkit-pi-eight.vercel.app) runs the same build on Vercel with a Neon Postgres free-tier database, migrated and seeded with the same fictional data:

- **Admin login:** `admin@example.com` / `shopkit-demo-pass-2026` — demo-only credentials for the hosted sandbox. The database holds no real data and can be re-seeded at any time.
- **Image uploads are local-only.** Vercel's filesystem is ephemeral, so uploading new product images from the admin UI is not supported on the hosted demo. Product CRUD, stock adjustments, orders and refunds work normally, and the bundled `public/products` images are served as usual.
- **Payments stay mock-only.** `APP_URL` points at the production alias, so the provider's signed server-to-server webhook reaches the live `/api/webhooks/payments` endpoint.
- **Rate limits** are in-memory per serverless instance rather than global.
- **Deployment:** Vercel project `shopkit` with a Neon Postgres free-tier database provisioned through the Vercel Marketplace. `DATABASE_URL` is injected by the integration; `SESSION_SECRET`, `MOCK_WEBHOOK_SECRET`, `APP_URL`, `PAYMENT_PROVIDER` and `PAYMENT_SESSION_TTL_SECONDS` are set as production environment variables.

---

## Environment variables

Copy [`.env.example`](.env.example) to `.env`. Never commit `.env` (it is gitignored; `.env.example` contains placeholders only).

| Variable | Required | Description |
|---|---|---|
| `APP_URL` | yes | Public base URL of the app, e.g. `http://localhost:3001`. Used for redirects and webhook delivery. In production must be `https://` unless targeting localhost. |
| `INTERNAL_APP_URL` | no | Optional internal base URL the mock provider uses to call the webhook when the app cannot reach its own `APP_URL`. |
| `DATABASE_URL` | yes | PostgreSQL connection string. |
| `TEST_DATABASE_URL` | tests | Database used by the integration tests (`shopkit_test`). |
| `SESSION_SECRET` | yes | ≥ 32 random characters. Signs the admin session cookie. Productions rejects placeholders. |
| `MOCK_WEBHOOK_SECRET` | yes | ≥ 16 random characters. HMAC key for mock PSP webhook signatures. Production rejects placeholders. |
| `PAYMENT_PROVIDER` | yes | Only `mock` ships in v1. |
| `PAYMENT_SESSION_TTL_SECONDS` | no | Payment window in seconds (5–86400, default `1800`). |
| `UPLOAD_DIR` | no | Local directory for uploaded images (default `./data/uploads`). |
| `ADMIN_EMAIL` | seed | Admin login created by `npm run db:seed`. |
| `ADMIN_PASSWORD` | seed | Admin password hashed with argon2id by the seed script (at least 8 characters, not a placeholder). |

Secrets are validated at boot by `src/lib/env.ts`; in production the server throws and refuses to start if secrets are missing or left as placeholders.

---

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server on port 3001 |
| `npm run build` | Production build (standalone output) |
| `npm run start` | Run the production server on port 3001 |
| `npm run lint` | ESLint (flat config, Next.js rules) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Run all Vitest unit + integration tests |
| `npm run test:watch` | Vitest watch mode |
| `npm run db:generate` | Generate a Drizzle migration from schema changes |
| `npm run db:migrate` | Apply pending migrations |
| `npm run db:seed` | Reset and seed demo data |
| `npm run db:studio` | Open Drizzle Studio |
| `npm run audit:prod` | `npm audit --omit=dev` (must stay at 0) |

---

## Testing

```bash
npm test
```

**154 tests in 10 files** (6 unit, 4 integration). Integration tests run against a real PostgreSQL database (`TEST_DATABASE_URL`) and reset state between tests; the suite runs with `fileParallelism: false` so the concurrency tests can assert exact final state.

| File | Tests | Focus |
|---|---|---|
| `tests/unit/state-machine.test.ts` | 26 | Every allowed and forbidden transition, admin action availability |
| `tests/unit/webhook-signature.test.ts` | 17 | HMAC signing/verification, timestamp tolerance, tampering, malformed headers |
| `tests/unit/uploads.test.ts` | 21 | Magic-byte sniffing, SVG/HTML rejection, size limits, key validation, path traversal |
| `tests/unit/money-validation.test.ts` | 15 | Minor-unit math, shipping threshold, checkout & admin schemas |
| `tests/unit/cart-cookie.test.ts` | 7 | Cart cookie parse/serialize, tamper resistance, quantity limits |
| `tests/unit/rate-limit.test.ts` | 6 | Fixed-window limiter behaviour and client IP parsing |
| `tests/integration/checkout-webhooks.test.ts` | 18 | Checkout pricing from DB, stock reservation, concurrent checkout (no overselling), signed webhook reconciliation, idempotency, amount mismatch, expiry sweep |
| `tests/integration/mock-payments.test.ts` | 14 | Mock PSP session creation, test-card scenarios, cancel/expire, refund, webhook delivery rules |
| `tests/integration/admin.test.ts` | 23 | Anonymous/non-admin gets 401/403 on every admin route, login/logout, CSRF origin checks, product CRUD, stock adjustments, order transitions, upload auth |
| `tests/integration/cart-and-public.test.ts` | 7 | Cart APIs, out-of-stock rejection, public order access by token only |

**CI** ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs on every push to `main`/`master` and every pull request against a `postgres:17-alpine` service: install → lint → typecheck → test → build → `npm run audit:prod`.

**Manual verification:** every storefront and admin flow, including approve/decline/cancel/expire payments, live pending-page polling, image upload, stock adjustments, fulfillment through refund, and logout, was exercised end-to-end in headless Chrome against the production build; the 21 screenshots in this README come from that run. See [`docs/SECURITY-AUDIT.md`](docs/SECURITY-AUDIT.md) for the full security review.

---

## Security model

The full control-by-control review, test evidence and residual risks live in [`docs/SECURITY-AUDIT.md`](docs/SECURITY-AUDIT.md). Summary:

- **Never trust the client.** Prices, totals, stock and order status are recomputed or changed only on the server from database state. Checkout accepts product IDs and quantities only.
- **Webhook is the only path to "paid".** `POST /api/webhooks/payments` reads the raw body (≤ 64 KB), verifies `x-shopkit-signature: t=…,v1=…` with HMAC-SHA256 and a timing-safe compare (±300 s tolerance), deduplicates by event ID, re-validates amount and currency against the order, and reconciles inside one transaction with row locks. No session cookie required; rate-limited.
- **Mock payment page is server-side.** Session ID, amount, currency and return URL come from the database; nothing is read from query parameters. Redirect targets are restricted to the configured app URL. Test card inputs are matched to scenarios and never stored, logged or sent anywhere.
- **Admin authorization is enforced server-side** on every admin API route (`requireAdminApi`) and admin page (`requireAdminPage`), before parsing bodies or files. Mutations also check same-origin. Passwords use argon2id; login is rate-limited per account and per IP with timing-equalised failures and generic error messages. Session cookies are `httpOnly`, `SameSite=Lax`, `Secure` in production, and only a SHA-256 hash of the token is stored.
- **Orders are private by token.** Confirmation pages use a 192-bit random token, `noindex`, and are never enumerable; there is no lookup-by-email.
- **Uploads are inert images only.** PNG/JPEG/WebP verified by magic bytes (no SVG/HTML), 3 MB max, random 128-bit storage keys, strict key pattern, path-traversal guard, served with `nosniff` and a fixed `Content-Type` derived from the extension.
- **Injection-safe by construction.** Drizzle parameterised queries only, React escaping everywhere, no `dangerouslySetInnerHTML`, no user-controlled outbound requests (no SSRF sinks).
- **Hardened responses.** CSP (`default-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`, `form-action 'self'`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` lockdown, `poweredByHeader: false`. HSTS is expected to be set by the hosting platform.
- **Rate limits.** Login (5 / 15 min per account per IP, 30 / 15 min per IP), checkout (10 / 10 min), cart mutations (120 / min), mock-pay actions (40 / min), admin writes (120 / min), uploads (30 / 10 min), webhooks (120 / min).
- **Secrets & privacy.** `.env` is gitignored; production refuses placeholder secrets; logs never include secrets, emails or card fields; seeds use `@example.com` and fictional products only; no real card data is ever accepted.
- **Dependencies.** `npm audit --omit=dev` → 0 vulnerabilities. The only advisories are dev-only (Vitest's local test tooling chain: `esbuild`, `tinypool`, `@vitest/mocker`) and are not part of the shipped runtime.

---

## Project structure

```
ShopKit/
├─ .github/workflows/ci.yml        # lint → typecheck → test → build → audit:prod
├─ docker-compose.yml              # PostgreSQL 17 on 127.0.0.1:5434 (+ test DB init)
├─ docker/postgres/                # init script creating shopkit_test
├─ drizzle/                        # generated SQL migrations + meta
├─ docs/
│  ├─ SECURITY-AUDIT.md            # security & privacy audit report
│  └─ screenshots/                 # real UI screenshots used in this README
├─ public/products/                # seeded product images
├─ scripts/
│  ├─ migrate.ts                   # applies Drizzle migrations
│  └─ seed.ts                      # resets + seeds demo catalog, admin, orders
├─ src/
│  ├─ app/
│  │  ├─ (shop)/                   # storefront: home, products, cart, checkout, order/[token]
│  │  ├─ admin/                    # admin pages: login + (dashboard) products, orders
│  │  ├─ mock-pay/[sessionId]/     # hosted-style DEMO payment page
│  │  ├─ uploads/[key]/route.ts    # serves uploaded images with safe headers
│  │  └─ api/                      # cart, checkout, webhooks, mock-pay, admin routes
│  ├─ components/                  # UI components (shop + admin), server & client
│  ├─ db/
│  │  ├─ schema.ts                 # Drizzle schema (source of truth)
│  │  └─ index.ts                  # pooled database client
│  └─ lib/
│     ├─ auth/                     # password hashing, session cookies, guards
│     ├─ orders/                   # state machine, checkout, stock, payments, queries, admin
│     ├─ payments/                 # PaymentProvider interface + MockPaymentProvider
│     ├─ admin/products.ts         # product CRUD + stock adjustments
│     ├─ api.ts                    # JSON errors, rate-limit helpers, CSRF, safe redirects
│     ├─ cart.ts / cart-http.ts    # cookie cart model + HTTP helpers
│     ├─ env.ts                    # Zod-validated env + production checks
│     ├─ money.ts                  # minor-unit money math + shipping rules
│     ├─ rate-limit.ts             # in-memory fixed-window limiter
│     ├─ uploads.ts                # magic-byte detection, storage keys, path safety
│     └─ validation.ts             # Zod schemas for every input
└─ tests/
   ├─ unit/                        # 6 unit suites (92 tests)
   └─ integration/                 # 4 DB-backed suites (62 tests)
```

---

## Design decisions

- **Mock-first `PaymentProvider`.** `src/lib/payments/types.ts` defines `createSession`, `verifyWebhook` and `refund`, plus the event envelope. `MockPaymentProvider` is the only implementation, selected by `PAYMENT_PROVIDER`. The order lifecycle never imports mock-specific code, so a real PSP is a new provider file plus mapping its webhook events onto the existing event types.
- **Webhook reconciliation in a single transaction.** Dedupe (`webhook_events` insert `ON CONFLICT DO NOTHING`), order/session/product locks, invariants and status history all commit together. Delivery is at-least-once, processing is effectively exactly-once.
- **Reserve-then-decrement inventory.** Reserving at checkout prevents overselling during the payment window; decrementing on success means unpaid orders never consume real stock. Availability is always `stock − reserved`.
- **Guest-only checkout with private tokens.** No customer accounts keeps the scope focused; the 192-bit token is effectively a capability URL, and order pages opt out of indexing.
- **argon2id passwords, hashed session tokens.** The database never stores a usable credential: passwords are argon2id hashes and session tokens are stored as SHA-256 hashes, while the cookie carries a token plus HMAC with `SESSION_SECRET`.
- **Local uploads directory.** Keeps the demo self-contained with no cloud account. `readUploadedImage`/`saveUploadedImage` isolate storage so swapping to S3/R2/Blob later is contained.
- **Next.js 16.5.3 / Drizzle 0.45.4 / Zod 4.6.7.** Dependencies were upgraded during development to bring `npm audit --omit=dev` to zero; the Drizzle 0.44+ error-wrapping change is handled by `src/lib/pg-errors.ts`, which walks the cause chain to surface Postgres error codes (e.g. unique violations as 409).
- **In-memory rate limiter.** Zero infrastructure for a single-instance demo; the limiter sits behind `checkRateLimit` and can be replaced by Redis/Upstash for multi-instance deployments.
- **Minor-unit money.** All amounts are integer cents (`*Minor` columns) and formatted with `Intl.NumberFormat`; prices are parsed strictly from admin input.

---

## Deployment notes

ShopKit builds with `output: "standalone"` and runs anywhere Node 20+ is available.

1. **Database.** Provision a managed PostgreSQL and set `DATABASE_URL`. Run `npm run db:migrate` against it, then `npm run db:seed` once if you want demo data (or create your own admin via the seed script's env vars).
2. **Environment.** Set `APP_URL` to the public HTTPS URL, generate strong `SESSION_SECRET` and `MOCK_WEBHOOK_SECRET`, and set `PAYMENT_PROVIDER=mock`. The app validates these at boot and refuses placeholders in production.
3. **Uploads.** `UPLOAD_DIR` is local disk. On serverless platforms (e.g. Vercel) the filesystem is ephemeral — swap `saveUploadedImage` / `readUploadedImage` for object storage (S3, R2, Vercel Blob) or mount a persistent volume on a VPS/container host. Seed images in `public/products` are always available regardless.
4. **HSTS & TLS.** Terminate TLS at the platform or reverse proxy and enable HSTS there; the app sets the rest of the security headers itself (CSP, `X-Frame-Options`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`).
5. **Reverse proxy.** If you run behind one, make sure it overwrites `X-Forwarded-For` so the rate limiter keys on real client IPs.
6. **Webhook reachability.** The mock provider delivers to `${APP_URL}/api/webhooks/payments`. If the server cannot reach its public `APP_URL` (e.g. inside a container network), set `INTERNAL_APP_URL`.
7. **CI.** The included GitHub Actions workflow runs lint, typecheck, tests against Postgres, build and the production dependency audit on every push and PR.

---

## Out of scope & limitations

Intentionally left out of v1 to keep it focused:

- Customer accounts and order history (checkout is guest-only; orders are viewed via private token links).
- Real payment processing — the mock provider must not be pointed at real cards or used in production as-is.
- Tax calculation, carrier integrations and tracking, multi-currency, coupons, email receipts, product reviews, multi-vendor/marketplaces.
- Password reset / OTP email flow for admins (single seeded admin sign-in with argon2id).
- Multi-instance rate limiting (in-memory limiter per process), and HSTS (configured at the host).
- Image re-encoding; uploads are validated by magic bytes, size and served strictly as inert images.

---

## License

[MIT](LICENSE) © ShopKit contributors
