begin;

-- Order changes must use a trusted server path. Browser owner policies still allow reads.
revoke insert, update, delete, truncate, references, trigger
  on public.store_orders, public.store_order_items from public, anon, authenticated;

create or replace function public.bind_store_checkout_session(
  p_order_id uuid,
  p_checkout_session_id text
) returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_order public.store_orders%rowtype;
begin
  if p_checkout_session_id is null or btrim(p_checkout_session_id) = '' then
    raise exception 'Checkout session ID is required';
  end if;

  select * into v_order
  from public.store_orders
  where id = p_order_id
  for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.stripe_checkout_session_id is not null
    and v_order.stripe_checkout_session_id <> p_checkout_session_id then
    raise exception 'Checkout session does not match order';
  end if;
  if v_order.status <> 'pending' then raise exception 'Order is not pending'; end if;

  if not exists (
    select 1 from public.store_order_reservations
    where order_id = p_order_id and status = 'reserved'
  ) then
    raise exception 'Order has no active inventory reservation';
  end if;

  update public.store_order_reservations
    set stripe_checkout_session_id = p_checkout_session_id, updated_at = now()
    where order_id = p_order_id and status = 'reserved';

  update public.store_orders
    set stripe_checkout_session_id = p_checkout_session_id, updated_at = now()
    where id = p_order_id;
end;
$$;

revoke all on function public.bind_store_checkout_session(uuid, text)
  from public, anon, authenticated;
grant execute on function public.bind_store_checkout_session(uuid, text) to service_role;

commit;
