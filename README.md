# Wendell Wax Records V6
New mirrored frontend, with V4 commerce scripts and Supabase functions. Serve via a local HTTP server (VS Code Live Server or `python -m http.server 8000`). Open index.html.

Existing browser-safe Supabase configuration is in supabase-config.js. Review SUPABASE-SETUP.md and BACKEND-SETUP.md before applying any SQL to the existing database; do not reset it. Update SITE_URL and allowed origin for the new deployment. Configure Stripe secrets only in Supabase. Test checkout and webhooks in Stripe test mode before accepting payments. Fourthwall uses the existing hosted shop link from V4, not a catalog API; see FOURTHWALL-SETUP.md. No live payment or deployment tests performed. Verify shipping, tax, inventory reservation and webhook behavior before launch.
