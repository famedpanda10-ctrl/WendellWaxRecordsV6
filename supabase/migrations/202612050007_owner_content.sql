begin;

create table public.store_content (
  slot text primary key check (slot in (
    'home', 'announcement', 'featured', 'picks', 'loves', 'parodies', 'events',
    'donny', 'ziggy', 'photos', 'hours', 'contact', 'social', 'promotion'
  )),
  draft jsonb not null default '{}' check (jsonb_typeof(draft) = 'object' and octet_length(draft::text) <= 16000),
  published jsonb,
  published_at timestamptz
);
alter table public.store_content enable row level security;
revoke all on public.store_content from public, anon, authenticated;
grant select on public.store_content to authenticated;

create policy "Store manager edits content drafts" on public.store_content
  for select to authenticated using (public.is_store_manager());

create function public.save_store_content_draft(p_slot text, p_draft jsonb)
returns void
language plpgsql security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if not public.is_store_manager() then
    raise exception 'Store manager access required' using errcode = '42501';
  end if;
  insert into public.store_content(slot, draft) values (p_slot, p_draft)
    on conflict (slot) do update set draft = excluded.draft;
end;
$$;

create function public.publish_store_content(p_slot text, p_visible boolean)
returns void
language plpgsql security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if not public.is_store_manager() then
    raise exception 'Store manager access required' using errcode = '42501';
  end if;
  if p_visible is null then raise exception 'Visibility is required' using errcode = '22023'; end if;
  update public.store_content
    set published = case when p_visible then draft end,
        published_at = case when p_visible then now() end
    where slot = p_slot;
  if not found then raise exception 'Save a draft first' using errcode = '22023'; end if;
end;
$$;

create function public.get_published_store_content(p_slots text[])
returns jsonb
language sql stable security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select coalesce(jsonb_object_agg(slot, published), '{}')
  from public.store_content where slot = any(p_slots) and published is not null;
$$;

revoke all on function public.save_store_content_draft(text,jsonb), public.publish_store_content(text,boolean), public.get_published_store_content(text[])
  from public, anon, authenticated;
grant execute on function public.save_store_content_draft(text,jsonb), public.publish_store_content(text,boolean) to authenticated;
grant execute on function public.get_published_store_content(text[]) to anon, authenticated;

commit;
