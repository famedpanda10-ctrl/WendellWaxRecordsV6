begin;

-- Replace with the same owner UID used by the base Supabase policies.
create or replace function public.is_store_manager()
returns boolean
language sql
stable
security invoker
set search_path = pg_catalog, public, pg_temp
as $$
  select coalesce(auth.uid() = 'PASTE_ADMIN_USER_UUID_HERE'::uuid, false);
$$;

revoke all on function public.is_store_manager() from public, anon;
grant execute on function public.is_store_manager() to authenticated;

create or replace function public.store_manager_overview(p_days integer default 30)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_since timestamptz;
begin
  if not public.is_store_manager() then
    raise exception 'Store manager access required' using errcode = '42501';
  end if;
  if p_days is null or p_days not in (7, 30, 90) then
    raise exception 'Choose a 7, 30, or 90 day reporting period' using errcode = '22023';
  end if;
  v_since := now() - make_interval(days => p_days);

  return jsonb_build_object(
    'inventory', (select jsonb_build_object(
      'units', coalesce(sum(quantity), 0),
      'available', coalesce(sum(quantity - reserved_quantity), 0),
      'reserved', coalesce(sum(reserved_quantity), 0),
      'retail_value', coalesce(sum(price * quantity), 0),
      'low_stock', count(*) filter (where quantity - reserved_quantity between 1 and 2),
      'sold_out', count(*) filter (where quantity = reserved_quantity)
    ) from public.inventory_items),
    'orders', (select jsonb_build_object(
      'sales_cents', coalesce(sum(total_cents) filter (
        where status in ('paid', 'processing', 'shipped', 'completed') and currency = 'usd'), 0),
      'completed', count(*) filter (where status = 'completed'),
      'pending', count(*) filter (where status = 'pending'),
      'failed', count(*) filter (where status = 'payment_failed')
    ) from public.store_orders where created_at >= v_since),
    'recent', (select coalesce(jsonb_agg(to_jsonb(recent) order by recent.created_at desc), '[]'::jsonb)
      from (select id, status, total_cents, currency, created_at
        from public.store_orders where created_at >= v_since
        order by created_at desc, id desc limit 10) recent),
    'trend', (select coalesce(jsonb_agg(to_jsonb(daily) order by daily.day desc), '[]'::jsonb)
      from (select (created_at at time zone 'UTC')::date as day, sum(total_cents) as cents
        from public.store_orders
        where created_at >= v_since and currency = 'usd'
          and status in ('paid', 'processing', 'shipped', 'completed')
        group by 1) daily)
  );
end;
$$;

revoke all on function public.store_manager_overview(integer) from public, anon;
grant execute on function public.store_manager_overview(integer) to authenticated;

create index if not exists store_orders_created_at_idx on public.store_orders(created_at desc);

commit;
