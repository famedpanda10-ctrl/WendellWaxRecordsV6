# Wendell Wax Records — backend expansion package

This package extends the existing Supabase project and current `inventory_items` / `music_tracks` tables. It does not overwrite the current site configuration or frontend files.

## Included

- SQL migration for online commerce, order history, inventory metadata, record requests, trade-in submissions, newsletter subscribers, and customer wishlists.
- Row Level Security (RLS) policies and API grants.
- Stripe Checkout Edge Function. Prices are read from Supabase, not trusted from the browser.
- Stripe webhook Edge Function. It verifies Stripe signatures and records successful payments through a database function.
- Supabase function configuration.

## Important status

This is prepared backend code, not a live-connected or production-tested store. It is not activated until the SQL is run, Edge Functions are deployed, Stripe is configured, and test transactions pass. The website includes guest cart and checkout pages, but they require the new Supabase project configuration and deployed backend. Customer request, wishlist, and order-reporting screens are not included.

## 1. Back up the existing database

In Supabase Dashboard, create a database backup or export the current tables before applying migrations.

## 2. Set the store-owner UID in SQL

Open `supabase/migrations/202611290001_commerce_backend.sql`.

Find every occurrence of:

`PASTE_ADMIN_USER_UUID_HERE`

Replace it with the store owner's Supabase Authentication user UID. Do not use the email address. Keep the single quotes and `::uuid`.

This migration assumes the existing `inventory_items` and `music_tracks` tables from the site's current setup already exist. It adds new columns to `inventory_items` and creates the commerce/customer tables.

## 3. Run the migration

In Supabase Dashboard → SQL Editor → New query, paste the complete contents of the migration file and run it.

If SQL reports an error, stop and resolve it before deploying functions. Do not repeatedly run partial fragments without checking the error.

After the commerce migration succeeds, run `supabase/migrations/202611300001_checkout_service_role_grants.sql`, followed by `supabase/migrations/202612050001_checkout_reservations_and_idempotency.sql` and `supabase/migrations/202612050002_public_form_policy_hardening.sql`. The checkout migration adds stock reservations, checkout idempotency, payment-total checks, and server-only reservation functions. The form-policy migration restricts public inserts to new submissions, binds optional user IDs to the signed-in user, bounds text and photo metadata, and revokes the unused legacy payment RPC. These migrations are additive and do not reset existing data. Do not rerun a migration already applied to the database.

Apply `supabase/migrations/202612050003_checkout_session_binding.sql` next, in the same **Supabase Dashboard → SQL Editor → New query**. It makes session binding atomic and changes browser order access to read-only under the existing row policies. The trusted checkout and webhook retain their database access. Deploy the updated checkout function after this migration is applied.

### Verify the intended project from PowerShell

In the intended existing Supabase project, open **Connect** for the Project URL and **Settings → API Keys** for the browser publishable key. From VS Code's PowerShell terminal, run a read-only request before entering the two values in `supabase-config.js`:

```powershell
$projectUrl = (Read-Host "Project URL").TrimEnd('/')
$publishableKey = Read-Host "Browser publishable key"
if (-not $publishableKey.StartsWith('sb_publishable_')) { throw "Use the browser publishable key from Supabase API Keys." }
Invoke-RestMethod -Uri "$projectUrl/rest/v1/inventory_items?select=id&limit=1" -Headers @{ apikey = $publishableKey }
```

An empty array is a successful response for an empty catalogue. A permissions or missing-table error needs investigation in that same project. Keep secret keys in Edge Function settings.

## 4. Configure Stripe

Create a Stripe account and use Test mode first.

Checkout passes the customer's email to Stripe as the payment receipt address. Stripe sends automatic receipts only for live payments; test-mode receipts must be sent manually from the Stripe Dashboard. For live payments, make sure your Stripe business contact details are complete.

Required secrets for Supabase Edge Functions:

