# Store Manager handover

## Verify setup before opening the store

1. Use the intended Supabase project. Verify its browser publishable key and URL with the read-only PowerShell request in [Backend setup](BACKEND-SETUP.md).
2. Follow the ordered SQL list in [Supabase setup](SUPABASE-SETUP.md). On an existing project, apply only missing migrations. Use the same owner Auth UID in the overview migration as in the inventory and order policies.
3. Configure the Stripe test key, webhook signing secret, site URL and allowed origins as documented. Deploy both Edge Functions to the test project.
4. In an isolated test database, confirm that an owner can sign in and manage inventory. Confirm guest stock browsing and that an ordinary account cannot read the owner overview.
5. Test Stripe checkout, cancellation, expiry, duplicate webhook delivery and the last-copy reservation flow in Test mode. Review scheduled cleanup and gateway rate limiting before live checkout.

## Weekly operations

- Open `admin.html` and sign in as the assigned owner.
- Use **Overview** to inspect current inventory and orders placed in the last 7, 30 or 90 days. Sales include current paid, processing, shipped and completed USD orders. Daily grouping is UTC and based on order creation time. Inventory value uses listed retail prices.
- Use **Manage inventory** to search by title, artist or SKU, edit listings and set online availability. Physical quantity must cover reserved units. Use **Export inventory CSV** to download stock and listing details.
- Use **Manage music** to manage the playlist, using audio and artwork you have permission to publish. Inventory and music storage are public.
- Use the Stripe Dashboard for payment reconciliation. The Store Manager overview displays payment/order status and is read-only. Shipment changes and refunds are handled outside this dashboard.

## Local verification from PowerShell

From the repository root, with Python, Node and Deno installed:

```powershell
python tests/check_site.py
Get-ChildItem *.js | ForEach-Object { node --check $_.FullName; if ($LASTEXITCODE) { throw "Syntax check failed" } }
node --test tests/checkout-body.test.mjs
deno run --no-lock --allow-read tests/database-permissions.mjs
python -m http.server 3000
```

## Turn on storefront integrations when ready

| Integration | Public setting | Activation check |
| --- | --- | --- |
| Supabase | Set the verified project URL and browser publishable key in `supabase-config.js`. | Verify a public inventory read and owner sign-in. Use the ordered SQL and Auth setup in [Supabase setup](SUPABASE-SETUP.md). |
| Stripe | Set `stripeCheckoutEnabled: true` in an isolated test copy of `shop-config.js` to exercise checkout, then enable it in the published copy after the checkout and webhook checks pass. | Keep the Stripe secret key and webhook signing secret in Supabase Edge Function secrets. Follow [Backend setup](BACKEND-SETUP.md). |
| Printify | Paste the published HTTPS storefront URL into `printifyShopUrl` in `shop-config.js`. | Verify the public shop and its separate checkout before publishing the link. A Printify API token is unnecessary for this link. |

Supabase can go live while Stripe checkout remains off. The checkout switch controls the website UI; an already deployed checkout Edge Function has its own configuration. Fourthwall remains available while Printify is being prepared. No database migration is required for these placeholders.
