# Fourthwall setup — Wendell Wax Records

## Current integration

The website's `merch.html` page already links to the existing Fourthwall shop:

`https://wendell-wax-records-shop.fourthwall.com`

The Merch page uses Fourthwall as the merchant of record for those products: customers leave the Wendell Wax website and complete merch checkout on Fourthwall. Fourthwall handles its own product options, payments, shipping/tax calculation, order confirmation, and fulfillment settings.

**Do not route Fourthwall merch through the custom Stripe checkout.** The Stripe cart in this project is for products listed in Supabase `inventory_items` (for example, records sold from the store's own inventory). Keep these as separate purchase flows.

## Dashboard checks

1. Sign in to the Fourthwall dashboard for the shop above.
2. Confirm the shop is published or that the products are available through the shop's current checkout flow.
3. Confirm the products, variants, prices, shipping rules, taxes, support details, and branding in Fourthwall.
4. Open the website's `merch.html` page and test the **Visit the Fourthwall shop** button.
5. Complete a test purchase using Fourthwall's own test/preview workflow if available in the account. Do not use a live payment method for testing.

If the shop's domain changes, update the link in `merch.html`.

## Optional: display Fourthwall products inside the custom website

Fourthwall offers a Storefront API for a custom headless storefront. It can read the shop catalogue and create carts, then sends the customer to Fourthwall-hosted checkout. Fourthwall states that its shop pages cannot be embedded in an iframe.

To enable this later:

1. In the Fourthwall dashboard, open **Settings → For developers → Storefront API**.
2. Create a Storefront API token (the token begins with `ptkn_`).
3. Use only that Storefront API token for the storefront API. Do not use the separate Platform Open API username/password.
4. Follow the current official API reference for product/collection retrieval, cart creation, cart updates, and the checkout URL format.
5. Keep Fourthwall checkout as the payment flow for Fourthwall products.

The token is intended for read access to the product catalogue, but it is still a credential and should not be committed to source control. If you want a token-backed integration, place it in a deployment environment variable or a small server-side proxy rather than hard-coding a private credential into a public repository.

Official documentation:
- Storefront integration overview: https://docs.fourthwall.com/storefront/overview
- Storefront API reference: https://docs.fourthwall.com/storefront-api/
- Help article on external websites: https://help.fourthwall.com/manage-my-shop/shop-settings/embedding-your-store-on-an-external-website
