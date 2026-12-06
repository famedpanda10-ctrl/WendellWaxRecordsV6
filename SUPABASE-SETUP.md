# Wendell Wax Records — Supabase setup

Before using Supabase features, replace `YOUR_PROJECT_REF` and `YOUR_SUPABASE_PUBLISHABLE_KEY` in `supabase-config.js` with the project URL and publishable key from your new Supabase project. The publishable key is intended for browser use; database and storage security must be enforced by the policies below.

## 1. Create the administrator account

In Supabase Dashboard, open **Authentication → Users → Add user**. Create the store owner's email and password. Confirm the user if the dashboard offers that option. Open the new user and copy its **User UID**.

Create administrator accounts manually from the Supabase dashboard. If you enable the optional customer accounts below, public sign-ups still receive customer access only.

## 2. Run the database and security SQL

Open **SQL Editor → New query**. Replace `PASTE_ADMIN_USER_UUID_HERE` in the SQL below with the UID copied in step 1. Then run the complete script.

```sql
create table if not exists public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  artist text not null default '',
  description text,
  price numeric(10,2),
  quantity integer not null default 0,
  condition text,
  format text,
  cover_color text,
  image_url text,
  image_path text,
  featured boolean not null default false,
  row_order integer not null default 0,
  date_added timestamptz default now(),
  created_at timestamptz default now()
);

alter table public.inventory_items add column if not exists description text;
alter table public.inventory_items add column if not exists price numeric(10,2);
alter table public.inventory_items add column if not exists quantity integer not null default 0;
alter table public.inventory_items add column if not exists condition text;
alter table public.inventory_items add column if not exists format text;
alter table public.inventory_items add column if not exists cover_color text;
alter table public.inventory_items add column if not exists image_url text;
alter table public.inventory_items add column if not exists image_path text;
alter table public.inventory_items add column if not exists featured boolean not null default false;
alter table public.inventory_items add column if not exists row_order integer not null default 0;
alter table public.inventory_items add column if not exists date_added timestamptz default now();
alter table public.inventory_items add column if not exists created_at timestamptz default now();

create table if not exists public.music_tracks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  artist text not null,
  audio_path text not null,
  cover_image_url text,
  cover_image_path text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz default now()
);
alter table public.music_tracks add column if not exists cover_image_url text;
alter table public.music_tracks add column if not exists cover_image_path text;
alter table public.music_tracks add column if not exists sort_order integer not null default 0;
alter table public.music_tracks add column if not exists is_active boolean not null default true;
alter table public.music_tracks add column if not exists created_at timestamptz default now();

alter table public.inventory_items enable row level security;
alter table public.music_tracks enable row level security;

-- Remove the broad example policies from the initial quick-start, if they were created.
drop policy if exists "Public can view inventory" on public.inventory_items;
drop policy if exists "Admins can manage inventory" on public.inventory_items;
drop policy if exists "Public can view music" on public.music_tracks;
drop policy if exists "Admins can manage music" on public.music_tracks;
drop policy if exists "Public read inventory items" on public.inventory_items;
drop policy if exists "Owner manages inventory items" on public.inventory_items;
drop policy if exists "Public read music tracks" on public.music_tracks;
drop policy if exists "Owner manages music tracks" on public.music_tracks;

create policy "Public read inventory items" on public.inventory_items
for select to anon, authenticated using (true);
create policy "Owner manages inventory items" on public.inventory_items
for all to authenticated
using (auth.uid() = 'PASTE_ADMIN_USER_UUID_HERE'::uuid)
with check (auth.uid() = 'PASTE_ADMIN_USER_UUID_HERE'::uuid);
create policy "Public read music tracks" on public.music_tracks
for select to anon, authenticated using (true);
create policy "Owner manages music tracks" on public.music_tracks
for all to authenticated
using (auth.uid() = 'PASTE_ADMIN_USER_UUID_HERE'::uuid)
with check (auth.uid() = 'PASTE_ADMIN_USER_UUID_HERE'::uuid);

-- Public bucket downloads; only the designated owner can upload, update, or delete.
drop policy if exists "Owner uploads store media" on storage.objects;
drop policy if exists "Owner reads store media metadata" on storage.objects;
drop policy if exists "Owner updates store media" on storage.objects;
drop policy if exists "Owner deletes store media" on storage.objects;
create policy "Owner reads store media metadata" on storage.objects
for select to authenticated
using (bucket_id in ('music','product-images') and auth.uid() = 'PASTE_ADMIN_USER_UUID_HERE'::uuid);
create policy "Owner uploads store media" on storage.objects
for insert to authenticated
with check (bucket_id in ('music','product-images') and auth.uid() = 'PASTE_ADMIN_USER_UUID_HERE'::uuid);
create policy "Owner updates store media" on storage.objects
for update to authenticated
using (bucket_id in ('music','product-images') and auth.uid() = 'PASTE_ADMIN_USER_UUID_HERE'::uuid)
with check (bucket_id in ('music','product-images') and auth.uid() = 'PASTE_ADMIN_USER_UUID_HERE'::uuid);
create policy "Owner deletes store media" on storage.objects
for delete to authenticated
using (bucket_id in ('music','product-images') and auth.uid() = 'PASTE_ADMIN_USER_UUID_HERE'::uuid);
```

