begin;

alter table public.inventory_items
  add column if not exists reserved_quantity integer not null default 0;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.inventory_items'::regclass
      and conname = 'inventory_items_reserved_quantity_check'
  ) then
    alter table public.inventory_items
      add constraint inventory_items_reserved_quantity_check
      check (quantity >= 0 and reserved_quantity >= 0 and reserved_quantity <= quantity) not valid;
  end if;
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.store_order_items'::regclass
      and conname = 'store_order_items_line_total_check'
  ) then
    alter table public.store_order_items
      add constraint store_order_items_line_total_check
      check (line_total_cents = unit_price_cents * quantity) not valid;
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.store_orders'::regclass
      and conname = 'store_orders_total_check'
  ) then
    alter table public.store_orders
      add constraint store_orders_total_check
      check (total_cents = subtotal_cents + shipping_cents) not valid;
  end if;
end;
$$;

alter table public.store_orders
  add column if not exists checkout_idempotency_key text,
  add column if not exists reservation_expires_at timestamptz;

create unique index if not exists store_orders_checkout_idempotency_key_unique
  on public.store_orders(checkout_idempotency_key)
  where checkout_idempotency_key is not null;

create table if not exists public.store_order_reservations (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.store_orders(id) on delete cascade,
  inventory_item_id uuid references public.inventory_items(id) on delete set null,
  stripe_checkout_session_id text,
  quantity integer not null check (quantity > 0),
  status text not null default 'reserved'
    check (status in ('reserved', 'released', 'consumed')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (order_id, inventory_item_id),
  check (status <> 'reserved' or inventory_item_id is not null)
);

create index if not exists store_order_reservations_expiration_idx
  on public.store_order_reservations(status, expires_at);

alter table public.store_order_reservations enable row level security;
revoke all on public.store_order_reservations from public, anon, authenticated;
grant select, insert, update, delete on public.store_order_reservations to service_role;

create or replace function public.reserve_store_order_inventory(
  p_order_id uuid,
  p_expires_at timestamptz
) returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_order public.store_orders%rowtype;
  v_inventory public.inventory_items%rowtype;
  v_line record;
begin
  select * into v_order
  from public.store_orders
  where id = p_order_id
  for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.status <> 'pending' then raise exception 'Order is not pending'; end if;

  if exists (
    select 1 from public.store_order_reservations
    where order_id = p_order_id and status = 'reserved'
  ) then
    return;
  end if;

  if p_expires_at <= now() or p_expires_at > now() + interval '24 hours' then
    raise exception 'Reservation expiration is invalid';
  end if;

  for v_line in
    select inventory_item_id, sum(quantity)::integer as quantity
    from public.store_order_items
    where order_id = p_order_id
    group by inventory_item_id
    order by inventory_item_id
  loop
    if v_line.inventory_item_id is null then
      raise exception 'An item in this order no longer exists';
    end if;

    select * into v_inventory
    from public.inventory_items
    where id = v_line.inventory_item_id
    for no key update;
    if not found then raise exception 'An item in this order no longer exists'; end if;
    if v_inventory.is_available_online is distinct from true then
      raise exception 'An item in this order is not available online';
    end if;
    if v_inventory.quantity - v_inventory.reserved_quantity < v_line.quantity then
      raise exception 'Insufficient inventory for an item in this order';
    end if;

    update public.inventory_items
      set reserved_quantity = reserved_quantity + v_line.quantity,
          updated_at = now()
      where id = v_line.inventory_item_id;

    insert into public.store_order_reservations (
      order_id, inventory_item_id, quantity, expires_at
    ) values (
      p_order_id, v_line.inventory_item_id, v_line.quantity, p_expires_at
    );
  end loop;

  update public.store_orders
    set reservation_expires_at = p_expires_at,
        updated_at = now()
    where id = p_order_id;
end;
$$;

create or replace function public.create_reserved_store_order(
  p_email text,
  p_idempotency_key text,
  p_subtotal_cents integer,
  p_expires_at timestamptz,
  p_items jsonb
) returns uuid
language plpgsql
security invoker
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_order_id uuid;
begin
  if coalesce(jsonb_array_length(p_items), 0) = 0 then
    raise exception 'Order must contain items';
  end if;

  insert into public.store_orders (
    customer_email, checkout_idempotency_key, subtotal_cents, total_cents
  ) values (
    p_email, p_idempotency_key, p_subtotal_cents, p_subtotal_cents
  ) returning id into v_order_id;

  insert into public.store_order_items (
    order_id, inventory_item_id, item_title, item_artist, unit_price_cents,
    quantity, line_total_cents
  )
  select v_order_id, inventory_item_id, item_title, item_artist, unit_price_cents,
    quantity, line_total_cents
  from jsonb_to_recordset(p_items) as item (
    inventory_item_id uuid, item_title text, item_artist text, unit_price_cents integer,
    quantity integer, line_total_cents integer
  );

  perform public.reserve_store_order_inventory(v_order_id, p_expires_at);
  return v_order_id;
end;
$$;

create or replace function public.release_store_order_reservation(
  p_order_id uuid,
  p_checkout_session_id text,
  p_new_status text
) returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_order public.store_orders%rowtype;
  v_reservation record;
  v_updated integer;
begin
  if p_new_status not in ('payment_failed', 'cancelled') then
    raise exception 'Invalid released order status';
  end if;

  select * into v_order
  from public.store_orders
  where id = p_order_id
  for update;
  if not found then raise exception 'Order not found'; end if;

  if p_checkout_session_id is not null
    and v_order.stripe_checkout_session_id is not null
    and v_order.stripe_checkout_session_id <> p_checkout_session_id then
    raise exception 'Checkout session does not match order';
  end if;
  if v_order.status <> 'pending' then return; end if;

  for v_reservation in
    select inventory_item_id, sum(quantity)::integer as quantity
    from public.store_order_reservations
    where order_id = p_order_id and status = 'reserved'
    group by inventory_item_id
    order by inventory_item_id
  loop
    update public.inventory_items
      set reserved_quantity = reserved_quantity - v_reservation.quantity,
          updated_at = now()
      where id = v_reservation.inventory_item_id
        and reserved_quantity >= v_reservation.quantity;
    get diagnostics v_updated = row_count;
    if v_updated <> 1 then
      raise exception 'Inventory reservation could not be released';
    end if;
  end loop;

  update public.store_order_reservations
    set status = 'released', updated_at = now()
    where order_id = p_order_id and status = 'reserved';

  update public.store_orders
    set status = p_new_status,
        stripe_checkout_session_id = coalesce(stripe_checkout_session_id, p_checkout_session_id),
        updated_at = now()
    where id = p_order_id;
end;
$$;

create or replace function public.complete_paid_store_order_v2(
  p_order_id uuid,
  p_checkout_session_id text,
  p_payment_intent_id text,
  p_amount_total_cents bigint,
  p_currency text,
  p_shipping_name text default null,
  p_shipping_address jsonb default null
) returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_order public.store_orders%rowtype;
  v_inventory public.inventory_items%rowtype;
  v_line record;
  v_reserved_quantity integer;
  v_has_reservations boolean;
  v_updated integer;
  v_subtotal bigint;
begin
  select * into v_order
  from public.store_orders
  where id = p_order_id
  for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.stripe_checkout_session_id is not null
    and v_order.stripe_checkout_session_id <> p_checkout_session_id then
    raise exception 'Checkout session does not match order';
  end if;
  if p_amount_total_cents is null or p_amount_total_cents <> v_order.total_cents
    or lower(coalesce(p_currency, '')) <> v_order.currency then
    raise exception 'Stripe payment amount or currency does not match order';
  end if;

  if v_order.status in ('paid', 'processing', 'shipped', 'completed') then
    return;
  end if;
  if v_order.status <> 'pending' then raise exception 'Order is not pending'; end if;

  select coalesce(sum(line_total_cents), 0)::bigint
    into v_subtotal
    from public.store_order_items
    where order_id = p_order_id;
  if v_subtotal <> v_order.subtotal_cents
    or v_order.subtotal_cents + v_order.shipping_cents <> v_order.total_cents then
    raise exception 'Order totals are inconsistent';
  end if;

  select exists (
    select 1 from public.store_order_reservations
    where order_id = p_order_id and status = 'reserved'
  ) into v_has_reservations;

  for v_line in
    select inventory_item_id, sum(quantity)::integer as quantity
    from public.store_order_items
    where order_id = p_order_id and inventory_item_id is not null
    group by inventory_item_id
    order by inventory_item_id
  loop
    select * into v_inventory
    from public.inventory_items
    where id = v_line.inventory_item_id
    for no key update;
    if not found then raise exception 'An item in this order no longer exists'; end if;

    if v_has_reservations then
      select coalesce(sum(quantity), 0)::integer into v_reserved_quantity
      from public.store_order_reservations
      where order_id = p_order_id
        and inventory_item_id = v_line.inventory_item_id
        and status = 'reserved';
      if v_reserved_quantity <> v_line.quantity then
        raise exception 'Inventory reservation does not match order';
      end if;
      update public.inventory_items
        set quantity = quantity - v_line.quantity,
            reserved_quantity = reserved_quantity - v_line.quantity,
            updated_at = now()
        where id = v_line.inventory_item_id
          and quantity >= v_line.quantity
          and reserved_quantity >= v_line.quantity;
    else
      if v_inventory.quantity - v_inventory.reserved_quantity < v_line.quantity then
        raise exception 'Insufficient inventory for an item in this order';
      end if;
      update public.inventory_items
        set quantity = quantity - v_line.quantity,
            updated_at = now()
        where id = v_line.inventory_item_id;
    end if;
    get diagnostics v_updated = row_count;
    if v_updated <> 1 then raise exception 'Inventory could not be updated'; end if;
  end loop;

  if v_has_reservations then
    update public.store_order_reservations
      set status = 'consumed',
          stripe_checkout_session_id = p_checkout_session_id,
          updated_at = now()
      where order_id = p_order_id and status = 'reserved';
  end if;

  update public.store_orders
    set status = 'paid',
        stripe_checkout_session_id = coalesce(stripe_checkout_session_id, p_checkout_session_id),
        stripe_payment_intent_id = p_payment_intent_id,
        shipping_name = coalesce(p_shipping_name, shipping_name),
        shipping_address = coalesce(p_shipping_address, shipping_address),
        updated_at = now()
    where id = p_order_id;
end;
$$;

create or replace function public.release_stale_checkout_reservations(
  p_batch_size integer default 100
) returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_order record;
  v_released integer := 0;
begin
  if p_batch_size < 1 or p_batch_size > 500 then
    raise exception 'Invalid batch size';
  end if;

  for v_order in
    select id
    from public.store_orders
    where status = 'pending'
      and stripe_checkout_session_id is null
      and reservation_expires_at < now() - interval '1 hour'
    order by reservation_expires_at
    limit p_batch_size
    for update skip locked
  loop
    perform public.release_store_order_reservation(
      v_order.id,
      null,
      'payment_failed'
    );
    v_released := v_released + 1;
  end loop;

  return v_released;
end;
$$;

revoke all on function public.reserve_store_order_inventory(uuid, timestamptz)
  from public, anon, authenticated;
revoke all on function public.create_reserved_store_order(text, text, integer, timestamptz, jsonb)
  from public, anon, authenticated;
revoke all on function public.release_store_order_reservation(uuid, text, text)
  from public, anon, authenticated;
revoke all on function public.complete_paid_store_order_v2(uuid, text, text, bigint, text, text, jsonb)
  from public, anon, authenticated;
revoke all on function public.release_stale_checkout_reservations(integer)
  from public, anon, authenticated;
grant execute on function public.reserve_store_order_inventory(uuid, timestamptz) to service_role;
grant execute on function public.create_reserved_store_order(text, text, integer, timestamptz, jsonb)
  to service_role;
grant execute on function public.release_store_order_reservation(uuid, text, text) to service_role;
grant execute on function public.complete_paid_store_order_v2(uuid, text, text, bigint, text, text, jsonb)
  to service_role;
grant execute on function public.release_stale_checkout_reservations(integer)
  to service_role;

commit;
