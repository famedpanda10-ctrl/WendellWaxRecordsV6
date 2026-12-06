# Search visibility and local listings

## Before requesting indexing

- Review the published homepage, visit page, title and social image. Confirm the address, suite or upstairs directions, phone, regular and holiday hours, and official profiles with the owner. The site currently says upstairs at 3 N Main Street, Wendell, NC 27591, and displays 984-256-2880. Reconcile the Chamber’s Suite A wording before changing public details. Keep approximate hours and unverified coordinates out of structured data.
- The GitHub Pages project URL is `https://famedpanda10-ctrl.github.io/WendellWaxRecordsV6/`. GitHub Pages publishes from `main`. Release only after approval.
- Check the homepage, visit page, and After Party with Google’s [Rich Results Test](https://search.google.com/test/rich-results) and [Schema Markup Validator](https://validator.schema.org/). Use the code input for changes awaiting release. The Schema validator checks vocabulary, and Google’s tool checks rich-result eligibility. A valid result does not guarantee a search feature.
- Test link previews by sharing the published URL with a private recipient or using the platform’s debugger. The site includes a 1200 × 630 JPEG based on its existing logo. Platforms cache previews and choose whether to display the supplied image.

## Google Search Console

1. Sign in to [Search Console](https://search.google.com/search-console/). Choose **Add property → URL prefix** and enter `https://famedpanda10-ctrl.github.io/WendellWaxRecordsV6/` including the final slash. For a future custom domain that the owner controls, a Domain property can be verified using Google’s DNS TXT record.
2. In the project’s URL-prefix property, choose **HTML tag** and copy the value of the `content` attribute. Add it as `google_verification` in [site-seo.json](site-seo.json), run `python tools/build_seo.py`, test, and release the resulting homepage through the normal reviewed process. Leave the genuine tag in place for re-verification. In Search Console, select **Verify** after the homepage goes live.
3. Open **Sitemaps**, enter `sitemap.xml`, and select **Submit**. Confirm that Google reports it could read the sitemap. Indexing is a separate status. The project-path `robots.txt` is only a reference for this deployment because crawlers ask for the hostname-root file. Private pages and the generic product shell use HTML `noindex`; private data still requires authentication and permissions.
4. Open **URL Inspection**, paste the canonical homepage URL, and select **Test live URL**. Check that crawling is allowed, rendering works, and the declared canonical matches. Select **Request indexing** for the homepage and priority pages after verifying them. Repeat only after a meaningful update or crawl fix.
5. Use **Indexing → Pages** for exclusions, duplicates, soft 404s and crawl errors. Use **Performance → Search results** for impressions, clicks, queries, and landing pages. Check **Experience → Core Web Vitals** when enough real-user data is available. Review structured-data issues in any enhancement reports Search Console shows. Search Console is the source of truth for observed indexing and search performance.

## Google Business Profile

1. At [Google Business Profile](https://www.google.com/business/), search for the existing Wendell Wax Records listing. Claim or request access to it if it already exists. Use the owner’s business account and complete the verification method Google offers.
2. Use the real storefront name. Select **Record store** if Google offers it for the location. Confirm the full address, storefront access directions, phone, website and regular and special hours with the owner. Update the website, Chamber listing, and other directories to match those confirmed facts.
3. Upload current, owner-approved photos of the storefront entrance, signage, and interior. Write a factual description of the shop, including its vinyl records, CDs, cassette tapes and audio gear. Mention Wendell accurately and avoid adding keywords to the business name.
4. Invite honest customer feedback, reply professionally, and avoid incentives or fake reviews. Check profile details when seasonal hours, phone, address, or the website domain changes.

## Owner metadata workflow

In **Store Manager → Website content → Search and social preview metadata**, select a page, enter changes, and download the JSON. A custom image needs its actual dimensions, an HTTPS URL and a description. For a square record cover use the actual dimensions. The 1200 × 630 storefront image remains the fallback for public pages.

The site maintainer merges the exported page object into repository-root `seo-overrides.json` and runs the commands below. An empty page object restores the defaults for that page. Preserve the other existing page entries. Review the generated HTML before approving a release. Contact details, hours and social links can also be edited in the existing **Website content** editor. Coordinate any lasting changes with the static page and Store markup so crawlers and visitors see consistent details. The runtime editor can publish content to the page when the database is later connected. Exported metadata reaches crawlers through generated HTML in a reviewed release.

```powershell
python tools/build_seo.py
python tools/build_seo.py --check
python tests/check_seo.py
python tests/check_site.py
```

## Future catalog and events

The existing `product.html?id=…` route stays crawlable enough to read its HTML `noindex` and stays out of the sitemap. The offline renderer supports a reviewed JSON array of public listings once verified inventory is available. It produces linked, indexable `records/<UUID>.html` pages with visible title, artist, description, format, condition, artwork and listed price. Only explicitly published online or in-store listings are eligible. A verified online listing with a supplied price has Product and Offer markup. An in-store listing has Product markup and store-only wording. Only include photos approved for search display.

Each row needs `id`, `published` (boolean), `availability` (`online` or `in_store` for included rows), `title`, `artist`, `description`, `format`, `condition`, `image` (HTTPS URL), `image_alt`, `image_width`, `image_height`, and optional `price` (USD decimal string). Export only public data. Derive availability from current stock minus reservations, honor the online availability flag, and exclude removed, unavailable, and incomplete records. Release a snapshot only once the owner has a way to refresh it when inventory or prices change. Regenerate from a clean static copy so removed pages and sitemap entries disappear. There is no live exporter or publication schedule while services are disconnected.

Run a trial catalog build in a fresh static copy of the repository with its assets and CSS. Keep the approved snapshot outside the checkout.

```powershell
python tools/build_seo.py --catalog "$env:TEMP\wwr-reviewed-inventory.json" --output "$env:TEMP\wwr-clean-preview"
```

The current After Party page already has a real scheduled event. Review the visible copy and event markup together when details change. For additional events, publish a dedicated HTML page with owner-confirmed details, register the page in `site-seo.json`, and add an entry under `events` with its name, start time, description, and approved local image. Include the real local time with timezone and the venue. The draft editor’s featured event panel alone does not create an indexable event page.

## Future custom domain

1. After the owner approves the domain, verify ownership and configure it in GitHub Pages following GitHub’s DNS and HTTPS instructions. Keep the project site available during verification.
2. Set the final HTTPS base with its trailing slash in `site-seo.json`, regenerate the HTML and sitemap, and verify all canonical URLs, previews and project-relative links. For a root custom domain, serve the generated `robots.txt` from that root.
3. Authentication returns resolve from the current site location. When authentication is activated, update Supabase’s Authentication Site URL and allowed account/recovery redirects. When checkout is separately activated, set the Edge Function’s trusted `SITE_URL` to the same canonical base and review `ALLOWED_ORIGINS`. Check existing links, redirects and approved third-party destinations before retiring the old property.
4. Verify the new property in Search Console, submit the new sitemap, update the Business Profile website and directory links, and monitor crawl errors and canonical selection on both properties.
