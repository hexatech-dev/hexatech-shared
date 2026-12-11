# Microsoft Clarity guideline

How every Hexatech product (sportik, jalkhata, credbox, janmat,
hexatech-website) integrates [Microsoft Clarity](https://clarity.microsoft.com)
for session recordings and heatmaps. The code lives in
`@hexatech-dev/shared/clarity` (since **v0.7.0**). This document covers the
rules around it. Follow it so recordings stay comparable across products
and no personal data leaks.

## 1. What Clarity is for

- **Use it for:** finding UX friction (rage clicks, dead clicks, confusing
  flows), reproducing a user-reported bug from its recording, and heatmaps of
  key screens.
- **Not for:** product metrics, funnels, revenue or KPIs, which come from our
  own DB. Not for error monitoring either. Never use it as a source of truth
  for anything.

## 2. One Clarity project per surface

| Surface | Clarity project name | Example |
| --- | --- | --- |
| App (Vite SPA, browser **and** Capacitor Android) | `<product>-app` | `sportik-app` |
| Marketing site (Next.js `web/`) | `<product>-web` | `sportik-web` |

- The browser app and the Android app share **one** project. Tell them apart
  with the `platform` tag (section 5). Don't create a third project.
- In each project, under **Settings → Masking**, set the mode to **Strict**
  (section 7) before the first production deploy.
- Project settings live in the shared Hexatech Microsoft account. Record the
  project ids in the product's own `docs/analytics.md`, not here.

## 3. Environment variables

| Framework | Variable | Where it's set |
| --- | --- | --- |
| Vite SPA | `VITE_CLARITY_PROJECT_ID` | `.env.production` only (also feeds the Android release build) |
| Next.js | `NEXT_PUBLIC_CLARITY_PROJECT_ID` | Vercel project env, **Production** environment only |

- Unset or empty means Clarity is off. Never hard-code a fallback id: dev,
  preview and local builds must not record.
- Document the variable in the product's `.env.example` (commented out).
- The project id is not a secret: it ships in the page. Keeping it out of dev
  is about clean data, not security.

## 4. Where to initialise

Call `initClarity` exactly **once per page load**, as early as possible. The
call itself is cheap: it only adds an async `<script>`. Re-calling it does
nothing, so double-mounting in React StrictMode is harmless.

**Vite SPA:** add one local glue file (e.g.
`client/src/shared/analytics/clarity.ts`). It should be the only place that
imports `@hexatech-dev/shared/clarity`, apart from feature code using
`claritySetTag`/`clarityEvent`. Call it from `main.tsx` before rendering:

```ts
import { Capacitor } from "@capacitor/core";
import { clarityIdentify, initClarity } from "@hexatech-dev/shared/clarity";

let currentUserId: string | null = null;

interface RouterLike {
  subscribe(listener: (state: { location: { key: string } }) => void): unknown;
}

export function startClarity({ router }: { router: RouterLike }) {
  const started = initClarity({
    projectId: import.meta.env.VITE_CLARITY_PROJECT_ID,
    enabled: import.meta.env.PROD,
    tags: { app: "<product>", platform: Capacitor.getPlatform(), env: import.meta.env.MODE },
  });
  if (!started) return;
  // React Router's subscribe fires on every state change; re-identify per navigation only.
  let lastKey: string | undefined;
  router.subscribe(({ location }) => {
    if (location.key === lastKey) return;
    lastKey = location.key;
    if (currentUserId) clarityIdentify(currentUserId);
  });
}

export function setClarityUser(userId: string | null) {
  currentUserId = userId;
  if (userId) clarityIdentify(userId);
}
```

Call `setClarityUser(user?.id ?? null)` from the auth provider whenever the
Supabase user changes.

If the app uses `<BrowserRouter>` instead of a data router
(`createBrowserRouter`), there is no `router.subscribe`. Mount a small
render-nothing component inside the router instead. It reads `useLocation().key`
and the auth user, and calls the same identify logic in `useEffect`s.
jalkhata's `client/src/app/components/analytics-sync.tsx` is the reference.

**Next.js marketing site:** add a `"use client"` component that renders
nothing, and mount it in the root `app/layout.tsx` next to any other
analytics:

```tsx
"use client";
import { initClarity } from "@hexatech-dev/shared/clarity";
import { useEffect } from "react";

export function ClarityInit() {
  useEffect(() => {
    initClarity({
      projectId: process.env.NEXT_PUBLIC_CLARITY_PROJECT_ID,
      tags: { app: "<product>-web", platform: "web" },
    });
  }, []);
  return null;
}
```

**Capacitor Android:** needs nothing extra. The web tag runs inside the
WebView, the page origin is `https://localhost`, and no plugin or manifest
change is needed. Offline launches simply don't record.

Don't use the raw Clarity snippet, `next/script` with an inline snippet, or
the `@microsoft/clarity` npm package. Going through the shared module keeps
the guards and the identify policy in one place.

## 5. Tags

Tags are how sessions get filtered. Use these standard keys in every product:

| Key | Value | Set where |
| --- | --- | --- |
| `app` | `<product>` (SPA) / `<product>-web` (marketing) | at init |
| `platform` | `web` / `android` (`Capacitor.getPlatform()`) | at init |
| `env` | build mode, e.g. `production` | at init (SPA) |
| `app_version` | native app version (`App.getInfo().version`) | native bootstrap |

Domain tags are added by the product, in snake_case, and must never contain
personal data. For example, sportik sets `tournament=<public code>` in the
tournament workspace. Use public, non-personal identifiers only: a
tournament's public code is fine, a player's name or phone number is not.

## 6. Identifying users

- Call `clarityIdentify(user.id)` with the **Supabase user id only**. Clarity
  hashes it client-side. This lets us pull up one user's sessions when they
  report a bug.
- **Never** send email, name, phone or any other personal data, whether as an
  id, a tag or an event. The shared wrapper deliberately has no
  "friendly name" parameter. Don't work around it by calling
  `window.clarity` directly.
- In SPAs, re-identify on route changes (the `router.subscribe` above) as
  well as on auth changes, so every page view carries the id.
- Marketing sites have no auth, so they don't identify.
- On sign-out, just stop identifying. Clarity has no "un-identify". New
  sessions start anonymous.

## 7. Masking

- Use the **Strict** dashboard mode by default. All text and inputs are
  masked, and only layout and interactions are recorded.
- You may unmask specific *public, non-personal* content with
  `data-clarity-unmask="true"`, for example a public scoreboard or a
  marketing page headline. Never unmask any area that can show user-entered
  or personal data.
- If a project is ever relaxed to **Balanced**, first audit the app and add
  `data-clarity-mask="true"` to every element that renders personal data:
  phone numbers, emails, addresses, payment amounts tied to a person,
  profile details. Write the audit up in the product's `docs/analytics.md`.

## 8. Custom events

- Use `clarityEvent("<domain>_<action>")` in snake_case, e.g.
  `auction_started`, `match_scored`.
- Add events sparingly, only when they help filter recordings. Clarity is not
  our event analytics.
- Use `clarityUpgrade(reason)` to make sure a session is kept (Clarity
  samples heavy traffic). Use it rarely, e.g. right after a user opens a
  "report a problem" flow.

## 9. Consent

- Today we send no consent signal. Our traffic is India-focused, and the
  privacy policy discloses Clarity (section 10).
- Microsoft requires a consent signal for visitors from the EEA, UK and
  Switzerland. If that traffic matters, or any product adds a cookie banner:
  1. Call `clarityConsent({ analytics: true })` once the user accepts, or
     `clarityConsent({ analytics: false })` if they decline.
  2. Build a shared banner component in `hexatech-ui` rather than one per
     product.

## 10. Privacy policy

Every product whose site or app runs Clarity must update its privacy page in
the same change. Bump the "last updated" date and add text along these lines
(adapt the product name):

> **Analytics and session recording.** We use Microsoft Clarity to
> understand how people use <Product> on our website and in our app. Clarity
> records interactions such as clicks, taps, scrolling and page navigation,
> and produces heatmaps and session replays. Text and form inputs are masked
> before anything leaves your device, and we never send your name, email or
> phone number to Clarity. Clarity sets cookies to recognise returning
> visits. Data is processed by Microsoft. See the
> [Microsoft Privacy Statement](https://www.microsoft.com/privacy/privacystatement).

## 11. Android: Play Console Data Safety

Before the first release that includes Clarity, update the product's Data
Safety form:

- **Data collected:** App activity → *App interactions*; Device or other IDs.
- **Purpose:** Analytics.
- **Processing:** by Microsoft as a service provider. Data is encrypted in
  transit. Users can't opt out in-app (unless a consent control is added).

Also list Clarity in the product's own Play Store launch checklist.

## 12. Content Security Policy

No Hexatech product sets a CSP today. If one is added, allow
`https://*.clarity.ms` in `script-src`, `connect-src` and `img-src`, or
Clarity silently stops recording.

## 13. Verification checklist (per product)

- `npm run check` and the product's build both pass, with and without the
  env var set.
- **Production web:** the DevTools Network tab shows `clarity.ms/tag/<id>`,
  then `collect` requests.
- **Dev server / preview deploy:** no `clarity.ms` requests at all.
- **Clarity dashboard:** recordings can take a while to appear (up to
  roughly two hours). Check that:
  - sessions filter by `app`, `platform=web` and `platform=android`;
  - your own Supabase user id finds your session under the *Custom ID*
    filter;
  - text and inputs show as masked in the replay.
- **Android release build:** a session appears tagged `platform=android`
  with `app_version`, and the app behaves normally when offline.
- **Privacy page:** shows the Clarity section with the new date.

## 14. Adoption checklist for a new product

1. Create the `<product>-app` / `<product>-web` Clarity projects and set
   masking to Strict.
2. Bump `@hexatech-dev/shared` to `>= v0.7.0` in each `package.json` that
   needs it. Read the release notes and `git log` of the modules you already
   use between the old and new tag. Update this repo's README consumer
   matrix.
3. Add the env var (section 3) to `.env.example`, the env/config module and
   the real production env.
4. Wire init, identify and tags (sections 4–6).
5. Update the privacy page (section 10) and, for Android, Data Safety
   (section 11).
6. Write the product's `docs/analytics.md`: project ids, env locations,
   where things are wired, domain tags in use, any unmasked areas. Add a
   pointer to it in the product's `CLAUDE.md`.
7. Run the verification checklist (section 13).

### Adopters

| Product | Pins | App wiring | Web wiring | Notes |
| --- | --- | --- | --- | --- |
| sportik | root + `web/` on v0.7.0 | data router → `startClarity({ router })` | `web/components/analytics/ClarityInit.tsx` | `tournament` tag |
| jalkhata | root + `web/` on v0.7.0 | `<BrowserRouter>` → `app/components/analytics-sync.tsx` | `web/components/analytics-init.tsx` | `role` tag; Strict masking is mandatory (customer PII on most screens) |

Each adopter documents its own wiring in its `docs/analytics.md`.
