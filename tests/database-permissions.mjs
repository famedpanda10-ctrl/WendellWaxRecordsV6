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
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
    $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text);
  alter table storage.objects enable row level security;
  grant usage on schema auth, storage to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  grant select, insert, update, delete on storage.objects to anon, authenticated;
  insert into auth.users values ('${owner}'), ('${customer}');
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
console.log("Role and RLS checks, repeat binding, reservation rollback, payment validation, duplicate payment and stale cleanup passed.");
await db.close();