Apply the versioned migrations in this order after setting up the tables and owner policies above. Connecting Stripe is a separate step.

1. `supabase/migrations/202611290001_commerce_backend.sql` (replace the owner UID placeholder before running).
2. `supabase/migrations/202611300001_checkout_service_role_grants.sql`.
3. `supabase/migrations/202612050001_checkout_reservations_and_idempotency.sql`.
4. `supabase/migrations/202612050002_public_form_policy_hardening.sql`.
5. `supabase/migrations/202612050003_checkout_session_binding.sql`.
6. `supabase/migrations/202612050004_owner_overview.sql` (replace the owner UID placeholder with the same Auth UID used by the earlier owner policies).
7. `supabase/migrations/202612050005_intelligent_wishlist.sql`.
8. `supabase/migrations/202612050006_wishlist_refinement.sql`.
9. `supabase/migrations/202612050007_owner_content.sql`.

The third migration adds reserved-stock tracking and payment validation; the fourth hardens public-form insert policies. Both are additive and do not reset existing data. Apply them before deploying the updated checkout and webhook functions. Review `BACKEND-SETUP.md` for Stripe secrets, CORS origins, webhook subscriptions, and required scheduled cleanup.

## 3. Create the storage buckets

Open **Storage → New bucket** and create these exact bucket names (spelling matters), both with **Public bucket** enabled:

- `music`
- `product-images` (plural; not `product-image`)

Do not create additional upload policies in the dashboard; the SQL above creates owner-only upload/update/delete policies.


## 4. How the buckets, tables, and website connect

- `music` stores the actual audio file.
- `product-images` stores product photos and song artwork.
- `music_tracks` stores the song title, artist, audio file path, artwork URL, and whether the song is active.
- `inventory_items` stores product details and product-image URLs.

**Important:** Uploading a file into Storage alone does not create a row in a database table. The website reads the `music_tracks` table, not a list of every file in the bucket. Use the Store Manager's **Manage music** form to upload the audio and artwork together. It uploads the files and creates the matching `music_tracks` row.

For files already uploaded manually, the simplest reliable method is to upload them again through the Store Manager after the setup and code update. This creates the database connection automatically. You can then delete the manually uploaded duplicate from Storage.

## 5. Test locally

Open the project folder in VS Code. Use the Live Server extension to open `index.html` (do not test by opening the file directly). Visit `admin.html`, sign in with the administrator email/password, and try adding one inventory item, then add a music track with both an audio file and its cover image. The dashboard uploads both files and creates the matching database rows. Check that the public inventory page and homepage show them.

## 6. Publish

After local testing, commit and push the changed files to the existing GitHub repository. GitHub Pages will deploy the update.

## Security notes

