import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import { isSupabaseConfigured, supabase } from "./lib/supabase";

type Product = {
  id: string;
  sku: string;
  product_name: string;
  model_number: string | null;
  description: string | null;
  category_id: string | null;
  category_name: string | null;
  brand_id: string | null;
  brand_name: string | null;
  selling_price: number;
  image_url: string | null;
  available_stock: number;
  status: string;
};
type Customer = {
  id: string;
  customer_code: string;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  region: string | null;
  customer_type: string;
};
type OrderItem = {
  id: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  products?: {
    product_name: string;
    sku: string;
    image_url: string | null;
  } | null;
};
type OrderPayment = {
  payment_method: string;
  payment_status: string;
  payment_reference?: string | null;
};
type Order = {
  id: string;
  transaction_no: string;
  transaction_date: string;
  status: string;
  subtotal: number;
  fulfillment_status: string;
  fulfillment_method: "delivery" | "pickup" | null;
  status_reason: string | null;
  contact_phone: string | null;
  delivery_address: string | null;
  discount_amount: number;
  total_amount: number;
  transaction_items: OrderItem[];
  payments: OrderPayment[] | OrderPayment | null;
};
const STAGE_LABELS: Record<string, string> = {
  pending: "Awaiting confirmation",
  confirmed: "Confirmed",
  out_for_delivery: "Out for delivery",
  ready_for_pickup: "Ready for pickup",
  delivered: "Delivered",
  cancelled: "Cancelled",
  refunded: "Refunded",
};
const OPEN_STAGES = [
  "pending",
  "confirmed",
  "out_for_delivery",
  "ready_for_pickup",
];
function stageHint(stage: string) {
  if (stage === "pending") return "Awaiting Electronics team confirmation";
  if (stage === "confirmed")
    return "Confirmed. The team is preparing your order. To cancel it, please contact the store.";
  if (stage === "out_for_delivery") return "Your order is on its way";
  if (stage === "ready_for_pickup") return "Ready for pickup at the store";
  return "";
}
function friendlyDbError(message: string) {
  return message.includes("Could not find the function")
    ? "The store database needs its latest update (supabase/10_order_status_management.sql). Please tell the store owner."
    : message;
}
type CartLine = { product: Product; quantity: number };
type AuthMode = "login" | "register";
type Page = "shop" | "orders" | "account";

const money = (value: number) =>
  new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    maximumFractionDigits: 2,
  }).format(Number(value || 0));
const dateTime = (value: string) =>
  new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
const initials = (first = "", last = "") =>
  `${first.slice(0, 1)}${last.slice(0, 1)}`.toUpperCase() || "CU";

