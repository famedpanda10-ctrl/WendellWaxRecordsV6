
-- Wendell Wax Records: commerce and customer-feature backend.
-- Run after the existing inventory_items and music_tracks setup.
-- Replace the admin UUID below with the store owner's Supabase Auth UID.
begin;

alter table public.inventory_items
  add column if not exists genre text,
  add column if not exists release_year integer,
  add column if not exists sleeve_condition text,
  add column if not exists is_available_online boolean not null default true,
  add column if not exists sku text,
  add column if not exists updated_at timestamptz not null default now();

create unique index if not exists inventory_items_sku_unique
  on public.inventory_items(sku) where sku is not null;

create table if not exists public.store_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  customer_email text not null,
  status text not null default 'pending'
    check (status in ('pending','paid','processing','shipped','completed','cancelled','refunded','payment_failed')),
  currency text not null default 'usd' check (currency = lower(currency)),
  subtotal_cents integer not null check (subtotal_cents >= 0),
  shipping_cents integer not null default 0 check (shipping_cents >= 0),
  total_cents integer not null check (total_cents >= 0),
  stripe_checkout_session_id text unique,
  stripe_payment_intent_id text unique,
  shipping_name text,
  shipping_address jsonb,
  customer_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.store_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.store_orders(id) on delete cascade,
  inventory_item_id uuid references public.inventory_items(id) on delete set null,
  item_title text not null,
  item_artist text,
  unit_price_cents integer not null check (unit_price_cents >= 0),
  quantity integer not null check (quantity > 0),
  line_total_cents integer not null check (line_total_cents >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.record_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  customer_name text not null,
  customer_email text not null,
  artist text not null,
  record_title text not null,
  format text,
  notes text,
  status text not null default 'new' check (status in ('new','reviewing','found','unavailable','closed')),
  created_at timestamptz not null default now()
);

create table if not exists public.trade_submissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  customer_name text not null,
  customer_email text not null,
  artist text not null,
  record_title text not null,
  format text,
  condition_description text not null,
  estimated_quantity integer not null default 1 check (estimated_quantity > 0),
  photos jsonb not null default '[]'::jsonb,
  notes text,
  status text not null default 'new' check (status in ('new','reviewing','offer_made','accepted','declined','completed')),
  created_at timestamptz not null default now()
);

create table if not exists public.newsletter_subscribers (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  status text not null default 'subscribed' check (status in ('subscribed','unsubscribed')),
  source text not null default 'website',
  created_at timestamptz not null default now(),
  unsubscribed_at timestamptz
);

create table if not exists public.customer_wishlist (
  user_id uuid not null references auth.users(id) on delete cascade,
  inventory_item_id uuid not null references public.inventory_items(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, inventory_item_id)
);

create index if not exists store_orders_user_created_idx on public.store_orders(user_id, created_at desc);
create index if not exists store_orders_status_created_idx on public.store_orders(status, created_at desc);
create index if not exists store_order_items_order_idx on public.store_order_items(order_id);
create index if not exists record_requests_created_idx on public.record_requests(created_at desc);
create index if not exists trade_submissions_created_idx on public.trade_submissions(created_at desc);

alter table public.store_orders enable row level security;
alter table public.store_order_items enable row level security;
alter table public.record_requests enable row level security;
alter table public.trade_submissions enable row level security;
alter table public.newsletter_subscribers enable row level security;
alter table public.customer_wishlist enable row level security;

-- Public visitors can submit forms, but cannot read submissions or customer lists.
drop policy if exists "Public submit record requests" on public.record_requests;
create policy "Public submit record requests" on public.record_requests
  for insert to anon, authenticated with check (
    length(trim(customer_name)) between 1 and 120
    and length(trim(customer_email)) between 3 and 254
    and length(trim(artist)) between 1 and 160
    and length(trim(record_title)) between 1 and 160
  );

drop policy if exists "Public submit trade requests" on public.trade_submissions;
create policy "Public submit trade requests" on public.trade_submissions
  for insert to anon, authenticated with check (
    length(trim(customer_name)) between 1 and 120
    and length(trim(customer_email)) between 3 and 254
    and length(trim(artist)) between 1 and 160
    and length(trim(record_title)) between 1 and 160
    and length(trim(condition_description)) between 1 and 2000
  );

drop policy if exists "Public subscribe newsletter" on public.newsletter_subscribers;
create policy "Public subscribe newsletter" on public.newsletter_subscribers
  for insert to anon, authenticated with check (
    email = lower(trim(email)) and length(email) between 5 and 254
  );

-- Customers can manage only their own wishlist and read only their own order.
drop policy if exists "Customers manage own wishlist" on public.customer_wishlist;
create policy "Customers manage own wishlist" on public.customer_wishlist
  for all to authenticated using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Customers read own orders" on public.store_orders;
