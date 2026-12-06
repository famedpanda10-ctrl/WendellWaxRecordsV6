begin;

create function public.wishlist_normalize(value text)
returns text
language sql immutable parallel safe
set search_path = pg_catalog, public, pg_temp
as $$
  select trim(regexp_replace(
    lower(regexp_replace(normalize(coalesce(value, ''), NFKD), U&'[\0300-\036F]', '', 'g')),
    '[^[:alnum:]]+', ' ', 'g'
  ));
$$;

alter table public.inventory_items
  add column track_listing text[] not null default '{}',
  add constraint inventory_track_listing_limit
    check (cardinality(track_listing) <= 100 and octet_length(track_listing::text) <= 16000);

alter table public.customer_wishlist
  add column id uuid not null default gen_random_uuid(),
  add column saved_inventory_id uuid,
  add column album_name text,
  add column song_title text,
  add column artist text,
  add column preferred_format text,
  add column preferred_condition text,
  add column max_price numeric(10,2),
  add column notes text,
  add column notify boolean not null default false,
  add column updated_at timestamptz not null default now();

update public.customer_wishlist w
set saved_inventory_id = w.inventory_item_id,
    album_name = nullif(left(trim(i.title), 240), ''),
    artist = nullif(left(trim(i.artist), 160), '')
from public.inventory_items i where i.id = w.inventory_item_id;

alter table public.customer_wishlist
  drop constraint customer_wishlist_pkey,
  drop constraint customer_wishlist_inventory_item_id_fkey,
  alter column inventory_item_id drop not null,
  add primary key (id),
  add unique (user_id, inventory_item_id),
  add unique (user_id, saved_inventory_id),
  add foreign key (inventory_item_id) references public.inventory_items(id) on delete set null,
  add constraint wishlist_identity_required check (
    saved_inventory_id is not null or
    public.wishlist_normalize(album_name) <> '' or
    public.wishlist_normalize(song_title) <> '' or
    public.wishlist_normalize(artist) <> ''
  ),
  add constraint wishlist_fields_bounded check (
    length(album_name) <= 240 and length(song_title) <= 240 and length(artist) <= 160
    and length(preferred_format) <= 80 and length(preferred_condition) <= 80
    and length(notes) <= 2000 and (max_price is null or max_price between 0 and 999999.99)
  );

create index customer_wishlist_owner_created_idx on public.customer_wishlist(user_id, created_at desc);

create unique index wishlist_unique_manual_request on public.customer_wishlist (
  user_id, public.wishlist_normalize(album_name), public.wishlist_normalize(song_title),
  public.wishlist_normalize(artist), public.wishlist_normalize(preferred_format),
  public.wishlist_normalize(preferred_condition), coalesce(max_price, -1)
) where saved_inventory_id is null;

revoke all on public.customer_wishlist from public, anon;
revoke update on public.customer_wishlist from authenticated;
grant update (album_name, song_title, artist, preferred_format, preferred_condition, max_price, notes, notify)
  on public.customer_wishlist to authenticated;

create function public.wishlist_capture_listing()
returns trigger
language plpgsql security invoker
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if tg_op = 'INSERT' and new.inventory_item_id is not null then
    select nullif(left(trim(title), 240), ''), nullif(left(trim(artist), 160), '')
      into new.album_name, new.artist
      from public.inventory_items where id = new.inventory_item_id;
    new.saved_inventory_id := new.inventory_item_id;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger wishlist_capture_listing before insert or update on public.customer_wishlist
for each row execute function public.wishlist_capture_listing();

create function public.import_wishlist_records(p_records jsonb, p_expected_user uuid)
returns uuid[]
language plpgsql security invoker
set search_path = pg_catalog, public, pg_temp
as $$
declare
  item record;
  processed uuid[] := '{}';
begin
  if auth.uid() is null or auth.uid() is distinct from p_expected_user then
    raise exception 'Sign in required for this account' using errcode = '42501';
  end if;
  if jsonb_typeof(p_records) is distinct from 'array' or jsonb_array_length(p_records) > 100
    or pg_column_size(p_records) > 80000 then
    raise exception 'Invalid wishlist import' using errcode = '22023';
  end if;
  for item in select * from jsonb_to_recordset(p_records) as r(id uuid, title text, artist text) loop
    if item.id is null then raise exception 'Invalid record ID' using errcode = '22023'; end if;
    insert into public.customer_wishlist(user_id, inventory_item_id, saved_inventory_id, album_name, artist)
    values (auth.uid(), (select id from public.inventory_items where id = item.id), item.id,
            nullif(left(trim(item.title), 240), ''), nullif(left(trim(item.artist), 160), ''))
    on conflict (user_id, saved_inventory_id) do nothing;
    processed := array_append(processed, item.id);
  end loop;
  return processed;
end;
$$;

