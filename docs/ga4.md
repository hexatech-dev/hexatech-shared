# Google Analytics 4 (`@hexatech-dev/shared/ga`)

GA4 answers funnel questions Clarity can't (visits → signup → activation).
Clarity stays responsible for session replay and heatmaps.

## Rules the module enforces

- `send_page_view` is always `false`. The product sends page views itself with
  `gaPageView`, using a route template as `page_location` and a fixed
  `page_title`. Never send `document.title` or a raw URL when routes carry ids
  or search text.
- Google signals and ad personalisation are always off.
- No `user_id`. Never link GA to an account; keep attribution in first-party
  systems.
- Every call is a no-op until `initGa` succeeded (production build with a
  valid `G-…` id), so call sites need no guards.

## API

`initGa({ measurementId, enabled, config, userProperties })`, `gaPageView`,
`gaEvent(name, params)` (snake_case names only), `gaSetUserProperties`,
`isGaActive`, `isValidGaMeasurementId`, `buildGaScriptUrl`.

Wrap `gaEvent` in a typed per-product helper whose event names and parameter
values are fixed unions, so no private value can be passed in.

## GA Admin checklist (per stream)

- Enhanced measurement: turn off *page changes based on browser history
  events*, *site search*, *outbound clicks*, *form interactions*, *file
  downloads*.
- Google signals off. Data retention 14 months.
- Cross-domain: list every domain under *Configure your domains*, and add them
  to *List unwanted referrals*. A redirect between the domains must keep the
  query string, or `_gl` is lost.
- Register custom dimensions for any user property or event parameter you
  want in reports.

## Privacy text and Data Safety

Add Google Analytics next to Clarity in the privacy policy (aggregate usage,
cookies, processed by Google, no name/phone/email) and in Play Console Data
Safety (App activity, Device or other IDs; purpose Analytics).

## CSP

If a CSP is added, allow `https://*.googletagmanager.com` (script-src,
connect-src, img-src) and `https://*.google-analytics.com` (connect-src,
img-src).