- `STRIPE_SECRET_KEY` — Stripe test secret key initially.
- `STRIPE_WEBHOOK_SECRET` — signing secret for the webhook endpoint.
- `SUPABASE_URL` — `https://YOUR_PROJECT_REF.supabase.co`
- `SUPABASE_SERVICE_ROLE_KEY` — Supabase service-role key. Store only as an Edge Function secret. Never put it in frontend files, GitHub, or this ZIP.
- `SITE_URL` — the exact public website base URL, including the repository path on GitHub Pages, for example `https://famedpanda10-ctrl.github.io/WendellWaxRecordsV6` (no trailing slash).
- `ALLOWED_ORIGINS` — comma-separated trusted browser origins, such as `https://YOUR-GITHUB-USERNAME.github.io,http://localhost:4173`. Use origins only (no repository path); do not add `*`.

Set secrets in Supabase Dashboard → Edge Functions → Secrets, or use the Supabase CLI:

```bash
supabase secrets set STRIPE_SECRET_KEY=sk_test_REPLACE_ME
supabase secrets set STRIPE_WEBHOOK_SECRET=whsec_REPLACE_ME
supabase secrets set SITE_URL=https://YOUR-GITHUB-USERNAME.github.io/YOUR-REPOSITORY
supabase secrets set ALLOWED_ORIGINS=https://YOUR-GITHUB-USERNAME.github.io,http://localhost:4173
```

Supabase already provides `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to deployed Edge Functions in the standard hosted environment. If your project setup does not provide them, set them as secrets in the dashboard. Never expose the service-role key to the browser.

## 5. Deploy the Edge Functions

Install and log in to the Supabase CLI, then from the project root run:

```bash
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase functions deploy create-checkout-session
supabase functions deploy stripe-webhook --no-verify-jwt
```

The checkout function is configured with `verify_jwt = false` in `supabase/config.toml` so guest checkout can work from the static site. It accepts a JSON request up to 16 KiB with an email, cart item IDs/quantities, and an idempotency key. It recalculates prices and reserves stock in the database. The `SITE_URL` secret is required, and CORS is restricted to that site's origin plus `ALLOWED_ORIGINS`. CORS is not authentication or abuse prevention: configure a trusted gateway/WAF rate limit before accepting live payments. Never put a service-role key or Stripe secret in the browser.

## 6. Register the Stripe webhook

In Stripe Dashboard → Developers → Webhooks, add this endpoint:

`https://YOUR_PROJECT_REF.supabase.co/functions/v1/stripe-webhook`

Subscribe to these events:

- `checkout.session.completed`
- `checkout.session.async_payment_succeeded`
- `checkout.session.async_payment_failed`
- `checkout.session.expired`

Copy the endpoint's signing secret (`whsec_...`) into the Supabase `STRIPE_WEBHOOK_SECRET` secret. Do not use the Stripe publishable key as the secret key.

## 7. How checkout works

The frontend will call `create-checkout-session` with a JSON body like:

```json
{
  "email": "customer@example.com",
  "idempotency_key": "UUID-GENERATED-BY-THE-CHECKOUT-PAGE",
  "items": [
    { "id": "EXISTING_INVENTORY_ITEM_UUID", "quantity": 1 }
  ]
}
```

The function fetches actual product names, prices, online availability, and stock from Supabase. It creates an idempotent pending order and item snapshots, reserves stock atomically for 35 minutes, then returns a Stripe Checkout URL. Repeated requests with the same idempotency key reuse the same order/session. The frontend redirects the customer to Stripe. If the customer returns using Stripe’s cancel link, the cart remains saved and a retry can reopen the existing session. Checkout creates a new attempt after the server reports that the previous attempt expired.

Stripe sends payment events to `stripe-webhook`. The webhook verifies the signature and calls `complete_paid_store_order_v2`, which checks the stored Stripe session, authoritative order total, and currency before atomically consuming reserved inventory. Duplicate deliveries do not deduct stock twice. Expired and failed sessions release their reservations. Run `select public.release_stale_checkout_reservations(100);` periodically from a trusted server-side scheduler to clean up reservations left behind when session creation failed before its ID was recorded; do not call this from the browser.

