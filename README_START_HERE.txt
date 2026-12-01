PAULO ELECTRONICS CUSTOMER STOREFRONT — START HERE

1) Extract this project into its own folder (separate from Paulo Admin).
2) In your EXISTING Paulo Electronics Supabase project, open SQL Editor.
3) Run supabase/09_customer_storefront.sql ONCE, if you have not already run it.
4) Copy .env.example to .env.local.
5) Put the same VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY values used by the Admin app into .env.local.
   Use only the publishable/anon key. NEVER put an sb_secret/service_role key in this browser app.
6) Open a terminal in this folder and run:
     npm install
     npm run dev -- --port 5174
7) Open the localhost URL printed by Vite.
8) Register a customer account, sign in, browse products, add items to the bag, and place a test order.

DESIGN UPDATE:
- Premium hardware-store visual direction with a dark editorial hero, clean product cards and responsive layouts.
- Light/dark mode toggle is in the top navigation.
- The chosen theme is saved in the browser and restored on later visits. First visit follows the device theme.
- Subtle CSS motion is used for the hero entrance, product cards, buttons, dialogs and cart drawer. No additional animation library is required.

IMPORTANT:
- This storefront shares the Admin database and product image URLs; it does not create duplicate products.
- Customer checkout creates pending orders with pending payment status; no actual payment gateway is connected.
- Stock is reserved until Electronics staff completes the order.
- The SQL migration also adds complete_electronics_store_order(...) for an Admin-side fulfilment button to call. The current Admin UI still needs that button wired before real fulfilment use.
- Keep your existing .env.local file when replacing storefront source files with this updated version.
- Test the SQL migration and run npm install + npm run build locally before deployment.
