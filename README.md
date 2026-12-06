# Wendell Wax Records V6
Wendell Wax Records V6 static frontend. Serve via a local HTTP server (VS Code Live Server or `python -m http.server 8000`) and open `index.html`.

Supabase credentials in `supabase-config.js` are placeholders; add the new project's URL and publishable key before using inventory, admin, or checkout features. Review `SUPABASE-SETUP.md` and `BACKEND-SETUP.md` before applying SQL to the intended database; do not reset an existing production database. Apply the listed commerce and public-form policy migrations before deploying the updated Edge Functions. Set `SITE_URL` and `ALLOWED_ORIGINS` as Edge Function secrets; keep Stripe and service-role secrets out of frontend files. Test checkout, inventory reservations, and webhooks in Stripe Test mode against an isolated database before accepting payments. Fourthwall uses the existing hosted shop link, not a catalog API; see `FOURTHWALL-SETUP.md`. No live payment or deployment tests have been performed. Confirm shipping, tax, rate limiting, scheduled reservation cleanup, and webhook subscriptions before launch.

## Search indexing

Generate crawlable metadata, JSON-LD, the sitemap and the repository robots file with `python tools/build_seo.py`. Configuration is in [site-seo.json](site-seo.json). The generic inventory detail route keeps its HTML `noindex`. The optional offline catalog renderer creates separate crawlable product pages using an approved inventory snapshot. See the [search visibility guide](SEARCH-VISIBILITY.md) for release, verification, local listings and custom-domain steps.
