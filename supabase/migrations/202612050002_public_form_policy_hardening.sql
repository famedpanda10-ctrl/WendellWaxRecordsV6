-- Restrict public inserts to valid pending submissions and retire the legacy RPC.
begin;

drop policy if exists "Public submit record requests" on public.record_requests;
create policy "Public submit record requests" on public.record_requests
  for insert to anon, authenticated with check (
    (user_id is null or user_id = auth.uid())
    and status = 'new'
    and length(trim(customer_name)) between 1 and 120
    and length(trim(customer_email)) between 3 and 254
    and length(trim(artist)) between 1 and 160
    and length(trim(record_title)) between 1 and 160
    and (format is null or length(format) <= 80)
    and (notes is null or length(notes) <= 4000)
  );

drop policy if exists "Public submit trade requests" on public.trade_submissions;
create policy "Public submit trade requests" on public.trade_submissions
  for insert to anon, authenticated with check (
    (user_id is null or user_id = auth.uid())
    and status = 'new'
    and case
      when jsonb_typeof(photos) = 'array' then jsonb_array_length(photos) <= 10
      else false
    end
    and pg_column_size(photos) <= 16384
    and length(trim(customer_name)) between 1 and 120
    and length(trim(customer_email)) between 3 and 254
    and length(trim(artist)) between 1 and 160
    and length(trim(record_title)) between 1 and 160
    and length(trim(condition_description)) between 1 and 2000
    and (format is null or length(format) <= 80)
    and (notes is null or length(notes) <= 4000)
  );

drop policy if exists "Public subscribe newsletter" on public.newsletter_subscribers;
create policy "Public subscribe newsletter" on public.newsletter_subscribers
  for insert to anon, authenticated with check (
    email = lower(trim(email))
    and length(email) between 5 and 254
    and status = 'subscribed'
    and source = 'website'
    and unsubscribed_at is null
  );

revoke all on function public.complete_paid_store_order(uuid,text,text,text,jsonb)
  from public, anon, authenticated, service_role;

commit;