-- Catalog results contain only public inventory fields and the caller's entries.
create function public.get_wishlist_matches()
returns jsonb
language sql stable security invoker
set search_path = pg_catalog, public, pg_temp
as $$
  select jsonb_build_object('checked_at', now(), 'entries', coalesce(jsonb_agg(to_jsonb(w) ||
    jsonb_build_object('products', coalesce(m.products, '[]'::jsonb), 'match_count', m.match_count)
    order by w.created_at desc), '[]'::jsonb))
  from (
    select * from public.customer_wishlist
    where user_id = auth.uid() order by created_at desc limit 100
  ) w
  cross join lateral (
    select jsonb_agg(to_jsonb(p) - 'sort_weight' - 'total'
      order by p.sort_weight, p.title, p.id) as products, coalesce(max(p.total), 0) as match_count
    from (
      select i.id, i.title, i.artist, i.format, i.condition, i.price, i.image_url,
        greatest(0, i.quantity - i.reserved_quantity) as available_quantity,
        i.is_available_online, exact.confirmed, count(*) over () as total,
        case when i.id = w.inventory_item_id then 0 when exact.confirmed then 1 else 2 end as sort_weight
      from public.inventory_items i
      cross join lateral (select
        public.wishlist_normalize(w.album_name) as album,
        public.wishlist_normalize(w.artist) as artist,
        public.wishlist_normalize(w.song_title) as song,
        public.wishlist_normalize(i.title) as title,
        public.wishlist_normalize(i.artist) as creator
      ) n
      cross join lateral (select
        (i.id is not distinct from w.inventory_item_id or
          ((n.album = '' or n.album = n.title) and (n.artist = '' or n.artist = n.creator)
           and (n.song = '' or exists (select 1 from unnest(i.track_listing) track
             where public.wishlist_normalize(track) = n.song)))) as confirmed
      ) exact
      where (i.id = w.inventory_item_id or (
        (n.album <> '' or n.artist <> '' or n.song <> '')
        and (n.album = '' or strpos(n.title, n.album) > 0)
        and (n.artist = '' or strpos(n.creator, n.artist) > 0)
        and (n.song = '' or exists (select 1 from unnest(i.track_listing) track
          where strpos(public.wishlist_normalize(track), n.song) > 0))
      ))
      and (public.wishlist_normalize(w.preferred_format) = '' or
        public.wishlist_normalize(i.format) = public.wishlist_normalize(w.preferred_format))
      and (public.wishlist_normalize(w.preferred_condition) = '' or
        public.wishlist_normalize(i.condition) = public.wishlist_normalize(w.preferred_condition))
      and (w.max_price is null or i.price is not null and i.price <= w.max_price)
      order by sort_weight, i.title, i.id limit 12
    ) p
  ) m;
$$;

revoke all on function public.import_wishlist_records(jsonb, uuid), public.get_wishlist_matches() from public, anon;
grant execute on function public.import_wishlist_records(jsonb, uuid), public.get_wishlist_matches() to authenticated;

create table public.wishlist_match_state (
  entry_id uuid primary key references public.customer_wishlist(id) on delete cascade,
  had_online_match boolean not null,
  last_checked_at timestamptz not null default now()
);
alter table public.wishlist_match_state enable row level security;
revoke all on public.wishlist_match_state from public, anon, authenticated;

create table public.wishlist_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_id uuid not null references public.customer_wishlist(id) on delete cascade,
  record_label text not null,
  created_at timestamptz not null default now()
);
create index wishlist_notifications_owner_created_idx on public.wishlist_notifications(user_id, created_at desc);
alter table public.wishlist_notifications enable row level security;
revoke all on public.wishlist_notifications from public, anon, authenticated;
grant select on public.wishlist_notifications to authenticated;
create policy "Customers read own availability notices" on public.wishlist_notifications
  for select to authenticated using (auth.uid() = user_id);

create function public.refresh_wishlist_matches()
returns jsonb
language plpgsql security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  result jsonb;
  entry jsonb;
  entry_uuid uuid;
  available boolean;
  global_enabled boolean;
  previous boolean;
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  -- Serialize refreshes per account so duplicate fetches cannot create duplicate notices.
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 0));
  result := public.get_wishlist_matches();
  select coalesce(raw_user_meta_data->'wishlist_notifications' = 'true'::jsonb, false)
    into global_enabled from auth.users where id = auth.uid();
  for entry in select * from jsonb_array_elements(result->'entries') loop
    entry_uuid := (entry->>'id')::uuid;
    available := exists (select 1 from jsonb_array_elements(entry->'products') p
      where (p->>'confirmed')::boolean and (p->>'available_quantity')::integer > 0
        and (p->>'is_available_online')::boolean and (p->>'price')::numeric >= .5);
    select had_online_match into previous from public.wishlist_match_state where entry_id = entry_uuid;
    if available and previous is false and global_enabled and entry->'notify' = 'true'::jsonb then
      insert into public.wishlist_notifications(user_id, entry_id, record_label)
      values (auth.uid(), entry_uuid, coalesce(entry->>'album_name', entry->>'song_title', entry->>'artist', 'Saved record'));
    end if;
    insert into public.wishlist_match_state(entry_id, had_online_match)
    values (entry_uuid, available)
    on conflict (entry_id) do update set had_online_match = excluded.had_online_match, last_checked_at = now();
  end loop;
  return result;
end;
$$;

create function public.store_wishlist_demand()
returns jsonb
language plpgsql stable security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if not public.is_store_manager() then
    raise exception 'Store manager access required' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(to_jsonb(d) order by d.customers desc, d.kind, d.label), '[]'::jsonb)
    from (
      select field.kind, min(field.label) as label, count(distinct w.user_id) as customers
      from public.customer_wishlist w
      cross join lateral (values ('Album', w.album_name), ('Artist', w.artist),
        ('Song', w.song_title), ('Format', w.preferred_format)) field(kind, label)
      where public.wishlist_normalize(field.label) <> ''
      group by field.kind, public.wishlist_normalize(field.label)
      having count(distinct w.user_id) >= 2
      order by customers desc, field.kind, min(field.label)
      limit 30
    ) d);
end;
$$;

revoke all on function public.refresh_wishlist_matches(), public.store_wishlist_demand() from public, anon;
grant execute on function public.refresh_wishlist_matches(), public.store_wishlist_demand() to authenticated;

commit;
