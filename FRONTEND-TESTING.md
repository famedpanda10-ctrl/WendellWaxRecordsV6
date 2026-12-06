# Frontend verification

The browser suite starts its own static server, blocks external HTTPS requests and supplies product data only inside test pages. No fixture data ships in the storefront and the suite needs no credentials.

From VS Code's PowerShell terminal:

```powershell
python -m pip install playwright==1.62.0
python -m playwright install chromium
npm install --prefix "$env:TEMP/wwr-browser" --no-audit --no-fund --save-exact axe-core@4.10.3
$env:WWR_AXE_PATH = "$env:TEMP/wwr-browser/node_modules/axe-core/axe.min.js"
python tests/browser_storefront.py
python tests/check_site.py
node --test tests/*.test.mjs
```

The route matrix covers 320, 375, 390, 768, 1024, 1280, 1440 and 1920 px. Axe covers the WCAG 2.2 AA rules supported by the tool. It is one part of accessibility verification. Retest with real devices, zoom, assistive technology and human review before claiming compliance.

Recent records stay in the current browser. Wishlist tracking requires sign-in; verified imports remove earlier browser saves after the database confirms them. The listening room plays a file the visitor selects locally. It saves the last position for that file and restores it when the visitor selects it again. It does not upload audio or resume playback automatically.

The existing storefront fonts are served locally as Latin WOFF2 files. Fontsource licenses are in `assets/fonts`. The responsive homepage assets and gallery thumbnails are WebP derivatives of the existing artwork. The artwork dialog opens the original where a thumbnail is used.

## Local mobile Lighthouse comparison

Lighthouse 12.8.2, headless Chromium, default mobile throttling, one run per build on a local static server. Baseline was the merged placeholder release (aad13e2). Scores are laboratory measurements.

| Metric | Baseline | Frontend branch |
| --- | ---: | ---: |
| Performance | 78 | 88 |
| Accessibility | 95 | 100 |
| SEO | 100 | 100 |
| Largest Contentful Paint | 5.5 s | 3.4 s |
| Cumulative Layout Shift | 0 | 0 |
| Homepage transfer size | 1,598 KiB | 463 KiB |

The performance score and LCP still miss the targets of 95 and 2.5 s. No field INP measurement was collected. Production hosting and device performance require separate measurement.

Online checkout remains disabled. These checks do not connect to Supabase, Stripe, Fourthwall, Printify or hosted authentication.

## Wishlist refinement check

Local mobile Lighthouse 12.8.2 against the homepage, with the same headless Chromium and default throttling for each run. The baseline was main at `66dd2d2`.

| Metric | Baseline | Refinement |
| --- | ---: | ---: |
| Performance | 87 | 87 |
| Accessibility | 100 | 100 |
| Best Practices | 100 | 100 |
| SEO | 100 | 100 |
| Largest Contentful Paint | 3.5 s | 3.5 s |
| Layout shift | 0 | 0 |
| Transferred | 468 KiB | 469 KiB |

No field INP was collected. Hosted authentication, scheduling and external integrations require separate verification.

## Homepage performance and owner content

Lighthouse 12.8.2 ran against the homepage on a local static server with headless Chromium and default mobile throttling. Baseline was `80ad715`. Lighthouse identified the hero photograph as the LCP element. The trace showed late image discovery and a longer element-render delay. The revised page preloads the responsive hero, reduces font payloads, consolidates homepage CSS, and loads smaller editorial images. An AVIF trial transferred fewer bytes but produced slower LCP in both runs, so the hero uses WebP.

| Measurement | Baseline 1 | Baseline 2 | Revised 1 | Revised 2 |
|---|---:|---:|---:|---:|
| Performance | 86 | 87 | 96 | 95 |
| Accessibility | 100 | 100 | 100 | 100 |
| Best Practices | 100 | 100 | 100 | 100 |
| SEO | 100 | 100 | 100 | 100 |
| Largest Contentful Paint | 3.6 s | 3.5 s | 2.6 s | 2.7 s |
| Cumulative Layout Shift | 0 | 0 | 0 | 0 |
| Total Blocking Time | 0 ms | 0 ms | 0 ms | 0 ms |
| Transfer | 469 KiB | 469 KiB | 371 KiB | 371 KiB |

These measurements are laboratory results for the homepage. The mobile performance score meets the target in both runs. LCP remains 0.1–0.2 seconds above the target. Field INP and live service latency require real traffic or a connected test deployment.

Browser fixtures cover public content rendering, unsafe URL rejection, static fallback and notification history paging. PGlite exercises owner permissions and draft isolation, plus a wishlist page query after inserting 2,000 unrelated inventory listings. That query completed in about 204 ms in one local run. Real inventory distribution, worker throughput, and concurrent usage require measurement in an isolated Supabase project before enabling a scheduler.

## Search visibility comparison

Two alternating Lighthouse 12.8.2 mobile runs per version against the same local static server, with default simulated mobile throttling and headless Chromium. The baseline was `33c4cb6`. Reports identified the homepage hero as LCP and showed a longer render delay than image transfer. The revised homepage prioritizes the hero and starts the local fonts earlier. A trial that only moved up the hero request scored 93–94 with 2.9 s LCP, so it was superseded by the font preload change.

| Metric | Baseline 1 | Baseline 2 | Revised 1 | Revised 2 |
|---|---:|---:|---:|---:|
| Performance | 94 | 95 | 96 | 96 |
| LCP | 2.8 s | 2.7 s | 2.7 s | 2.7 s |
| Accessibility / Best Practices / SEO | 100 / 100 / 100 | 100 / 100 / 100 | 100 / 100 / 100 | 100 / 100 / 100 |
| CLS | 0 | 0 | 0 | 0 |
| Total Blocking Time | 0 ms | 0 ms | 0 ms | 0 ms |
| Transfer | 371 KiB | 371 KiB | 372 KiB | 372 KiB |

The revised builds pass the 95 performance target and remain 0.2 seconds above the LCP goal in this comparison. These results describe technical lab audits, independently of actual Google indexing, field performance, or search ranking.

The storefront workflow also checks generated metadata and sitemap consistency, private routes, structured-data fields, social image references, and the offline catalog using temporary synthetic fixtures. Playwright verifies that a populated live-detail fixture retains `noindex` and that the owner metadata editor downloads the selected page’s fields.
