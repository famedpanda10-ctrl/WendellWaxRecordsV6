begin;

grant usage on schema public to service_role;
grant select, insert, update, delete on public.store_orders to service_role;
grant select, insert, update, delete on public.store_order_items to service_role;

commit;