function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<Customer | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [catalog, setCatalog] = useState<Product[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState("");
  const [page, setPage] = useState<Page>("shop");
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    try {
      const saved = localStorage.getItem("pretail-store-theme");
      if (saved === "light" || saved === "dark") return saved;
      return window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
    } catch {
      return "light";
    }
  });
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");
  const [sort, setSort] = useState("featured");
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [authMessage, setAuthMessage] = useState("");
  const [orderBusy, setOrderBusy] = useState(false);
  const [orders, setOrders] = useState<Order[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [notice, setNotice] = useState("");
  const [checkoutMethod, setCheckoutMethod] = useState("Cash");
  const [checkoutNotes, setCheckoutNotes] = useState("");
  const [checkoutFulfillment, setCheckoutFulfillment] = useState<
    "delivery" | "pickup"
  >("delivery");
  const [checkoutPhone, setCheckoutPhone] = useState("");
  const [checkoutAddress, setCheckoutAddress] = useState("");
  const [profileForm, setProfileForm] = useState({
    first_name: "",
    last_name: "",
    phone: "",
    address: "",
    city: "",
    region: "",
  });
  const [profileSaving, setProfileSaving] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("pretail-store-cart");
      if (saved) setCart(JSON.parse(saved) as CartLine[]);
    } catch {
      localStorage.removeItem("pretail-store-cart");
    }
  }, []);
  useEffect(() => {
    localStorage.setItem("pretail-store-cart", JSON.stringify(cart));
  }, [cart]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("pretail-store-theme", theme);
    } catch {
      /* Storage may be disabled. */
    }
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", theme === "dark" ? "#0b111b" : "#f7f8f5");
  }, [theme]);

  useEffect(() => {
    if (!supabase) {
      setAuthReady(true);
      setCatalogLoading(false);
      return;
    }
    let alive = true;
    supabase.auth.getSession().then(({ data, error }) => {
      if (!alive) return;
      if (error) setAuthError(error.message);
      setSession(data.session);
      setAuthReady(true);
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => {
      alive = false;
      subscription.unsubscribe();
    };
  }, []);

  const loadCatalog = useCallback(async () => {
    if (!supabase) {
      setCatalogLoading(false);
      return;
    }
    setCatalogLoading(true);
    setCatalogError("");
    const { data, error } = await supabase.rpc(
      "get_electronics_store_catalog",
      { p_search: null, p_category: null, p_brand: null },
    );
    if (error) {
      setCatalogError(error.message);
      setCatalog([]);
    } else setCatalog((data ?? []) as Product[]);
    setCatalogLoading(false);
  }, []);

  useEffect(() => {
    void loadCatalog();
    if (!supabase) return;
    // Realtime is used where enabled; periodic refresh is the fallback if database replication is not enabled.
    const channel = supabase
      .channel("storefront-catalog-live")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "products" },
        () => void loadCatalog(),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "inventory" },
        () => void loadCatalog(),
      )
      .subscribe();
    const timer = window.setInterval(() => void loadCatalog(), 60000);
    return () => {
      window.clearInterval(timer);
      void supabase?.removeChannel(channel);
    };
  }, [loadCatalog]);

  const loadProfile = useCallback(async () => {
    if (!supabase || !session) {
      setProfile(null);
      return;
    }
    setProfileLoading(true);
    const { data, error } = await supabase.rpc(
      "ensure_electronics_store_customer",
      {
        p_first_name: null,
        p_last_name: null,
        p_phone: null,
        p_address: null,
        p_city: null,
        p_region: null,
      },
    );
    if (error) {
      setNotice(error.message);
      setProfile(null);
    } else {
      const next = data as Customer;
      setProfile(next);
      setProfileForm({
        first_name: next.first_name ?? "",
        last_name: next.last_name ?? "",
        phone: next.phone ?? "",
        address: next.address ?? "",
        city: next.city ?? "",
        region: next.region ?? "",
      });
      setCheckoutPhone((current) => current || next.phone || "");
      setCheckoutAddress((current) => current || next.address || "");
    }
    setProfileLoading(false);
  }, [session]);

  const loadOrders = useCallback(
    async (customerId?: string) => {
      if (!supabase || !session || !customerId) {
        setOrders([]);
        return;
      }
      setOrdersLoading(true);
      const { data, error } = await supabase.rpc(
        "get_electronics_store_orders",
      );
      if (error) setNotice(friendlyDbError(error.message));
      else setOrders((data ?? []) as unknown as Order[]);
      setOrdersLoading(false);
    },
    [session],
  );

  useEffect(() => {
    if (session) void loadProfile();
    else {
      setProfile(null);
      setOrders([]);
    }
  }, [session, loadProfile]);
  useEffect(() => {
    if (profile?.id) void loadOrders(profile.id);
  }, [profile?.id, loadOrders]);

  const categories = useMemo(
    () => [
      "All",
      ...Array.from(
        new Set(
          catalog.map((p) => p.category_name).filter(Boolean) as string[],
        ),
      ).sort(),
    ],
    [catalog],
  );
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = catalog.filter(
      (p) =>
        (category === "All" || p.category_name === category) &&
        (!q ||
          `${p.product_name} ${p.sku} ${p.brand_name ?? ""} ${p.model_number ?? ""}`
            .toLowerCase()
            .includes(q)),
    );
    if (sort === "price-low")
      list.sort((a, b) => a.selling_price - b.selling_price);
    if (sort === "price-high")
      list.sort((a, b) => b.selling_price - a.selling_price);
    if (sort === "name")
      list.sort((a, b) => a.product_name.localeCompare(b.product_name));
    return list;
  }, [catalog, search, category, sort]);
  const cartCount = cart.reduce((sum, line) => sum + line.quantity, 0);
  const cartTotal = cart.reduce(
    (sum, line) => sum + line.product.selling_price * line.quantity,
    0,
  );

  function addToCart(product: Product, quantity = 1) {
    if (product.available_stock <= 0) return;
    setCart((current) => {
      const existing = current.find((line) => line.product.id === product.id);
      if (existing)
        return current.map((line) =>
          line.product.id === product.id
            ? {
                ...line,
                quantity: Math.min(
                  line.quantity + quantity,
                  product.available_stock,
                ),
              }
            : line,
        );
      return [
        ...current,
        { product, quantity: Math.min(quantity, product.available_stock) },
      ];
    });
    setSelectedProduct(null);
    setCartOpen(true);
    setNotice(`${product.product_name} added to your cart.`);
  }
  function updateQty(productId: string, next: number) {
    setCart((current) =>
      current.map((line) =>
        line.product.id === productId
          ? {
              ...line,
              quantity: Math.max(
                1,
                Math.min(next, line.product.available_stock),
              ),
            }
          : line,
      ),
    );
  }
  function removeFromCart(productId: string) {
    setCart((current) =>
      current.filter((line) => line.product.id !== productId),
    );
  }

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    setAuthBusy(true);
    setAuthError("");
    setAuthMessage("");
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    try {
      if (authMode === "register") {
        const first = String(form.get("first_name") ?? "").trim();
        const last = String(form.get("last_name") ?? "").trim();
        if (!first || !last)
          throw new Error("Please enter your first and last name.");
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { first_name: first, last_name: last } },
        });
        if (error) throw error;
        if (data.session) {
          const { error: profileError } = await supabase.rpc(
            "ensure_electronics_store_customer",
            {
              p_first_name: first,
              p_last_name: last,
              p_phone: null,
              p_address: null,
              p_city: null,
              p_region: null,
            },
          );
          if (profileError) throw profileError;
          setAuthOpen(false);
          setAuthMessage(
            "Your account is ready. Welcome to P Retail Electronics!",
          );
        } else {
          setAuthMessage(
            "Account created. Please check your email to confirm your address, then sign in.",
          );
          setAuthMode("login");
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (error) throw error;
        setAuthOpen(false);
        setAuthMessage("Welcome back!");
      }
    } catch (error) {
      setAuthError(
        error instanceof Error ? error.message : "Unable to authenticate.",
      );
    } finally {
      setAuthBusy(false);
    }
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    setProfileSaving(true);
    setNotice("");
    const { data, error } = await supabase.rpc(
      "ensure_electronics_store_customer",
      {
        p_first_name: profileForm.first_name,
        p_last_name: profileForm.last_name,
        p_phone: profileForm.phone || null,
        p_address: profileForm.address || null,
        p_city: profileForm.city || null,
        p_region: profileForm.region || null,
      },
    );
    if (error) setNotice(error.message);
    else {
      setProfile(data as Customer);
      setNotice("Your profile has been updated.");
    }
    setProfileSaving(false);
  }

  async function placeOrder() {
    if (!supabase || !cart.length) return;
    if (!session) {
      setCartOpen(false);
      setAuthMode("login");
      setAuthOpen(true);
      return;
    }
    if (!profile) {
      setNotice(
        "Your customer profile is still loading. Please try again in a moment.",
      );
      return;
    }
    if (!/^[0-9+() -]{7,20}$/.test(checkoutPhone.trim())) {
      setNotice(
        "Enter a contact number so the store can reach you about your order.",
      );
      return;
    }
    if (
      checkoutFulfillment === "delivery" &&
      checkoutAddress.trim().length < 8
    ) {
      setNotice(
        "Enter your complete delivery address, or choose store pickup.",
      );
      return;
    }
    setOrderBusy(true);
    setNotice("");
    const { data, error } = await supabase.rpc(
      "place_electronics_store_order",
      {
        p_items: cart.map((line) => ({
          product_id: line.product.id,
          quantity: line.quantity,
        })),
        p_payment_method: checkoutMethod,
        p_notes: checkoutNotes || null,
        p_fulfillment_method: checkoutFulfillment,
        p_contact_phone: checkoutPhone.trim(),
        p_delivery_address:
          checkoutFulfillment === "delivery" ? checkoutAddress.trim() : null,
      },
    );
    if (error) setNotice(friendlyDbError(error.message));
    else {
      const result = data as { transaction_no: string };
      setCart([]);
      setCartOpen(false);
      setPage("orders");
      setCheckoutNotes("");
      setNotice(
        `Order ${result.transaction_no} placed. It is pending confirmation by the Electronics team.`,
      );
      await loadCatalog();
      await loadOrders(profile.id);
    }
    setOrderBusy(false);
  }

  async function cancelOrder(orderId: string) {
    if (!supabase || !window.confirm("Cancel this pending order?")) return;
    const { error } = await supabase.rpc("cancel_electronics_store_order", {
      p_transaction_id: orderId,
    });
    if (error) {
      setNotice(friendlyDbError(error.message));
      if (profile) await loadOrders(profile.id);
    } else {
      setNotice(
        "Your order has been cancelled. Reserved stock has been released.",
      );
      if (profile) await loadOrders(profile.id);
      await loadCatalog();
    }
  }

  async function signOut() {
    await supabase?.auth.signOut();
    setPage("shop");
    setProfile(null);
  }

  if (!isSupabaseConfigured)
    return (
      <div className="config-screen">
        <div className="config-card">
          <div className="brand-mark">P</div>
          <h1>Connect your store</h1>
          <p>
            Add your Supabase project URL and publishable/anon key to{" "}
            <code>.env.local</code> to load the live Electronics catalog.
          </p>
          <code>VITE_SUPABASE_URL=...</code>
          <code>VITE_SUPABASE_ANON_KEY=...</code>
        </div>
      </div>
    );
  if (!authReady)
    return (
      <div className="loading-screen">
        <div className="spinner" />
        <span>Opening P Retail Electronics…</span>
      </div>
    );

  return (
    <div className="store-shell">
      <div className="top-promo">
        PC components, upgrades and everyday tech essentials <span>•</span> P
        Retail Co. Electronics
      </div>
      <header className="site-header">
        <button
          className="brand"
          onClick={() => {
            setPage("shop");
            setCategory("All");
          }}
          aria-label="P Retail home"
        >
          <span className="brand-mark">P</span>
          <span>
            <b>P RETAIL</b>
            <small>ELECTRONICS</small>
          </span>
        </button>
        <nav className="main-nav">
          <button
            className={page === "shop" ? "active" : ""}
            onClick={() => setPage("shop")}
          >
            Shop
          </button>
          <button
            className={page === "orders" ? "active" : ""}
            onClick={() =>
              session
                ? setPage("orders")
                : (setAuthMode("login"), setAuthOpen(true))
            }
          >
            My Orders
          </button>
          <button
            className={page === "account" ? "active" : ""}
            onClick={() =>
              session
                ? setPage("account")
                : (setAuthMode("login"), setAuthOpen(true))
            }
          >
            My Account
          </button>
        </nav>
        <div className="header-actions">
          <label className="header-search">
            <span className="search-symbol" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <circle cx="10.8" cy="10.8" r="6.8" />
                <path d="m16 16 4.2 4.2" />
              </svg>
            </span>
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage("shop");
              }}
              placeholder="Search products..."
            />
          </label>
          <button
            className="theme-toggle"
            onClick={() =>
              setTheme((current) => (current === "light" ? "dark" : "light"))
            }
            aria-label={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
            aria-pressed={theme === "dark"}
            title={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
          >
            <span aria-hidden="true">
              {theme === "light" ? (
                <svg viewBox="0 0 24 24">
                  <path d="M20.3 15.1A8.5 8.5 0 0 1 8.9 3.7 8.7 8.7 0 1 0 20.3 15.1Z" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" />
                </svg>
              )}
            </span>
          </button>
          <button
            className="account-chip"
            onClick={() =>
              session
                ? setPage("account")
                : (setAuthMode("login"), setAuthOpen(true))
            }
          >
            {session ? (
              initials(profile?.first_name, profile?.last_name)
            ) : (
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="8" r="3.3" />
                <path d="M5.2 20c.8-3.3 3-5 6.8-5s6 1.7 6.8 5" />
              </svg>
            )}
          </button>
          <button className="cart-button" onClick={() => setCartOpen(true)}>
            Bag <span>{cartCount}</span>
          </button>
        </div>
      </header>

      {notice && (
        <div className="notice-bar">
          <span>{notice}</span>
          <button onClick={() => setNotice("")} aria-label="Dismiss">
            ×
          </button>
        </div>
      )}

      {page === "shop" && (
        <>
          <section className="hero">
            <div className="hero-content">
              <span className="eyebrow hero-eyebrow">
                <i /> BUILT FOR YOUR NEXT UPGRADE
              </span>
              <h1>
                Make room
                <br />
                for <em>better.</em>
              </h1>
              <p>
                Performance parts, dependable essentials, and the components
                that bring your next build together.
              </p>
              <div className="hero-actions">
                <button
                  className="button button-light"
                  onClick={() => {
                    setCategory("All");
                    document
                      .getElementById("catalog")
                      ?.scrollIntoView({ behavior: "smooth" });
                  }}
                >
                  Explore the collection <span>↗</span>
                </button>
                <span className="hero-note">
                  Thoughtful picks for every kind of setup.
                </span>
              </div>
              <div className="hero-proof">
                <span>✓</span> Live stock availability <span>✓</span> Secure
                order placement <span>✓</span> Local support
              </div>
            </div>
            <div className="hero-art">
              <div className="hero-art-top">
                <span>THE HARDWARE EDIT</span>
                <span>01 — 04</span>
              </div>
              <div className="hero-image-frame">
                <img
                  src="/hardware-collection.webp"
                  alt="A curated collection of processors, graphics cards, memory, storage and PC components"
                />
              </div>
              <div className="hero-float-card">
                <span>BUILD WITH CONFIDENCE</span>
                <b>
                  The right parts.
                  <br />
                  The right performance.
                </b>
              </div>
              <div className="hero-art-caption">
                P RETAIL <span>•</span> COMPONENTS & TECHNOLOGY
              </div>
            </div>
          </section>
          <section className="benefits">
            <div>
              <span>
                <svg viewBox="0 0 24 24">
                  <path d="m12 3 8 4.2v9.6L12 21l-8-4.2V7.2L12 3Z" />
                  <path d="m4.3 7.4 7.7 4 7.7-4M12 11.5V21" />
                </svg>
              </span>
              <b>Genuine components</b>
              <small>Carefully listed PC hardware</small>
            </div>
            <div>
              <span>
                <svg viewBox="0 0 24 24">
                  <path d="M4 12a8 8 0 1 0 2.3-5.6L4 8.8" />
                  <path d="M4 4v4.8h4.8M12 7v5l3.2 2" />
                </svg>
              </span>
              <b>Live availability</b>
              <small>Stock updates from our system</small>
            </div>
            <div>
              <span>
                <svg viewBox="0 0 24 24">
                  <path d="M6 3.5h12a2 2 0 0 1 2 2V21l-8-4-8 4V5.5a2 2 0 0 1 2-2Z" />
                  <path d="M9 8h6m-6 4h6" />
                </svg>
              </span>
              <b>Order tracking</b>
              <small>Follow your order status</small>
            </div>
            <div>
              <span>
                <svg viewBox="0 0 24 24">
                  <path d="M12 2v20M17 6H9.5a3.5 3.5 0 1 0 0 7h5a3.5 3.5 0 1 1 0 7H6" />
                </svg>
              </span>
              <b>Philippine peso</b>
              <small>Clear local pricing</small>
            </div>
          </section>
          <main id="catalog" className="catalog-section">
            <div className="section-intro">
              <div>
                <span className="eyebrow">THE COMPONENT COLLECTION</span>
                <h2>Find the right part.</h2>
                <p>Browse our current Electronics catalog.</p>
              </div>
              <div className="catalog-count">
                {catalog.length} products <span>·</span> Live catalog
              </div>
            </div>
            <div className="catalog-toolbar">
              <div className="category-pills">
                {categories.map((name) => (
                  <button
                    key={name}
                    className={category === name ? "selected" : ""}
                    onClick={() => setCategory(name)}
                  >
                    {name}
                  </button>
                ))}
              </div>
              <label className="sort-select">
                <span>Sort by</span>
                <select value={sort} onChange={(e) => setSort(e.target.value)}>
                  <option value="featured">Featured</option>
                  <option value="name">Name</option>
                  <option value="price-low">Price: Low to High</option>
                  <option value="price-high">Price: High to Low</option>
                </select>
              </label>
            </div>
            {catalogError && (
              <div className="inline-error">
                Unable to load products: {catalogError}
              </div>
            )}
            {catalogLoading ? (
              <div className="product-grid">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div className="product-skeleton" key={i} />
                ))}
              </div>
            ) : filtered.length ? (
              <div className="product-grid">
                {filtered.map((product) => (
                  <article className="product-card" key={product.id}>
                    <button
                      className="product-image"
                      onClick={() => setSelectedProduct(product)}
                      aria-label={`View ${product.product_name}`}
                    >
                      <img
                        src={product.image_url || "/placeholder-product.svg"}
                        alt={product.product_name}
                        loading="lazy"
                        onError={(e) => {
                          e.currentTarget.src = "/placeholder-product.svg";
                        }}
                      />
                      <span
                        className={
                          product.available_stock > 0
                            ? "stock-badge"
                            : "stock-badge out"
                        }
                      >
                        {product.available_stock > 0
                          ? "In stock"
                          : "Out of stock"}
                      </span>
                    </button>
                    <div className="product-info">
                      <div className="product-meta">
                        <span>
                          {product.category_name || "Computer Hardware"}
                        </span>
                        <span>{product.brand_name || "—"}</span>
                      </div>
                      <button
                        className="product-title"
                        onClick={() => setSelectedProduct(product)}
                      >
                        {product.product_name}
                      </button>
                      <div className="product-sku">SKU {product.sku}</div>
                      <div className="product-bottom">
                        <b>{money(product.selling_price)}</b>
                        <button
                          disabled={product.available_stock <= 0}
                          onClick={() => addToCart(product)}
                          aria-label={`Add ${product.product_name} to bag`}
                        >
                          ＋
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div className="empty-state">
                <div>⌕</div>
                <h3>No products found</h3>
                <p>Try another search term or category.</p>
                <button
                  className="button button-outline"
                  onClick={() => {
                    setSearch("");
                    setCategory("All");
                  }}
                >
                  Clear filters
                </button>
              </div>
            )}
          </main>
        </>
      )}

      {page === "orders" && (
        <main className="account-page">
          <div className="page-heading">
            <span className="eyebrow">YOUR PURCHASES</span>
            <h1>My orders</h1>
            <p>See your order history and current order status.</p>
          </div>
          {!session ? (
            <SignInPrompt
              onClick={() => {
                setAuthMode("login");
                setAuthOpen(true);
              }}
            />
          ) : ordersLoading || profileLoading ? (
            <div className="loading-inline">
              <div className="spinner" /> Loading your orders…
            </div>
          ) : orders.length ? (
            <div className="orders-list">
              {orders.map((order) => {
                const payment = Array.isArray(order.payments)
                  ? order.payments[0]
                  : order.payments;
                return (
                  <article className="order-card" key={order.id}>
                    <div className="order-head">
                      <div>
                        <small>ORDER NUMBER</small>
                        <b>{order.transaction_no}</b>
                        <span>{dateTime(order.transaction_date)}</span>
                      </div>
                      <span
                        className={`status-pill status-${order.fulfillment_status}`}
                      >
                        {STAGE_LABELS[order.fulfillment_status] ??
                          order.fulfillment_status}
                      </span>
                    </div>
                    <div className="order-lines">
                      {(order.transaction_items ?? []).map((item) => (
                        <div className="order-line" key={item.id}>
                          <img
                            src={
                              item.products?.image_url ||
                              "/placeholder-product.svg"
                            }
                            alt=""
                          />
                          <div>
                            <b>{item.products?.product_name || "Product"}</b>
                            <small>
                              {item.products?.sku} · Qty {item.quantity}
                            </small>
                          </div>
                          <strong>{money(item.line_total)}</strong>
                        </div>
                      ))}
                    </div>
                    {order.fulfillment_method && (
                      <p className="order-meta">
                        {order.fulfillment_method === "delivery"
                          ? `Delivery to ${order.delivery_address || "your address"}`
                          : "Store pickup"}
                        {order.contact_phone
                          ? ` · Contact ${order.contact_phone}`
                          : ""}
                      </p>
                    )}
                    {order.status_reason && (
                      <p className="order-note">
                        {order.fulfillment_status === "refunded"
                          ? "Refund reason"
                          : "Reason"}
                        : {order.status_reason}
                      </p>
                    )}
                    <div className="order-foot">
                      <span>
                        Payment: {payment?.payment_method || "—"} ·{" "}
                        {payment?.payment_status || "—"}
                      </span>
                      <b>{money(order.total_amount)}</b>
                    </div>
                    {OPEN_STAGES.includes(order.fulfillment_status) && (
                      <div className="order-actions">
                        <span>{stageHint(order.fulfillment_status)}</span>
                        {order.fulfillment_status === "pending" && (
                          <button onClick={() => void cancelOrder(order.id)}>
                            Cancel order
                          </button>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="empty-state">
              <div>▤</div>
              <h3>No orders yet</h3>
              <p>Your purchases will appear here after checkout.</p>
              <button
                className="button button-primary"
                onClick={() => setPage("shop")}
              >
                Start shopping
              </button>
            </div>
          )}
        </main>
      )}

      {page === "account" && (
        <main className="account-page">
          <div className="page-heading">
            <span className="eyebrow">YOUR ACCOUNT</span>
            <h1>Account details</h1>
            <p>Manage the information connected to your customer profile.</p>
          </div>
          {!session ? (
            <SignInPrompt
              onClick={() => {
                setAuthMode("login");
                setAuthOpen(true);
              }}
            />
          ) : profileLoading || !profile ? (
            <div className="loading-inline">
              <div className="spinner" /> Loading your profile…
            </div>
          ) : (
            <div className="profile-layout">
              <aside className="profile-summary">
                <div className="profile-avatar">
                  {initials(profile.first_name, profile.last_name)}
                </div>
                <h3>
                  {profile.first_name} {profile.last_name}
                </h3>
                <p>{profile.email}</p>
                <span>Customer · {profile.customer_code}</span>
                <button className="text-button" onClick={() => void signOut()}>
                  Sign out
                </button>
              </aside>
              <form className="profile-form" onSubmit={saveProfile}>
                <h2>Personal information</h2>
                <div className="form-grid">
                  <label>
                    First name
                    <input
                      required
                      value={profileForm.first_name}
                      onChange={(e) =>
                        setProfileForm({
                          ...profileForm,
                          first_name: e.target.value,
                        })
                      }
                    />
                  </label>
                  <label>
                    Last name
                    <input
                      required
                      value={profileForm.last_name}
                      onChange={(e) =>
                        setProfileForm({
                          ...profileForm,
                          last_name: e.target.value,
                        })
                      }
                    />
                  </label>
                  <label>
                    Email address
                    <input value={profile.email || ""} disabled />
                  </label>
                  <label>
                    Phone number
                    <input
                      value={profileForm.phone}
                      onChange={(e) =>
                        setProfileForm({
                          ...profileForm,
                          phone: e.target.value,
                        })
                      }
                    />
                  </label>
                  <label className="span-two">
                    Street address
                    <input
                      value={profileForm.address}
                      onChange={(e) =>
                        setProfileForm({
                          ...profileForm,
                          address: e.target.value,
                        })
                      }
                    />
                  </label>
                  <label>
                    City
                    <input
                      value={profileForm.city}
                      onChange={(e) =>
                        setProfileForm({ ...profileForm, city: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    Province / Region
                    <input
                      value={profileForm.region}
                      onChange={(e) =>
                        setProfileForm({
                          ...profileForm,
                          region: e.target.value,
                        })
                      }
                    />
                  </label>
                </div>
                <button
                  className="button button-primary"
                  disabled={profileSaving}
                >
                  {profileSaving ? "Saving…" : "Save changes"}
                </button>
              </form>
            </div>
          )}
        </main>
      )}

      <footer className="site-footer">
        <div className="footer-brand">
          <span className="brand-mark">P</span>
          <div>
            <b>P RETAIL ELECTRONICS</b>
            <small>PC components and technology essentials.</small>
          </div>
        </div>
        <div className="footer-copy">
          © {new Date().getFullYear()} P Retail Company. Electronics division.
        </div>
        <div className="footer-note">
          Prices and availability are retrieved from our live catalog.
        </div>
      </footer>

      {selectedProduct && (
        <div
          className="modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setSelectedProduct(null);
          }}
        >
          <section className="product-modal">
            <button
              className="modal-close"
              onClick={() => setSelectedProduct(null)}
            >
              ×
            </button>
            <div className="detail-image">
              <img
                src={selectedProduct.image_url || "/placeholder-product.svg"}
                alt={selectedProduct.product_name}
                onError={(e) => {
                  e.currentTarget.src = "/placeholder-product.svg";
                }}
              />
            </div>
            <div className="detail-content">
              <span className="eyebrow">
                {selectedProduct.category_name || "COMPUTER HARDWARE"}
              </span>
              <h2>{selectedProduct.product_name}</h2>
              <p className="detail-brand">
                {selectedProduct.brand_name || "P Retail Electronics"} · SKU{" "}
                {selectedProduct.sku}
              </p>
              <strong className="detail-price">
                {money(selectedProduct.selling_price)}
              </strong>
              <p className="detail-description">
                {selectedProduct.description ||
                  "A component from the P Retail Electronics catalog. Contact our team for additional product information."}
              </p>
              <div className="availability-line">
                <span
                  className={
                    selectedProduct.available_stock > 0
                      ? "available-dot"
                      : "unavailable-dot"
                  }
                />
                {selectedProduct.available_stock > 0
                  ? `${selectedProduct.available_stock} available`
                  : "Currently unavailable"}
              </div>
              <button
                className="button button-primary full-button"
                disabled={selectedProduct.available_stock <= 0}
                onClick={() => addToCart(selectedProduct)}
              >
                Add to bag
              </button>
              <small>
                Final availability is checked again when you place your order.
              </small>
            </div>
          </section>
        </div>
      )}

      {cartOpen && (
        <div
          className="drawer-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setCartOpen(false);
          }}
        >
          <aside className="cart-drawer">
            <div className="drawer-heading">
              <div>
                <span className="eyebrow">YOUR SELECTION</span>
                <h2>
                  Shopping bag <span>({cartCount})</span>
                </h2>
              </div>
              <button onClick={() => setCartOpen(false)}>×</button>
            </div>
            {!cart.length ? (
              <div className="empty-state cart-empty">
                <div>♧</div>
                <h3>Your bag is empty</h3>
                <p>Add a few components to get started.</p>
                <button
                  className="button button-primary"
                  onClick={() => setCartOpen(false)}
                >
                  Continue shopping
                </button>
              </div>
            ) : (
              <>
                <div className="cart-lines">
                  {cart.map((line) => (
                    <div className="cart-line" key={line.product.id}>
                      <img
                        src={
                          line.product.image_url || "/placeholder-product.svg"
                        }
                        alt=""
                      />
                      <div className="cart-line-info">
                        <b>{line.product.product_name}</b>
                        <small>{money(line.product.selling_price)}</small>
                        <div className="quantity-control">
                          <button
                            onClick={() =>
                              updateQty(line.product.id, line.quantity - 1)
                            }
                          >
                            −
                          </button>
                          <span>{line.quantity}</span>
                          <button
                            onClick={() =>
                              updateQty(line.product.id, line.quantity + 1)
                            }
                          >
                            ＋
                          </button>
                          <button
                            className="remove-line"
                            onClick={() => removeFromCart(line.product.id)}
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                      <strong>
                        {money(line.product.selling_price * line.quantity)}
                      </strong>
                    </div>
                  ))}
                </div>
                <div className="checkout-area">
                  <div className="subtotal-row">
                    <span>Subtotal</span>
                    <b>{money(cartTotal)}</b>
                  </div>
                  <p>
                    The Electronics team will confirm your order and contact you
                    about payment and{" "}
                    {checkoutFulfillment === "delivery" ? "delivery" : "pickup"}
                    .
                  </p>
                  <label>
                    Delivery or pickup
                    <select
                      value={checkoutFulfillment}
                      onChange={(e) =>
                        setCheckoutFulfillment(
                          e.target.value as "delivery" | "pickup",
                        )
                      }
                    >
                      <option value="delivery">Deliver to my address</option>
                      <option value="pickup">
                        I will pick it up at the store
                      </option>
                    </select>
                  </label>
                  <label>
                    Contact number
                    <input
                      type="tel"
                      value={checkoutPhone}
                      onChange={(e) => setCheckoutPhone(e.target.value)}
                      placeholder="09XX XXX XXXX"
                      autoComplete="tel"
                    />
                  </label>
                  {checkoutFulfillment === "delivery" && (
                    <label>
                      Delivery address
                      <textarea
                        value={checkoutAddress}
                        onChange={(e) => setCheckoutAddress(e.target.value)}
                        placeholder="House no., street, barangay, city"
                        rows={2}
                        autoComplete="street-address"
                      />
                    </label>
                  )}
                  <label>
                    Payment preference
                    <select
                      value={checkoutMethod}
                      onChange={(e) => setCheckoutMethod(e.target.value)}
                    >
                      <option value="Cash">Cash on Delivery</option>
                      <option value="GCash">GCash (manual confirmation)</option>
                      <option value="Maya">Maya (manual confirmation)</option>
                      <option value="Bank Transfer">
                        Bank transfer (manual confirmation)
                      </option>
                    </select>
                  </label>
                  <label>
                    Order notes (optional)
                    <textarea
                      value={checkoutNotes}
                      onChange={(e) => setCheckoutNotes(e.target.value)}
                      placeholder="Delivery instructions or order notes"
                      rows={2}
                    />
                  </label>
                  <button
                    className="button button-primary full-button"
                    disabled={orderBusy || (!!session && !profile)}
                    onClick={() => void placeOrder()}
                  >
                    {orderBusy
                      ? "Placing order…"
                      : !session
                        ? "Sign in to continue"
                        : "Place order · " + money(cartTotal)}
                  </button>
                  {!session && (
                    <button
                      className="button button-outline full-button"
                      onClick={() => {
                        setCartOpen(false);
                        setAuthMode("register");
                        setAuthOpen(true);
                      }}
                    >
                      Create an account
                    </button>
                  )}
                  <small>
                    Placing an order reserves your items until the store
                    confirms it. No online payment is processed by this demo
                    storefront.
                  </small>
                </div>
              </>
            )}
          </aside>
        </div>
      )}

      {authOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              setAuthOpen(false);
              setAuthError("");
            }
          }}
        >
          <section className="auth-modal">
            <button className="modal-close" onClick={() => setAuthOpen(false)}>
              ×
            </button>
            <div className="auth-brand">
              <span className="brand-mark">P</span>
              <span>
                <b>P RETAIL</b>
                <small>ELECTRONICS</small>
              </span>
            </div>
            <span className="eyebrow">
              {authMode === "login" ? "WELCOME BACK" : "JOIN OUR STORE"}
            </span>
            <h2>
              {authMode === "login"
                ? "Sign in to your account"
                : "Create your account"}
            </h2>
            <p>
              {authMode === "login"
                ? "Sign in to view orders and check out."
                : "Create an account to place orders and track purchases."}
            </p>
            {authError && <div className="inline-error">{authError}</div>}
            {authMessage && <div className="inline-success">{authMessage}</div>}
            <form onSubmit={submitAuth}>
              {authMode === "register" && (
                <div className="form-grid two-col">
                  <label>
                    First name
                    <input
                      name="first_name"
                      required
                      autoComplete="given-name"
                    />
                  </label>
                  <label>
                    Last name
                    <input
                      name="last_name"
                      required
                      autoComplete="family-name"
                    />
                  </label>
                </div>
              )}
              <label>
                Email address
                <input
                  type="email"
                  name="email"
                  required
                  autoComplete="email"
                />
              </label>
              <label>
                Password
                <input
                  type="password"
                  name="password"
                  minLength={8}
                  required
                  autoComplete={
                    authMode === "login" ? "current-password" : "new-password"
                  }
                />
              </label>
              <button
                className="button button-primary full-button"
                disabled={authBusy}
              >
                {authBusy
                  ? "Please wait…"
                  : authMode === "login"
                    ? "Sign in"
                    : "Create account"}
              </button>
            </form>
            <div className="auth-switch">
              {authMode === "login"
                ? "Don't have an account?"
                : "Already registered?"}{" "}
              <button
                onClick={() => {
                  setAuthMode(authMode === "login" ? "register" : "login");
                  setAuthError("");
                  setAuthMessage("");
                }}
              >
                {authMode === "login" ? "Create account" : "Sign in"}
              </button>
            </div>
            <small className="auth-footnote">
              Your customer account is separate from Paulo's Electronics Admin
              account.
            </small>
          </section>
        </div>
      )}
    </div>
  );
}

function SignInPrompt({ onClick }: { onClick: () => void }) {
  return (
    <div className="empty-state">
      <div>♙</div>
      <h3>Sign in to continue</h3>
      <p>Access your orders and customer profile after signing in.</p>
      <button className="button button-primary" onClick={onClick}>
        Sign in
      </button>
    </div>
  );
}

export default App;
