import { PGlite } from "npm:@electric-sql/pglite@0.3.15";
import { readFile, readdir } from "node:fs/promises";
import assert from "node:assert/strict";

const db = new PGlite();
const owner = "11111111-1111-4111-8111-111111111111";
const customer = "22222222-2222-4222-8222-222222222222";
const record = "33333333-3333-4333-8333-333333333333";
await db.exec(`
  create role anon;
  create role authenticated;
  create role service_role bypassrls;
  create schema auth;
  create schema storage;
  create table auth.users (id uuid primary key, raw_user_meta_data jsonb);
  create function auth.uid() returns uuid language sql stable as
    $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text);
  alter table storage.objects enable row level security;
  grant usage on schema auth, storage to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  grant select, insert, update, delete on storage.objects to anon, authenticated;
  insert into auth.users(id) values ('${owner}'), ('${customer}');
`);
const install = (await readFile("SUPABASE-SETUP.md", "utf8")).split("```sql\n")[1].split("```")[0];
await db.exec(install.replaceAll("PASTE_ADMIN_USER_UUID_HERE", owner));
for (const file of (await readdir("supabase/migrations")).sort()) {
  await db.exec((await readFile("supabase/migrations/" + file, "utf8")).replaceAll("PASTE_ADMIN_USER_UUID_HERE", owner));
  console.log("Applied", file);
}
await db.exec(`insert into inventory_items(id,title,price,quantity) values ('${record}','Test Record',10,1)`);
const as = async (role, uid = "") => db.exec(`reset role; set request.jwt.claim.sub = '${uid}'; set role ${role};`);
const value = async (sql) => (await db.query(sql)).rows[0]?.result;
const details = JSON.stringify([{inventory_item_id:record,item_title:"Test Record",unit_price_cents:1000,quantity:1,line_total_cents:1000}]);
const orderSql = (key) => `select create_reserved_store_order('test@example.test','${key}',1000,now()+interval '35 minutes','${details}') as result`;
await as("service_role");
const order = await value(orderSql("test-key"));
await assert.rejects(db.query(orderSql("test-key")), {code:"23505"});
await assert.rejects(db.query(orderSql("other-key")), /Insufficient inventory/);
assert.equal(await value("select count(*)::int as result from store_orders"), 1);
await db.query("select bind_store_checkout_session($1,$2)", [order,"cs_test_fixture"]);
await db.query("select bind_store_checkout_session($1,$2)", [order,"cs_test_fixture"]);
await assert.rejects(db.query("select bind_store_checkout_session($1,$2)", [order,"cs_test_different"]), /does not match/);
assert.equal(await value("select stripe_checkout_session_id as result from store_order_reservations"), "cs_test_fixture");

await as("anon");
assert.equal(await value("select count(*)::int as result from inventory_items"), 1);
assert.equal(await value("select count(*)::int as result from store_orders"), 0);
await assert.rejects(db.query("select * from store_order_reservations"), {code:"42501"});
await assert.rejects(db.query("select bind_store_checkout_session($1,$2)", [order,"cs_test_other"]), {code:"42501"});
await assert.rejects(db.query("select complete_paid_store_order($1,'session','intent',null,null)",[order]), {code:"42501"});
await assert.rejects(db.query("insert into inventory_items(title) values ('Unauthorized')"), {code:"42501"});
await assert.rejects(db.query("insert into record_requests(customer_name,customer_email,artist,record_title,status) values ('Guest','guest@example.test','Artist','Record','found')"), {code:"42501"});
await db.query("insert into record_requests(customer_name,customer_email,artist,record_title) values ('Guest','guest@example.test','Artist','Record')");
assert.equal(await value("select count(*)::int as result from record_requests"), 0);

await as("authenticated", customer);
assert.equal(await value("select count(*)::int as result from store_orders"), 0);
assert.equal(await value("select count(*)::int as result from store_order_items"), 0);
await assert.rejects(db.query("insert into storage.objects(bucket_id) values ('music')"), {code:"42501"});
await as("authenticated", owner);
assert.equal(await value("select count(*)::int as result from store_orders"), 1);
assert.equal(await value("select count(*)::int as result from store_order_items"), 1);
await assert.rejects(db.query("update store_orders set status='paid'"), {code:"42501"});
await assert.rejects(db.query("delete from store_order_items"), {code:"42501"});
await db.query("insert into storage.objects(bucket_id) values ('music')");
await db.query("insert into inventory_items(title) values ('Owner fixture')");

