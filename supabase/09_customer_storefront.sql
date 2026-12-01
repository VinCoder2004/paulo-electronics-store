-- =====================================================================
-- P RETAIL CO. / PAULO MANALANG - CUSTOMER STOREFRONT MIGRATION
-- Run once in the existing Paulo Electronics Supabase project's SQL Editor.
-- Additive only: does not reset or truncate admin data.
-- =====================================================================

begin;

-- Link a Supabase Auth identity to an Electronics customer profile.
alter table public.customers
  add column if not exists auth_user_id uuid references auth.users(id) on delete set null;
create unique index if not exists customers_auth_user_id_unique
  on public.customers(auth_user_id) where auth_user_id is not null;

-- Customer orders reserve stock until Paulo/admin confirms or the customer cancels.
create table if not exists public.storefront_stock_reservations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  transaction_id uuid not null references public.sales_transactions(id) on delete cascade,
  inventory_id uuid not null references public.inventory(id) on delete restrict,
  product_id uuid not null references public.products(id) on delete restrict,
  quantity integer not null check (quantity > 0),
  reservation_status text not null default 'active'
    check (reservation_status in ('active','consumed','released')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (transaction_id, inventory_id)
);
create index if not exists storefront_reservations_active_inventory_idx
  on public.storefront_stock_reservations(inventory_id, reservation_status);
create index if not exists storefront_reservations_order_idx
  on public.storefront_stock_reservations(transaction_id, reservation_status);
alter table public.storefront_stock_reservations enable row level security;

