begin;

alter table public.customer_wishlist add column collected boolean not null default false;
grant update (collected) on public.customer_wishlist to authenticated;

alter table public.inventory_items
  add column wishlist_title_key text generated always as (public.wishlist_normalize(title)) stored,
  add column wishlist_artist_key text generated always as (public.wishlist_normalize(artist)) stored;
create index inventory_wishlist_title_idx on public.inventory_items(wishlist_title_key);
create index inventory_wishlist_artist_idx on public.inventory_items(wishlist_artist_key);

-- Shared catalog matcher. Return public fields only. The caller supplies an already authorized entry.
create function public.wishlist_catalog_matches(w public.customer_wishlist)
returns table (
  id uuid, title text, artist text, format text, condition text, price numeric, image_url text,
  available_quantity integer, is_available_online boolean, confirmed boolean, match_rank integer
)
language sql stable security invoker
set search_path = pg_catalog, public, pg_temp
as $$
  with criteria as (
    select public.wishlist_normalize(w.album_name) album,
      public.wishlist_normalize(w.artist) creator, public.wishlist_normalize(w.song_title) song,
      public.wishlist_normalize(w.preferred_format) wanted_format,
      public.wishlist_normalize(w.preferred_condition) wanted_condition
  )
  select i.id, i.title, i.artist, i.format, i.condition, i.price, i.image_url,
    greatest(0, i.quantity - i.reserved_quantity), i.is_available_online, m.confirmed,
    case when i.id = w.inventory_item_id then 0 when m.confirmed then 1 else 2 end
  from public.inventory_items i cross join criteria c
  cross join lateral (
    select i.id is not distinct from w.inventory_item_id or
      ((c.album = '' or i.wishlist_title_key = c.album)
        and (c.creator = '' or i.wishlist_artist_key = c.creator)
        and (c.song = '' or exists (select from unnest(i.track_listing) track
          where public.wishlist_normalize(track) = c.song))) as confirmed
  ) m
  where (i.id = w.inventory_item_id or (
    (c.album <> '' or c.creator <> '' or c.song <> '')
    and (c.album = '' or strpos(i.wishlist_title_key, c.album) > 0)
    and (c.creator = '' or strpos(i.wishlist_artist_key, c.creator) > 0)
    and (c.song = '' or exists (select from unnest(i.track_listing) track
      where strpos(public.wishlist_normalize(track), c.song) > 0))
  ))
  and (c.wanted_format = '' or public.wishlist_normalize(i.format) = c.wanted_format)
  and (c.wanted_condition = '' or public.wishlist_normalize(i.condition) = c.wanted_condition)
  and (w.max_price is null or i.price <= w.max_price);
$$;

create function public.wishlist_page(
  p_offset integer default 0, p_search text default '', p_filter text default 'all', p_sort text default 'recent'
) returns jsonb
language plpgsql stable security invoker
set search_path = pg_catalog, public, pg_temp
as $$
declare
  term text := public.wishlist_normalize(left(p_search, 120));
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if p_offset is null or p_offset < 0 or p_filter is null or p_sort is null
    or p_filter not in ('all','in','store','out','missing','possible','multiple','collected')
    or p_sort not in ('recent','album','artist','availability','price') then
    raise exception 'Invalid wishlist page options' using errcode = '22023';
  end if;
  return (
    with owned as materialized (
      select w.* from public.customer_wishlist w where w.user_id = auth.uid()
    ), filtered as materialized (
      select w.*, m.products, m.match_count, m.confirmed_count, m.online, m.in_store, m.lowest_price
      from owned w
      cross join lateral (
        with matches as materialized (
          select * from public.wishlist_catalog_matches(w)
        )
        select (select coalesce(jsonb_agg(to_jsonb(preview) order by preview.match_rank, preview.title, preview.id),'[]')
                from (select * from matches order by match_rank, title, id limit 12) preview) products,
          count(*) match_count, count(*) filter (where confirmed) confirmed_count,
          coalesce(bool_or(confirmed and available_quantity > 0 and is_available_online and price >= .5),false) online,
          coalesce(bool_or(confirmed and available_quantity > 0 and (not is_available_online or price is null or price < .5)),false) in_store,
          min(price) lowest_price
        from matches
      ) m
      where term = '' or strpos(public.wishlist_normalize(concat_ws(' ',w.album_name,w.song_title,w.artist)),term) > 0
    ), visible as materialized (
      select * from filtered f where
        case p_filter
          when 'all' then true when 'in' then f.online or f.in_store
          when 'store' then f.in_store when 'out' then f.confirmed_count > 0 and not f.online and not f.in_store
          when 'missing' then f.match_count = 0 when 'possible' then f.match_count > f.confirmed_count
          when 'multiple' then f.match_count > 1 when 'collected' then f.collected
        end
    ), numbered as (
      select v.*, row_number() over (order by
        case when p_sort = 'album' then public.wishlist_normalize(album_name) end,
        case when p_sort = 'artist' then public.wishlist_normalize(artist) end,
        case when p_sort = 'availability' then case when online then 0 when in_store then 1
          when confirmed_count > 0 then 2 when match_count > 0 then 3 else 4 end end,
        case when p_sort = 'price' then lowest_price end nulls last,
        created_at desc, id) position from visible v
    )
    select jsonb_build_object(
      'checked_at', now(), 'total', (select count(*) from owned),
      'collected', (select count(*) from owned where collected),
      'available', (select count(*) from filtered where online or in_store),
      'filtered_total', (select count(*) from visible),
      'entries', coalesce((select jsonb_agg(to_jsonb(n) - 'position' order by position)
        from numbered n where position > p_offset and position <= p_offset::bigint + 12), '[]'::jsonb)
    )
  );