create policy "Customers read own orders" on public.store_orders
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "Customers read own order items" on public.store_order_items;
create policy "Customers read own order items" on public.store_order_items
  for select to authenticated using (
    exists (select 1 from public.store_orders o
      where o.id = order_id and o.user_id = auth.uid())
  );

-- Store-owner access. Replace this UID in both policies with the actual admin Auth UID.
drop policy if exists "Store owner manages orders" on public.store_orders;
create policy "Store owner manages orders" on public.store_orders
  for all to authenticated
  using (auth.uid() = 'PASTE_ADMIN_USER_UUID_HERE'::uuid)
  with check (auth.uid() = 'PASTE_ADMIN_USER_UUID_HERE'::uuid);

drop policy if exists "Store owner manages order items" on public.store_order_items;
create policy "Store owner manages order items" on public.store_order_items
  for all to authenticated
  using (auth.uid() = 'PASTE_ADMIN_USER_UUID_HERE'::uuid)
  with check (auth.uid() = 'PASTE_ADMIN_USER_UUID_HERE'::uuid);

drop policy if exists "Store owner manages record requests" on public.record_requests;
create policy "Store owner manages record requests" on public.record_requests
  for all to authenticated
  using (auth.uid() = 'PASTE_ADMIN_USER_UUID_HERE'::uuid)
  with check (auth.uid() = 'PASTE_ADMIN_USER_UUID_HERE'::uuid);

drop policy if exists "Store owner manages trade submissions" on public.trade_submissions;
create policy "Store owner manages trade submissions" on public.trade_submissions
  for all to authenticated
  using (auth.uid() = 'PASTE_ADMIN_USER_UUID_HERE'::uuid)
  with check (auth.uid() = 'PASTE_ADMIN_USER_UUID_HERE'::uuid);

drop policy if exists "Store owner manages newsletter" on public.newsletter_subscribers;
create policy "Store owner manages newsletter" on public.newsletter_subscribers
  for all to authenticated
  using (auth.uid() = 'PASTE_ADMIN_USER_UUID_HERE'::uuid)
  with check (auth.uid() = 'PASTE_ADMIN_USER_UUID_HERE'::uuid);

-- Called only by the Stripe webhook using the service-role key.
-- Locks stock rows and performs payment + stock changes in one transaction.
create or replace function public.complete_paid_store_order(
  p_order_id uuid,
  p_checkout_session_id text,
  p_payment_intent_id text,
  p_shipping_name text default null,
  p_shipping_address jsonb default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.store_orders%rowtype;
  v_line record;
begin
  select * into v_order from public.store_orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.status in ('paid','processing','shipped','completed') then return; end if;
  if v_order.status <> 'pending' then raise exception 'Order is not pending'; end if;

  for v_line in
    select inventory_item_id, quantity
    from public.store_order_items
    where order_id = p_order_id and inventory_item_id is not null
    order by inventory_item_id
  loop
    perform 1 from public.inventory_items
      where id = v_line.inventory_item_id
      for update;
    if not found then raise exception 'An item in this order no longer exists'; end if;
    if (select quantity from public.inventory_items where id = v_line.inventory_item_id) < v_line.quantity then
      raise exception 'Insufficient inventory for an item in this order';
    end if;
  end loop;

  update public.inventory_items i
    set quantity = i.quantity - x.quantity,
        updated_at = now()
  from (
    select inventory_item_id, sum(quantity)::integer as quantity
    from public.store_order_items
    where order_id = p_order_id and inventory_item_id is not null
    group by inventory_item_id
  ) x
  where i.id = x.inventory_item_id;

  update public.store_orders
    set status = 'paid',
        stripe_checkout_session_id = p_checkout_session_id,
        stripe_payment_intent_id = p_payment_intent_id,
        shipping_name = coalesce(p_shipping_name, shipping_name),
        shipping_address = coalesce(p_shipping_address, shipping_address),
        updated_at = now()
    where id = p_order_id;
end;
$$;

revoke all on function public.complete_paid_store_order(uuid,text,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.complete_paid_store_order(uuid,text,text,text,jsonb) to service_role;

-- API role grants; RLS remains the row-level security boundary.
grant select, insert, update, delete on public.store_orders to service_role;
grant select, insert, update, delete on public.store_order_items to service_role;
grant select, insert, update, delete on public.store_orders to authenticated;
grant select, insert, update, delete on public.store_order_items to authenticated;
grant insert on public.record_requests to anon, authenticated;
grant insert on public.trade_submissions to anon, authenticated;
grant insert on public.newsletter_subscribers to anon, authenticated;
grant select, insert, update, delete on public.record_requests to authenticated;
grant select, insert, update, delete on public.trade_submissions to authenticated;
grant select, insert, update, delete on public.newsletter_subscribers to authenticated;
grant select, insert, delete on public.customer_wishlist to authenticated;

commit;
