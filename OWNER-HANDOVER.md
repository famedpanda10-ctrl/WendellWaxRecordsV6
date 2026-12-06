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

## Wishlist refinement and inventory operations

- Apply migration `202612050006_wishlist_refinement.sql` after `202612050005_intelligent_wishlist.sql` in the intended project's SQL Editor. Verify on an isolated project before publishing. No new environment variables are required.
- In **Store Manager → Overview**, search grouped wishlist demand, pick a date range and export the returned aggregates. Waiting counts reflect the latest recorded match checks.
- In **Manage inventory**, preview a CSV before importing new listings. Import accepts 1–100 rows, requires a title, rejects duplicate SKUs and defaults new listings to in-store only unless the file explicitly sets online availability. Bulk editing uses 1–50 exact SKUs and requires confirmation. Choose online availability, price, genre, format, or condition. Quantity and reservations are outside this workflow.
- Add up to six additional HTTPS image URLs while editing a product. The first image and upload flow continue to use the existing cover field. The **Inventory change history** shows the most recent 30 recorded changes to price, stock, reservations or online availability after the migration.
- Keep scheduled notifications and online checkout off until the integrations are approved. See [Supabase setup](SUPABASE-SETUP.md) for the scheduler command and activation checks.

## Manage published website sections

1. In Store Manager, open **Website content** and choose a section.
2. Enter the copy and, where available, a link or an HTTPS image URL and image description.
3. Select **Save draft** and review the preview. Your visitors continue seeing the current content.
4. Select **Publish saved draft** and check the public page. Select **Unpublish** to restore the built-in content.

Sections include homepage introduction, announcement, featured record, promotion, Ziggy’s Picks, Ziggy Loves, Parody Covers, After Party, owner biography excerpts, store photo, hours, contact, and a social link. The editorial panels highlight one item per section. Existing gallery libraries and event lists still have their own workflows.

Before activation, apply the migrations listed in [Supabase setup](SUPABASE-SETUP.md) to an isolated project, then test owner and customer permissions and the publish workflow. Keep email delivery, scheduled jobs, checkout, Stripe, Fourthwall and Printify on hold until separately authorized.
