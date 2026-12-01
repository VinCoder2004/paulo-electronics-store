PAULO ELECTRONICS CUSTOMER STOREFRONT — START HERE

1) In your EXISTING Paulo Electronics Supabase project, open SQL Editor.
2) Run supabase/09_customer_storefront.sql ONCE.
3) Copy .env.example to .env.local.
4) Put the same VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY values used by the Admin app into .env.local.
   Use only the publishable/anon key. NEVER put sb_secret/service_role in this browser app.
5) In this folder, run:
     npm install
     npm run dev -- --port 5174
6) Open the localhost URL printed by Vite.
7) Register a new customer account, sign in, browse products, add to bag, and place a test order.

IMPORTANT:
- This storefront shares the Admin database and product image URLs; it does not create duplicate products.
- Customer checkout creates pending orders with pending payment status; no actual payment gateway is connected.
- Stock is reserved until Electronics staff completes the order.
- The SQL migration also adds complete_electronics_store_order(...) for an Admin-side fulfilment button to call. The current Admin UI still needs that button wired before real fulfilment use.
- This is a demo-ready storefront implementation; test the migration and build locally before deployment.


UI UPDATE
- The storefront now has a refreshed premium hardware-store design and responsive layout.
- Use the moon/sun button in the header to switch between light and dark mode.
- The selected theme is saved on this device and restored on the next visit. On first visit, the storefront follows the device theme.
- No extra dependency or Supabase migration is needed for the visual update.