- `supabase-config.js` contains only the URL and publishable key, which are designed for browser use.
- Never put a Supabase secret key or service-role key in this repository.
- Create the owner account manually. Customer registration is optional and must use email confirmation.
- The SQL binds write access to one specific Auth user UID. If you change the owner account, update the UID in the RLS policies.
- Public music and product images are downloadable by anyone because the buckets are public. Do not upload private or unlicensed material.
- This starter manager does not implement sales checkout or decrement inventory automatically; it manages catalogue quantities only.

## Owner overview

After applying migration 6, sign in to Store Manager and choose **Overview**. Select 7, 30, or 90 days and use **Refresh overview** to reload database-backed sales and order counts. The inventory snapshot is current across all dates. Daily sales use UTC and the date the order was placed. Retail inventory value counts priced units at their listing price, including reserved units. Acquisition costs are not tracked.

## Enable optional customer accounts

After migration 6, verify that the owner's Auth UID matches the existing inventory, storage, order and Store Manager policies. Under **Authentication → URL Configuration**, set the Site URL to your deployed site and add the deployed `account.html` redirect URL. To preserve the selected record through confirmation, allow queries on that path (for example `https://famedpanda10-ctrl.github.io/WendellWaxRecordsV6/account.html**`). Add a separate local redirect rule only for an isolated test project. Enable the Email provider, email confirmation and new user sign-ups only when you are ready to accept account registrations. Configure and test your auth email delivery and rate limits before launch.

In the test project, register a customer, follow the confirmation and recovery links, and verify that the customer can save and remove records and cannot access Store Manager or another user's wishlist. Use the existing checkout flow for guest purchases. Checkout orders are not linked to customer accounts by this change.

## Enable the intelligent wishlist

Apply migration 7 in **Supabase Dashboard → SQL Editor → New query**, after migration 6. For an existing project, apply only missing migrations. The new migration extends the current wishlist table, backfills descriptions, and keeps a tracking entry when an inventory listing is deleted.

Deploy the matching frontend after the migration. Use the existing `account.html` Auth redirect rules and test registration with email confirmation, sign-in, password recovery and address changes in an isolated project. Sessions use browser session storage. Closing the tab ends that local session; server-side account data and wishlists remain saved. Earlier browser wishlist records are claimed by the first account that attempts to import them. On failure, retry from that same account.

Owners can enter one verified track per line in **Store Manager → Manage inventory**. The wishlist only uses those track listings when matching songs. **Store Manager → Overview** shows demand aggregates for records tracked by at least two different customers.

After migration 8, wishlists and matching listings are paginated in groups of 12. Search and filters evaluate the complete saved list. Owner reports use aggregates from at least two distinct customers, with the same threshold for smaller groups displayed in the report.

Wishlist refresh still records availability transitions for entries on the current page. To prepare background checks later, use a trusted database scheduler or a service-role request to run `select public.process_wishlist_availability(100);` in the isolated test project. The first check records a baseline and repeated checks skip entries checked in the prior five minutes. Later newly qualifying product IDs produce in-account notices for opted-in customers. No job or email delivery is installed by the migration. Configure a cadence only after measuring batch duration and reviewing volume.

For an existing project, apply migration 8 in **SQL Editor → New query** before publishing the updated frontend. Verify the owner and customer accounts, wishlist paging, availability notices, and recent inventory history with test data. Fresh installations follow steps 1–9 in order. This migration adds fields and functions without changing the existing Stripe or external shop settings.

## Enable owner website content

When integration work resumes, open the isolated Supabase project and run migration 9 in **SQL Editor → New query** after migration 8. Keep all earlier migration files. This migration adds owner-only draft editing and publishing functions plus a public read function for published sections. No new credentials or environment variables are required.

Use the isolated owner account to save a draft and confirm that guests still see the current page. Publish the draft and verify it on the appropriate public page. Save a second draft and confirm that guests still see the first version. Unpublish the slot and confirm the built-in content returns. Check that a customer account cannot read drafts or publish changes. Repeat in production only after production activation is authorized.