-- Storefront catalog: only active Electronics products and safe aggregate availability.
create or replace function public.get_electronics_store_catalog(
  p_search text default null,
  p_category text default null,
  p_brand text default null
)
returns table (
  id uuid,
  sku text,
  product_name text,
  model_number text,
  description text,
  category_id uuid,
  category_name text,
  brand_id uuid,
  brand_name text,
  selling_price numeric,
  image_url text,
  available_stock bigint,
  status text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.id, p.sku, p.product_name, p.model_number, p.description,
    p.category_id, c.category_name,
    p.brand_id, b.brand_name,
    p.selling_price, p.image_url,
    coalesce(stock.available_stock, 0)::bigint,
    p.status
  from public.products p
  left join public.product_categories c on c.id = p.category_id
  left join public.product_brands b on b.id = p.brand_id
  left join lateral (
    select sum(greatest(i.current_stock - coalesce(res.reserved_qty, 0), 0))::bigint as available_stock
    from public.inventory i
    left join lateral (
      select sum(r.quantity)::bigint as reserved_qty
      from public.storefront_stock_reservations r
      join public.sales_transactions t on t.id = r.transaction_id
      where r.inventory_id = i.id
        and r.reservation_status = 'active'
        and t.status = 'pending'
    ) res on true
    where i.product_id = p.id
      and i.organization_id = '11111111-1111-4111-8111-111111111111'::uuid
  ) stock on true
  where p.organization_id = '11111111-1111-4111-8111-111111111111'::uuid
    and p.status = 'active'
    and (nullif(btrim(p_search), '') is null
      or p.product_name ilike '%' || btrim(p_search) || '%'
      or p.sku ilike '%' || btrim(p_search) || '%'
      or coalesce(p.model_number, '') ilike '%' || btrim(p_search) || '%'
      or coalesce(b.brand_name, '') ilike '%' || btrim(p_search) || '%')
    and (nullif(btrim(p_category), '') is null or c.category_name = p_category)
    and (nullif(btrim(p_brand), '') is null or b.brand_name = p_brand)
  order by p.product_name;
$$;
revoke all on function public.get_electronics_store_catalog(text,text,text) from public;
grant execute on function public.get_electronics_store_catalog(text,text,text) to anon, authenticated;

-- Create or update only the signed-in customer's own profile.
create or replace function public.ensure_electronics_store_customer(
  p_first_name text default null,
  p_last_name text default null,
  p_phone text default null,
  p_address text default null,
  p_city text default null,
  p_region text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_auth_id uuid := auth.uid();
  v_email text;
  v_meta jsonb;
  v_customer public.customers%rowtype;
  v_first text;
  v_last text;
begin
  if v_auth_id is null then
    raise exception 'Sign in is required.' using errcode = '42501';
  end if;

  select u.email, coalesce(u.raw_user_meta_data, '{}'::jsonb)
    into v_email, v_meta
  from auth.users u where u.id = v_auth_id;

  v_first := coalesce(nullif(btrim(p_first_name), ''), nullif(btrim(v_meta->>'first_name'), ''), 'Customer');
  v_last := coalesce(nullif(btrim(p_last_name), ''), nullif(btrim(v_meta->>'last_name'), ''), 'Account');

  select * into v_customer
  from public.customers c
  where c.auth_user_id = v_auth_id
    and c.organization_id = '11111111-1111-4111-8111-111111111111'::uuid
  limit 1;

  if found then
    update public.customers c set
      first_name = coalesce(nullif(btrim(p_first_name), ''), c.first_name),
      last_name = coalesce(nullif(btrim(p_last_name), ''), c.last_name),
      email = coalesce(v_email, c.email),
      phone = coalesce(nullif(btrim(p_phone), ''), c.phone),
      address = coalesce(nullif(btrim(p_address), ''), c.address),
      city = coalesce(nullif(btrim(p_city), ''), c.city),
      region = coalesce(nullif(btrim(p_region), ''), c.region),
      updated_at = now()
    where c.id = v_customer.id
    returning * into v_customer;
  else
    insert into public.customers (
      organization_id, customer_code, auth_user_id,
      first_name, last_name, email, phone, address, city, region,
      customer_type, status, is_demo
    ) values (
      '11111111-1111-4111-8111-111111111111'::uuid,
      'WEB-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
      v_auth_id, v_first, v_last, v_email,
      nullif(btrim(p_phone), ''), nullif(btrim(p_address), ''),
      nullif(btrim(p_city), ''), nullif(btrim(p_region), ''),
      'regular', 'active', false
    ) returning * into v_customer;
  end if;

  return jsonb_build_object(
    'id', v_customer.id,
    'customer_code', v_customer.customer_code,
    'first_name', v_customer.first_name,
    'last_name', v_customer.last_name,
    'email', v_customer.email,
    'phone', v_customer.phone,
    'address', v_customer.address,
    'city', v_customer.city,
    'region', v_customer.region,
    'customer_type', v_customer.customer_type,
    'status', v_customer.status
  );
end;
$$;
revoke all on function public.ensure_electronics_store_customer(text,text,text,text,text,text) from public, anon;
grant execute on function public.ensure_electronics_store_customer(text,text,text,text,text,text) to authenticated;

-- Place an unpaid customer order. Prices and stock are read from the database, never trusted from browser input.
-- Stock is reserved (not deducted) until an admin completes/fulfils the order.
create or replace function public.place_electronics_store_order(
  p_items jsonb,
  p_payment_method text default 'Cash',
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_auth_id uuid := auth.uid();
  v_org_id uuid := '11111111-1111-4111-8111-111111111111'::uuid;
  v_customer_id uuid;
  v_transaction_id uuid;
  v_transaction_no text;
  v_subtotal numeric(14,2) := 0;
  v_product record;
  v_inv record;
  v_requested integer;
  v_remaining integer;
  v_reserved integer;
  v_free integer;
  v_take integer;
  v_available bigint;
begin
  if v_auth_id is null then
    raise exception 'Sign in before placing an order.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Your cart is empty.' using errcode = '22023';
  end if;
  if p_payment_method not in ('Cash','GCash','Maya','Bank Transfer') then
    raise exception 'Choose a supported payment method.' using errcode = '22023';
  end if;

  select c.id into v_customer_id
  from public.customers c
  where c.auth_user_id = v_auth_id and c.organization_id = v_org_id and c.status = 'active'
  limit 1;
  if v_customer_id is null then
    raise exception 'Customer profile not found. Sign out and sign in again to initialize your profile.' using errcode = '23503';
  end if;

  -- Validate and price each distinct product from the database.
  for v_product in
    select p.id, p.selling_price, p.cost_price, p.product_name,
           sum((item->>'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as x(item)
    join public.products p on p.id = (item->>'product_id')::uuid
    where p.organization_id = v_org_id and p.status = 'active'
      and coalesce(item->>'quantity', '') ~ '^[0-9]+$'
      and (item->>'quantity')::integer > 0
    group by p.id, p.selling_price, p.cost_price, p.product_name
    order by p.id
  loop
    v_requested := v_product.quantity;
    select coalesce(sum(greatest(i.current_stock - coalesce(res.reserved_qty, 0), 0)), 0)::bigint
      into v_available
    from public.inventory i
    left join lateral (
      select sum(r.quantity)::bigint as reserved_qty
      from public.storefront_stock_reservations r
      join public.sales_transactions t on t.id = r.transaction_id
      where r.inventory_id = i.id and r.reservation_status = 'active' and t.status = 'pending'
    ) res on true
    where i.product_id = v_product.id and i.organization_id = v_org_id;

    if coalesce(v_available, 0) < v_requested then
      raise exception 'Insufficient stock for %. Available: %, requested: %.',
        v_product.product_name, coalesce(v_available, 0), v_requested using errcode = '23514';
    end if;
    v_subtotal := v_subtotal + (v_product.selling_price * v_requested);
  end loop;

  -- Reject malformed lines or unknown/inactive products that were skipped by the join above.
  if exists (
    select 1 from jsonb_array_elements(p_items) x(item)
    where nullif(item->>'product_id','') is null
      or nullif(item->>'quantity','') is null
      or coalesce(item->>'quantity','') !~ '^[0-9]+$'
      or (item->>'quantity')::integer <= 0
  ) then
    raise exception 'Each cart item must contain a valid product and positive quantity.' using errcode = '22023';
  end if;
  if (select count(distinct (item->>'product_id')::uuid) from jsonb_array_elements(p_items) x(item)) <>
     (select count(distinct p.id) from jsonb_array_elements(p_items) x(item)
       join public.products p on p.id = (item->>'product_id')::uuid
       where p.organization_id = v_org_id and p.status = 'active') then
    raise exception 'One or more products are unavailable.' using errcode = '23503';
  end if;

  v_transaction_no := 'WEB-' || to_char(now() at time zone 'Asia/Manila', 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  insert into public.sales_transactions (
    organization_id, staff_id, customer_id, transaction_no,
    transaction_date, subtotal, discount_amount, total_amount,
    status, notes, is_demo
  ) values (
    v_org_id, null, v_customer_id, v_transaction_no,
    now(), v_subtotal, 0, v_subtotal,
    'pending', nullif(btrim(coalesce(p_notes,'')), ''), false
  ) returning id into v_transaction_id;

  -- Create one sale line per product and reserve available units across warehouses.
  for v_product in
    select p.id, p.selling_price, p.cost_price, p.product_name,
           sum((item->>'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as x(item)
    join public.products p on p.id = (item->>'product_id')::uuid
    where p.organization_id = v_org_id and p.status = 'active'
    group by p.id, p.selling_price, p.cost_price, p.product_name
    order by p.id
  loop
    insert into public.transaction_items (
      transaction_id, product_id, quantity, unit_price, unit_cost_at_sale, line_total
    ) values (
      v_transaction_id, v_product.id, v_product.quantity,
      v_product.selling_price, v_product.cost_price,
      (v_product.quantity * v_product.selling_price)::numeric(14,2)
    );

    v_remaining := v_product.quantity;
    for v_inv in
      select i.id, i.current_stock
      from public.inventory i
      where i.product_id = v_product.id and i.organization_id = v_org_id
      order by i.current_stock desc, i.id
      for update
    loop
      exit when v_remaining <= 0;
      select coalesce(sum(r.quantity), 0)::integer into v_reserved
      from public.storefront_stock_reservations r
      join public.sales_transactions t on t.id = r.transaction_id
      where r.inventory_id = v_inv.id and r.reservation_status = 'active' and t.status = 'pending';

      v_free := greatest(v_inv.current_stock - v_reserved, 0);
      v_take := least(v_remaining, v_free);
      if v_take > 0 then
        insert into public.storefront_stock_reservations (
          organization_id, transaction_id, inventory_id, product_id, quantity
        ) values (v_org_id, v_transaction_id, v_inv.id, v_product.id, v_take);
        v_remaining := v_remaining - v_take;
      end if;
    end loop;
    if v_remaining > 0 then
      raise exception 'Stock changed while your order was being placed. Please refresh your cart and try again.' using errcode = '23514';
    end if;
  end loop;

  insert into public.payments (
    transaction_id, payment_method, amount, payment_status, payment_reference
  ) values (
    v_transaction_id, p_payment_method, v_subtotal, 'pending', null
  );

  insert into public.audit_logs (
    organization_id, staff_id, action, entity_table, entity_id, details, is_demo
  ) values (
    v_org_id, null, 'customer_order_placed', 'sales_transactions', v_transaction_id,
    jsonb_build_object('transaction_no', v_transaction_no, 'customer_id', v_customer_id, 'total_amount', v_subtotal), false
  );

  return jsonb_build_object(
    'id', v_transaction_id,
    'transaction_no', v_transaction_no,
    'subtotal', v_subtotal,
    'total_amount', v_subtotal,
    'status', 'pending',
    'payment_status', 'pending'
  );
end;
$$;
revoke all on function public.place_electronics_store_order(jsonb,text,text) from public, anon;
grant execute on function public.place_electronics_store_order(jsonb,text,text) to authenticated;

-- Customer may cancel only their own pending order; active stock reservations are released.
create or replace function public.cancel_electronics_store_order(p_transaction_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_auth_id uuid := auth.uid();
  v_tx public.sales_transactions%rowtype;
begin
  if v_auth_id is null then raise exception 'Sign in required.' using errcode = '42501'; end if;
  select t.* into v_tx
  from public.sales_transactions t
  join public.customers c on c.id = t.customer_id
  where t.id = p_transaction_id and c.auth_user_id = v_auth_id
    and t.organization_id = '11111111-1111-4111-8111-111111111111'::uuid
  for update of t;
  if not found then raise exception 'Order not found.' using errcode = 'P0002'; end if;
  if v_tx.status <> 'pending' then raise exception 'Only pending orders can be cancelled.' using errcode = '22023'; end if;

  update public.storefront_stock_reservations
    set reservation_status = 'released', updated_at = now()
  where transaction_id = p_transaction_id and reservation_status = 'active';
  update public.sales_transactions set status = 'cancelled', updated_at = now() where id = p_transaction_id;
  update public.payments set payment_status = 'failed', updated_at = now()
    where transaction_id = p_transaction_id and payment_status = 'pending';
  return jsonb_build_object('id', p_transaction_id, 'status', 'cancelled');
end;
$$;
revoke all on function public.cancel_electronics_store_order(uuid) from public, anon;
grant execute on function public.cancel_electronics_store_order(uuid) to authenticated;

-- RLS: authenticated shoppers can read only their own customer/order data.
drop policy if exists customer_can_read_own_profile on public.customers;
create policy customer_can_read_own_profile on public.customers
  for select to authenticated using (auth_user_id = auth.uid());

drop policy if exists customer_can_read_own_orders on public.sales_transactions;
create policy customer_can_read_own_orders on public.sales_transactions
  for select to authenticated using (
    customer_id in (select c.id from public.customers c where c.auth_user_id = auth.uid())
  );

drop policy if exists customer_can_read_own_order_items on public.transaction_items;
create policy customer_can_read_own_order_items on public.transaction_items
  for select to authenticated using (
    exists (
      select 1 from public.sales_transactions t
      join public.customers c on c.id = t.customer_id
      where t.id = transaction_id and c.auth_user_id = auth.uid()
    )
  );

drop policy if exists customer_can_read_own_payments on public.payments;
create policy customer_can_read_own_payments on public.payments
  for select to authenticated using (
    exists (
      select 1 from public.sales_transactions t
      join public.customers c on c.id = t.customer_id
      where t.id = transaction_id and c.auth_user_id = auth.uid()
    )
  );

-- Customers need product SELECT for embedded product names/photos in their own order history.
drop policy if exists storefront_authenticated_product_read on public.products;
create policy storefront_authenticated_product_read on public.products
  for select to authenticated using (
    organization_id = '11111111-1111-4111-8111-111111111111'::uuid and status = 'active'
  );

-- Explicit read grants required by the storefront's own-order history queries.
grant select on public.customers, public.sales_transactions, public.transaction_items, public.payments, public.products to authenticated;

-- After applying this migration, configure Auth email confirmation according to your demo needs.
-- Customer checkout creates PENDING orders and RESERVES stock; it does not charge a payment gateway.

-- Protect units reserved for pending web orders from being sold/adjusted by admin workflows.
create or replace function public.guard_electronics_reserved_stock()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reserved integer;
begin
  if new.current_stock < old.current_stock then
    select coalesce(sum(r.quantity), 0)::integer into v_reserved
    from public.storefront_stock_reservations r
    join public.sales_transactions t on t.id = r.transaction_id
    where r.inventory_id = old.id
      and r.reservation_status = 'active'
      and t.status = 'pending';
    if new.current_stock < v_reserved then
      raise exception 'This stock includes % unit(s) reserved for pending customer orders. Fulfil or release those reservations first.', v_reserved
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_electronics_reserved_stock on public.inventory;
create trigger guard_electronics_reserved_stock
before update of current_stock on public.inventory
for each row execute function public.guard_electronics_reserved_stock();

-- Staff-side fulfilment: converts a pending web order into a completed sale and deducts reserved stock.
create or replace function public.complete_electronics_store_order(p_transaction_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org_id uuid := public.current_user_organization_id();
  v_staff_id uuid;
  v_tx public.sales_transactions%rowtype;
  v_res record;
begin
  if auth.uid() is null or v_org_id <> '11111111-1111-4111-8111-111111111111'::uuid then
    raise exception 'Electronics staff access is required.' using errcode = '42501';
  end if;
  select ua.staff_id into v_staff_id
  from public.user_accounts ua
  where ua.auth_user_id = auth.uid() and ua.organization_id = v_org_id and ua.account_status = 'active'
  limit 1;

  select * into v_tx from public.sales_transactions
  where id = p_transaction_id and organization_id = v_org_id and customer_id is not null
  for update;
  if not found then raise exception 'Customer order not found.' using errcode = 'P0002'; end if;
  if v_tx.status <> 'pending' then raise exception 'Only pending customer orders can be completed.' using errcode = '22023'; end if;
  if not exists (select 1 from public.storefront_stock_reservations r where r.transaction_id = p_transaction_id and r.reservation_status = 'active') then
    raise exception 'This order has no active stock reservation and cannot be fulfilled through the storefront workflow.' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.transaction_items ti
    where ti.transaction_id = p_transaction_id
      and ti.quantity <> coalesce((
        select sum(r.quantity)::integer from public.storefront_stock_reservations r
        where r.transaction_id = p_transaction_id and r.product_id = ti.product_id and r.reservation_status = 'active'
      ), 0)
  ) then
    raise exception 'Reserved quantities do not match the order items; order cannot be fulfilled.' using errcode = '23514';
  end if;

  -- Mark reservations consumed before reducing stock; the reservation guard then protects other pending orders.
  update public.storefront_stock_reservations
    set reservation_status = 'consumed', updated_at = now()
  where transaction_id = p_transaction_id and reservation_status = 'active';

  for v_res in
    select r.inventory_id, r.product_id, r.quantity, i.current_stock
    from public.storefront_stock_reservations r
    join public.inventory i on i.id = r.inventory_id
    where r.transaction_id = p_transaction_id and r.reservation_status = 'consumed'
    order by r.inventory_id
    for update of i
  loop
    if v_res.current_stock < v_res.quantity then
      raise exception 'Reserved stock is no longer available; order could not be completed.' using errcode = '23514';
    end if;
    update public.inventory
      set current_stock = current_stock - v_res.quantity,
          last_updated_at = now(), updated_at = now()
    where id = v_res.inventory_id;
    insert into public.inventory_adjustments (
      organization_id, inventory_id, staff_id, adjustment_type,
      quantity_before, quantity_delta, quantity_after, reason,
      reference_type, reference_id, is_demo
    ) values (
      v_org_id, v_res.inventory_id, v_staff_id, 'stock_out',
      v_res.current_stock, -v_res.quantity, v_res.current_stock - v_res.quantity,
      'Customer web order fulfilled: ' || v_tx.transaction_no,
      'sales_transaction', p_transaction_id, false
    );
  end loop;

  update public.sales_transactions set status = 'completed', updated_at = now()
    where id = p_transaction_id;
  update public.payments set payment_status = 'paid', paid_at = now(), updated_at = now()
    where transaction_id = p_transaction_id and payment_status = 'pending';
  insert into public.audit_logs (
    organization_id, staff_id, action, entity_table, entity_id, details, is_demo
  ) values (
    v_org_id, v_staff_id, 'customer_order_completed', 'sales_transactions', p_transaction_id,
    jsonb_build_object('transaction_no', v_tx.transaction_no, 'total_amount', v_tx.total_amount), false
  );
  perform public.refresh_warehouse(current_date);
  return jsonb_build_object('id', p_transaction_id, 'transaction_no', v_tx.transaction_no, 'status', 'completed');
end;
$$;
revoke all on function public.complete_electronics_store_order(uuid) from public, anon;
grant execute on function public.complete_electronics_store_order(uuid) to authenticated;


commit;
