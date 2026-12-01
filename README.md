# P Retail Electronics — Customer Storefront

A separate Vite + React customer-facing storefront for Paulo Manalang's Electronics organization. It shares the existing Paulo Electronics Supabase project with the admin application. It does not create a second product catalog or a second image library. The interface follows a premium computer-hardware retail direction: editorial dark hero, restrained accent color, product-focused cards, responsive layouts, and persistent light/dark themes.

## What is included

- Live product catalog via `get_electronics_store_catalog` (reads active Electronics products, category/brand, current `image_url`, and available stock less pending reservations).
- Product search, category filters, sorting, product details and cart.
- Customer registration/login through Supabase Auth.
- Customer profile creation/linking in the existing `public.customers` table.
- Customer account and order history.
- Checkout through `place_electronics_store_order`. Server-side SQL reads product prices, validates stock, creates a pending sales transaction, transaction items and a pending payment, and reserves inventory.
- Customer cancellation of their own pending orders.
- Catalog Realtime listeners where enabled, with a 60-second refresh fallback.
- Existing Supabase Storage product photos via `products.image_url`.
- Persistent light/dark mode (uses the device preference on first visit, then remembers the customer's selection).
- Subtle CSS motion for hero entrance, product hover, card reveal, modal transitions, and cart drawer; no animation dependency is required.
- Optimized WebP hero artwork in `public/hardware-collection.webp`.

## Important order/payment behaviour

This is a storefront demo, not a payment gateway integration. The customer selects a payment preference (Cash on Delivery, GCash, Maya or bank transfer). The order is created as `pending` and payment is `pending`; no payment is actually charged. Inventory is reserved, not deducted, until Electronics staff fulfil the order. The `complete_electronics_store_order` RPC is included for an authenticated Electronics admin action to consume the reservation, deduct stock, mark the transaction completed and mark its payment paid. The admin UI still needs a fulfil/complete action wired to this RPC before operational rollout.

## Requirements

- Node.js 20.19+ or 22.12+ and npm 10+.
- The existing Paulo Electronics Supabase project.
- The existing seeded 42 products and `image_url` values.
- Supabase Auth email/password enabled.

## Setup

1. Extract this folder separately from the Admin project.
2. In Supabase Dashboard → SQL Editor, run `supabase/09_customer_storefront.sql` once. This is additive: it does not reset or truncate existing data.
3. Copy `.env.example` to `.env.local` in this folder.
4. Set the same project URL and public publishable/anon key used by the Admin frontend:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY
```

5. Install and run:

```bash
npm install
npm run dev
```

Vite prints a local URL, usually `http://localhost:5173` (or the next available port if Admin is already using it).

## Customer and admin synchronization

Both applications use the same Supabase database:

- Admin changes to a product name, price, active status, stock or image URL are reflected in the storefront catalog.
- Customer registrations create records in the existing `public.customers` table, so the Admin Customers screen can see them.
- Storefront checkout creates a `pending` row in `public.sales_transactions`, related rows in `public.transaction_items` and `public.payments`, plus stock reservations. The Admin Transactions screen can see the pending customer order under the existing organization policies.
- Customer cancellation releases the reservation.
- An authenticated Electronics admin can call `complete_electronics_store_order(transaction_id)` to deduct reserved stock and complete the order. Connect this RPC to an admin fulfilment action before using the order flow for real operations.

The catalog uses one source of truth: `public.products` plus `public.inventory`; no duplicate customer-side product table is introduced.

## Security model

- Browser code uses only the Supabase publishable/anon key. Never add a secret/service-role key to a `VITE_` variable.
- Public catalog access is exposed through a narrow SQL RPC that returns active Electronics products and aggregate available stock only.
- Customer profile, own orders, own order items and own payments are restricted by RLS.
- Customer profile linking, checkout, cancellation and order fulfilment run through `SECURITY DEFINER` functions with explicit identity/organization checks.
- Stock is reserved in `storefront_stock_reservations`; a database trigger prevents admin stock decreases from consuming stock held for pending customer orders.
- Payment methods are preferences/manual collection statuses only; no external payment provider is connected.

## Build

```bash
npm run typecheck
npm run build
```

The updated TSX/JSX source check passed. A full Vite production build could not be completed in the preparation environment because npm package installation timed out. Run `npm install` and `npm run build` locally before deployment.