**Inventory concurrency note:** Checkout reserves physical stock under row locks before creating a Stripe session. The public catalog shows `quantity - reserved_quantity` as available. An expired-session webhook releases stock; configure the listed Stripe events and Stripe's webhook retries. Test simultaneous purchases of the last copy using an isolated Supabase database and Stripe Test mode.

With Supabase Cron enabled, register this job once in the intended project's SQL Editor after applying the reservation migration:

```sql
select cron.schedule(
  'release-stale-checkout-reservations',
  '*/5 * * * *',
  $$select public.release_stale_checkout_reservations(100);$$
);
```

Check the run history in Supabase Cron. This job handles orders without a recorded Stripe session. Stripe's expiration and failure webhooks handle orders with a recorded session.

## 8. Data available for the admin dashboard

- `store_orders` — order status, customer email, totals, Stripe IDs, shipping details.
- `store_order_items` — purchased item snapshots and quantities.
- `record_requests` — customer requests for specific records.
- `trade_submissions` — customer sell/trade inquiries.
- `newsletter_subscribers` — email signups and subscription status.
- `customer_wishlist` — saved inventory for authenticated users.
- `inventory_items` — new metadata fields: `genre`, `release_year`, `sleeve_condition`, `is_available_online`, `sku`, `updated_at`.

Store-owner policies use the UID you replace in the migration. Customer wishlist/order read policies are limited to the authenticated customer. Public forms can insert requests/submissions/signups but cannot read those tables.

## 9. Before going live

- Implement customer login/signup, record-request form, trade-in form, newsletter signup, wishlist, and admin order/request management if those features are required.
- Configure gateway/WAF rate limiting and spam prevention for public checkout and forms. The database checks and CORS allowlist are not substitutes for abuse protection.
- Add email receipts/order notifications through a transactional email provider.
- Confirm shipping rates, tax collection, return policy, privacy policy, and terms with the business owner.
- Decide which destinations you ship to, how you collect shipping addresses, what shipping rates apply, and how you collect tax. The current checkout charges $0 for shipping, does not collect a shipping address, and has automatic tax disabled.
- Test successful payment, failed payment, expired checkout, out-of-stock item, duplicate webhook delivery, and customer data access using Stripe test cards.
- Only replace Stripe test keys with live keys after all tests pass and the business owner approves.
- Do not store card numbers or CVC data in Supabase. Stripe Checkout handles payment details.

## Security reminders

- Never commit a Supabase service-role key or Stripe secret key.
- The publishable key in `supabase-config.js` is intended for browser use; keep write permissions protected by RLS.
- Do not enable unrestricted public account registration unless the frontend and account policies are ready.
- Public storage buckets mean uploaded audio and images can be downloaded by anyone. Upload only content the store has rights to publish.


## 10. Production readiness checklist

Before changing to live Stripe keys:

- Confirm the owner UID was replaced everywhere in both SQL setup scripts and the commerce migration.
- Confirm both storage buckets exist with the exact names `music` and `product-images`.
- Confirm the checkout and webhook Edge Functions are deployed to the intended Supabase project.
- Confirm the Stripe webhook endpoint is registered and its signing secret is stored in Supabase Secrets.
- Test a paid order, expired checkout, failed payment, duplicate webhook delivery, and out-of-stock condition in Stripe Test mode.
- Decide and configure shipping and tax. The current Stripe function sets shipping to $0 and does not enable automatic tax.
- Add rate limiting / abuse protection to the public checkout endpoint.
- Apply the additive reservation migration, deploy both updated Edge Functions, schedule stale-reservation cleanup, and test last-item concurrency in an isolated environment before live sales.
- Review business policies, customer support details, refunds, and privacy requirements.

The package cannot verify your live Supabase dashboard settings, Stripe account, Fourthwall dashboard, or deployed website. Those must be checked in their respective accounts.
