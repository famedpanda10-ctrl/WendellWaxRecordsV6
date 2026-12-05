# Wendell Wax Records — backend expansion package

This package extends the existing Supabase project and current `inventory_items` / `music_tracks` tables. It does not overwrite the current site configuration or frontend files.

## Included

- SQL migration for online commerce, order history, inventory metadata, record requests, trade-in submissions, newsletter subscribers, and customer wishlists.
- Row Level Security (RLS) policies and API grants.
- Stripe Checkout Edge Function. Prices are read from Supabase, not trusted from the browser.
- Stripe webhook Edge Function. It verifies Stripe signatures and records successful payments through a database function.
- Supabase function configuration.

## Important status

This is prepared backend code, not a live-connected or production-tested store. It is not activated until the SQL is run, Edge Functions are deployed, Stripe is configured, and test transactions pass. The current frontend does not yet include the cart, customer forms, wishlist, order dashboard, or admin reporting screens; those need frontend integration after the backend is configured.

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

After the commerce migration succeeds, run `supabase/migrations/202611300001_checkout_service_role_grants.sql` in the SQL Editor. It grants order-table access only to the server-side `service_role`, not public visitors. Do not rerun the commerce migration on a database where it has already been applied; use the second grants migration only if those grants are missing.

## 4. Configure Stripe

Create a Stripe account and use Test mode first.

Checkout passes the customer's email to Stripe as the payment receipt address. Stripe sends automatic receipts only for live payments; test-mode receipts must be sent manually from the Stripe Dashboard. For live payments, make sure your Stripe business contact details are complete.

Required secrets for Supabase Edge Functions:

- `STRIPE_SECRET_KEY` — Stripe test secret key initially.
- `STRIPE_WEBHOOK_SECRET` — signing secret for the webhook endpoint.
- `SUPABASE_URL` — `https://pofvhvdawtvewjrjsjhf.supabase.co`
- `SUPABASE_SERVICE_ROLE_KEY` — Supabase service-role key. Store only as an Edge Function secret. Never put it in frontend files, GitHub, or this ZIP.
- `SITE_URL` — the exact public website origin, for example `https://famedpanda10-ctrl.github.io/WendellWaxRecordsV4` (no trailing slash).

Set secrets in Supabase Dashboard → Edge Functions → Secrets, or use the Supabase CLI:

```bash
supabase secrets set STRIPE_SECRET_KEY=sk_test_REPLACE_ME
supabase secrets set STRIPE_WEBHOOK_SECRET=whsec_REPLACE_ME
supabase secrets set SITE_URL=https://YOUR-GITHUB-USERNAME.github.io/YOUR-REPOSITORY
```

Supabase already provides `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to deployed Edge Functions in the standard hosted environment. If your project setup does not provide them, set them as secrets in the dashboard. Never expose the service-role key to the browser.

## 5. Deploy the Edge Functions

Install and log in to the Supabase CLI, then from the project root run:

```bash
supabase login
supabase link --project-ref pofvhvdawtvewjrjsjhf
supabase functions deploy create-checkout-session
supabase functions deploy stripe-webhook --no-verify-jwt
```

The checkout function is configured with `verify_jwt = false` in `supabase/config.toml` so guest checkout can work from the static site. It accepts an email and cart item IDs/quantities; it recalculates prices and validates stock from the database. Because this endpoint is public, add server-side rate limiting / abuse protection before accepting live payments. Never put a service-role key or Stripe secret in the browser.

## 6. Register the Stripe webhook

In Stripe Dashboard → Developers → Webhooks, add this endpoint:

`https://pofvhvdawtvewjrjsjhf.supabase.co/functions/v1/stripe-webhook`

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
  "items": [
    { "id": "EXISTING_INVENTORY_ITEM_UUID", "quantity": 1 }
  ]
}
```

The function fetches actual product names, prices, online availability, and stock from Supabase. It creates a pending order and item snapshots, then returns a Stripe Checkout URL. The frontend redirects the customer to that URL.

Stripe sends payment events to `stripe-webhook`. The webhook verifies the signature and calls `complete_paid_store_order`, which marks the order paid and decrements inventory in a database transaction.

**Inventory concurrency note:** This initial version checks available quantity when creating checkout and checks/decrements stock when payment succeeds. It does not reserve stock while a customer is on the Stripe checkout page. If two customers attempt to buy the final copy at the same time, one payment could succeed after stock is gone and require manual refund. Before taking live payments, implement stock reservation/expiration or use a transactional reservation RPC and test concurrent checkouts.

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

- Implement frontend cart, customer login/signup, checkout redirect, success/cancel pages, record-request form, trade-in form, newsletter signup, wishlist, and admin order/request management.
- Add spam prevention/rate limiting to public forms and checkout. The database checks are not a substitute for abuse protection.
- Add email receipts/order notifications through a transactional email provider.
- Confirm shipping rates, tax collection, return policy, privacy policy, and terms with the business owner.
- Configure Stripe tax/shipping rules as required by the business. The current function uses no shipping charge and no automatic tax calculation.
- Test successful payment, failed payment, expired checkout, out-of-stock item, duplicate webhook delivery, and customer data access using Stripe test cards.
- Only replace Stripe test keys with live keys after all tests pass and the business owner approves.
- Do not store card numbers or CVC data in Supabase. Stripe Checkout handles payment details.

## Security reminders

- Never commit a Supabase service-role key or Stripe secret key.
- The existing `sb_publishable_...` key in `supabase-config.js` is intended for browser use; keep write permissions protected by RLS.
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
- Implement stock reservation or another oversell-prevention process before live sales. The current function decrements stock after payment and does not reserve it while checkout is open.
- Review business policies, customer support details, refunds, and privacy requirements.

The package cannot verify your live Supabase dashboard settings, Stripe account, Fourthwall dashboard, or deployed website. Those must be checked in their respective accounts.