end;
$$;

create function public.wishlist_product_page(p_entry uuid, p_offset integer default 0)
returns jsonb
language sql stable security invoker
set search_path = pg_catalog, public, pg_temp
as $$
  select jsonb_build_object('products', coalesce(jsonb_agg(to_jsonb(p) order by p.match_rank, p.title, p.id),'[]'))
  from (
    select m.* from public.customer_wishlist w
    cross join lateral public.wishlist_catalog_matches(w) m
    where w.id = p_entry and w.user_id = auth.uid()
    order by m.match_rank, m.title, m.id offset greatest(0, p_offset) limit 12
  ) p;
$$;

alter table public.wishlist_match_state add column available_product_ids uuid[];
alter table public.wishlist_notifications add column read_at timestamptz;
grant update (read_at) on public.wishlist_notifications to authenticated;
create policy "Customers mark own availability notices read" on public.wishlist_notifications
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

create function public.store_wishlist_demand_report(p_search text default '', p_days integer default 90)
returns jsonb
language plpgsql stable security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare term text := public.wishlist_normalize(left(p_search, 120));
begin
  if not public.is_store_manager() then raise exception 'Store manager access required' using errcode = '42501'; end if;
  if p_days is null or p_days not in (30, 90, 365) then
    raise exception 'Choose a 30, 90 or 365 day period' using errcode = '22023';
  end if;
  return (select coalesce(jsonb_agg(to_jsonb(report) order by report.customers desc, report.kind, report.label), '[]')
    from (
      select field.kind, min(field.label) label, count(distinct w.user_id) customers,
        case when count(distinct w.user_id) filter (where w.created_at >= now()-interval '7 days') >= 2
          then count(distinct w.user_id) filter (where w.created_at >= now()-interval '7 days') end as last_seven_days,
        case when count(distinct w.user_id) filter (where not state.had_online_match) >= 2
          then count(distinct w.user_id) filter (where not state.had_online_match) end as waiting_customers,
        case when count(distinct w.user_id) filter (where w.max_price is not null) >= 2
          then min(w.max_price) end as minimum_budget,
        case when count(distinct w.user_id) filter (where w.max_price is not null) >= 2
          then max(w.max_price) end as maximum_budget
      from public.customer_wishlist w
      left join public.wishlist_match_state state on state.entry_id = w.id
      cross join lateral (values ('Album',w.album_name), ('Artist',w.artist), ('Song',w.song_title),
        ('Format',w.preferred_format), ('Condition',w.preferred_condition)) field(kind,label)
      where w.created_at >= now() - make_interval(days => p_days)
        and public.wishlist_normalize(field.label) <> ''
        and (term = '' or strpos(public.wishlist_normalize(field.label), term) > 0)
      group by field.kind, public.wishlist_normalize(field.label)
      having count(distinct w.user_id) >= 2
      order by customers desc, field.kind, min(field.label) limit 100
    ) report);
end;
$$;
revoke all on function public.store_wishlist_demand_report(text,integer) from public, anon;
grant execute on function public.store_wishlist_demand_report(text,integer) to authenticated;

-- Internal transition check. All callers hold the wishlist entry row lock.
create function public.record_wishlist_availability(w public.customer_wishlist)
returns void
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $$
declare
  product_ids uuid[];
  previous_ids uuid[];
  previously_available boolean;
begin
  if not w.notify or not exists (select 1 from auth.users
    where id = w.user_id and raw_user_meta_data->'wishlist_notifications' = 'true'::jsonb) then return; end if;
  select available_product_ids, had_online_match into previous_ids, previously_available
    from public.wishlist_match_state where entry_id = w.id;
  select coalesce(array_agg(p.id order by p.id), '{}') into product_ids
    from public.wishlist_catalog_matches(w) p
    where p.confirmed and p.available_quantity > 0 and p.is_available_online and p.price >= .5;
  if (previous_ids is not null and not product_ids <@ previous_ids)
     or (previous_ids is null and previously_available is false and cardinality(product_ids) > 0) then
    insert into public.wishlist_notifications(user_id, entry_id, record_label)
    values (w.user_id, w.id, coalesce(w.album_name, w.song_title, w.artist, 'Saved record'));
  end if;
  insert into public.wishlist_match_state(entry_id, had_online_match, last_checked_at, available_product_ids)
  values (w.id, cardinality(product_ids) > 0, now(), product_ids)
  on conflict (entry_id) do update set had_online_match = excluded.had_online_match,
    last_checked_at = excluded.last_checked_at, available_product_ids = excluded.available_product_ids;