await as("service_role");
const complete = (amount, currency) => db.query("select complete_paid_store_order_v2($1,$2,$3,$4,$5)",[order,"cs_test_fixture","pi_test_fixture",amount,currency]);
await assert.rejects(complete(1001,"usd"), /amount or currency/);
await assert.rejects(complete(1000,"eur"), /amount or currency/);
await complete(1000,"usd");
await complete(1000,"usd");
assert.equal(await value(`select quantity + reserved_quantity as result from inventory_items where id='${record}'`), 0);
assert.equal(await value("select status as result from store_order_reservations"), "consumed");
await db.query(`update inventory_items set quantity=1 where id='${record}'`);
const stale = await value(orderSql("stale-key"));
await db.query("update store_orders set reservation_expires_at=now()-interval '2 hours' where id=$1",[stale]);
assert.equal(await value("select release_stale_checkout_reservations(100) as result"), 1);
assert.equal(await value("select release_stale_checkout_reservations(100) as result"), 0);
assert.equal(await value(`select reserved_quantity as result from inventory_items where id='${record}'`), 0);
await as("anon");
await assert.rejects(db.query("select store_manager_overview(30)"), {code:"42501"});
await as("authenticated", customer);
await assert.rejects(db.query("select store_manager_overview(30)"), {code:"42501"});
assert.equal(await value("select is_store_manager() as result"), false);
await db.query("insert into customer_wishlist(user_id,inventory_item_id) values ($1,$2)", [customer,record]);
await assert.rejects(db.query("insert into customer_wishlist(user_id,inventory_item_id) values ($1,$2)", [owner,record]), {code:"42501"});
await as("authenticated", owner);
assert.equal(await value("select is_store_manager() as result"), true);
assert.equal(await value("select count(*)::int as result from customer_wishlist"), 0);
await assert.rejects(db.query("select store_manager_overview(365)"), {code:"22023"});
const overview = await value("select store_manager_overview(30) as result");
assert.equal(overview.orders.sales_cents, 1000);
assert.equal(overview.orders.failed, 1);
assert.equal(overview.inventory.available, 1);
assert.equal(overview.inventory.reserved, 0);
assert.equal(overview.inventory.retail_value, 10);
assert.equal(overview.recent.length, 2);
assert.equal(overview.trend[0].cents, 1000);
console.log("Owner overview authorization, totals, order list and trend passed.");
console.log("Role and RLS checks, repeat binding, reservation rollback, payment validation, duplicate payment and stale cleanup passed.");
await db.exec("reset role");
const rum = "44444444-4444-4444-8444-444444444444";
const alternate = "55555555-5555-4555-8555-555555555555";
const unrelated = "66666666-6666-4666-8666-666666666666";
await db.query(`insert into inventory_items(id,title,artist,price,quantity,track_listing)
values ($1,'Rumoúrs','Fleetwood Mac',20,0,array['Dreams']),
       ($2,'Tusk','Fleetwood Mac',25,2,array['Sara']),
       ($3,'Rumours','Different Artist',20,1,array[]::text[])`, [rum, alternate, unrelated]);
await db.query("update auth.users set raw_user_meta_data=$1::jsonb where id=$2", [JSON.stringify({wishlist_notifications:true}), customer]);
await as("authenticated", customer);
const insertRequest = async (album, song, artist, notify = false) => value(
  `with entry as (insert into customer_wishlist(user_id,album_name,song_title,artist,notify)
    values ('${customer}', ${album}, ${song}, ${artist}, ${notify}) returning id)
    select id as result from entry`
);
await assert.rejects(insertRequest("'  '", "null", "null"), {code:"23514"});
const albumOnly = await insertRequest("'rumours'", "null", "null");
const songOnly = await insertRequest("null", "'Dreams'", "null");
const artistOnly = await insertRequest("null", "null", "'Fleetwood Mac'");
const precise = await insertRequest("'  Rumours! '", "null", "'fleetwood mac'", true);
const partial = await insertRequest("'Rum'", "null", "'Fleetwood Mac'");
await assert.rejects(insertRequest("'rumours'", "null", "'fleetwood mac'"), {code:"23505"});
await assert.rejects(db.query("update customer_wishlist set saved_inventory_id = gen_random_uuid()"), {code:"42501"});
await assert.rejects(db.query("select store_wishlist_demand()"), {code:"42501"});
const result = await value("select refresh_wishlist_matches() as result");
const found = new Map(result.entries.map(entry => [entry.id, entry]));
assert.equal(found.get(albumOnly).match_count, 2);
assert.equal(found.get(songOnly).products[0].id, rum);
assert.equal(found.get(artistOnly).match_count, 2);
assert.equal(found.get(precise).match_count, 1);
assert.equal(found.get(precise).products[0].id, rum);
assert.equal(found.get(precise).products[0].confirmed, true);
assert.equal(found.get(precise).products[0].available_quantity, 0);
assert.equal(found.get(partial).products[0].confirmed, false);
await assert.rejects(db.query("select import_wishlist_records('[]',$1)", [owner]), {code:"42501"});
const importRows = JSON.stringify([{id:alternate,title:"Tusk",artist:"Fleetwood Mac"}]);
await db.query("select import_wishlist_records($1,$2)", [importRows, customer]);
await db.query("select import_wishlist_records($1,$2)", [importRows, customer]);
assert.equal(await value(`select count(*)::int as result from customer_wishlist where inventory_item_id='${alternate}'`), 1);
await db.exec("reset role");
await db.query("update inventory_items set quantity=3,reserved_quantity=1 where id=$1",[rum]);
await db.query("delete from inventory_items where id=$1",[alternate]);
await as("authenticated", customer);
assert.equal(await value(`select album_name as result from customer_wishlist where saved_inventory_id='${alternate}' and inventory_item_id is null`), "Tusk");
const refreshed = await value("select refresh_wishlist_matches() as result");
assert.equal(refreshed.entries.find(entry => entry.id === precise).products[0].available_quantity, 2);
await db.query("select refresh_wishlist_matches()");
assert.equal(await value("select count(*)::int as result from wishlist_notifications"), 1);
await as("authenticated", owner);
assert.equal(await value("select count(*)::int as result from wishlist_notifications"), 0);
assert.deepEqual(await value("select store_wishlist_demand() as result"), []);
console.log("Wishlist matching, deduplication, listing removal, role isolation and notification transition passed.");
await db.close();