end;
$$;
revoke all on function public.record_wishlist_availability(public.customer_wishlist) from public, anon, authenticated, service_role;

create function public.refresh_wishlist_page(
  p_offset integer default 0, p_search text default '', p_filter text default 'all', p_sort text default 'recent'
) returns jsonb
language plpgsql security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  result jsonb;
  target public.customer_wishlist;
begin
  result := public.wishlist_page(p_offset, p_search, p_filter, p_sort);
  for target in
    select w.* from public.customer_wishlist w
    where w.user_id = auth.uid() and w.notify
      and w.id in (select (j->>'id')::uuid from jsonb_array_elements(result->'entries') j)
    order by w.id for update skip locked
  loop
    perform public.record_wishlist_availability(target);
  end loop;
  return result;
end;
$$;
revoke all on function public.refresh_wishlist_page(integer,text,text,text) from public, anon;
grant execute on function public.refresh_wishlist_page(integer,text,text,text) to authenticated;

-- Invoke from a future trusted scheduler. Process oldest entries first, including entries never checked.
create function public.process_wishlist_availability(p_limit integer default 100)
returns integer
language plpgsql security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  target public.customer_wishlist;
  count_done integer := 0;
begin
  if p_limit is null or p_limit not between 1 and 500 then
    raise exception 'Invalid wishlist batch limit' using errcode = '22023';
  end if;
  for target in
    select w.*
    from public.customer_wishlist w
    join auth.users u on u.id = w.user_id and u.raw_user_meta_data->'wishlist_notifications' = 'true'::jsonb
    left join public.wishlist_match_state s on s.entry_id = w.id
    where w.notify and (s.last_checked_at is null or s.last_checked_at < now() - interval '5 minutes')
    order by s.last_checked_at nulls first, w.id limit p_limit
    for update of w skip locked
  loop
    perform public.record_wishlist_availability(target);
    count_done := count_done + 1;
  end loop;
  return count_done;
end;
$$;

revoke all on function public.wishlist_catalog_matches(public.customer_wishlist),
  public.wishlist_page(integer,text,text,text), public.wishlist_product_page(uuid,integer),
  public.process_wishlist_availability(integer) from public, anon, authenticated;
grant execute on function public.wishlist_catalog_matches(public.customer_wishlist),
  public.wishlist_page(integer,text,text,text), public.wishlist_product_page(uuid,integer) to authenticated;
grant execute on function public.process_wishlist_availability(integer) to service_role;

alter table public.inventory_items
  add column additional_image_urls text[] not null default '{}',
  add constraint inventory_additional_images_bounded
    check (cardinality(additional_image_urls) <= 6 and octet_length(additional_image_urls::text) <= 12000);

create table public.inventory_change_history (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null,
  listing_title text not null,
  operation text not null,
  before_stock jsonb,
  after_stock jsonb,
  created_at timestamptz not null default now()
);
create index inventory_change_history_recent_idx on public.inventory_change_history(created_at desc);
alter table public.inventory_change_history enable row level security;
revoke all on public.inventory_change_history from public, anon, authenticated;
grant select on public.inventory_change_history to authenticated;
create policy "Store manager views inventory history" on public.inventory_change_history
  for select to authenticated using (public.is_store_manager());

create function public.log_inventory_change() returns trigger
language plpgsql security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare before_data jsonb; after_data jsonb;
begin
  if tg_op <> 'INSERT' then
    before_data := jsonb_build_object('quantity',old.quantity,'reserved',old.reserved_quantity,
      'price',old.price,'online',old.is_available_online);
  end if;
  if tg_op <> 'DELETE' then
    after_data := jsonb_build_object('quantity',new.quantity,'reserved',new.reserved_quantity,
      'price',new.price,'online',new.is_available_online);
  end if;
  if before_data is distinct from after_data then
    insert into public.inventory_change_history(listing_id,listing_title,operation,before_stock,after_stock)
    values (coalesce(new.id,old.id),coalesce(new.title,old.title),tg_op,before_data,after_data);
  end if;
  return null;
end;
$$;
revoke all on function public.log_inventory_change() from public, anon, authenticated;
create trigger inventory_change_history_trigger after insert or update or delete on public.inventory_items
for each row execute function public.log_inventory_change();

commit;
