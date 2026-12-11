# @hexatech-dev/shared

Shared helpers for Hexatech products (credbox, jalkhata, janmat, sportik,
hexatech-website) — server-side (Node) and browser-side. This repo is public
and consumed as a plain git dependency — no package registry, no token,
anywhere (local installs or Vercel builds).

**Runtime split**: `./db`, `./auth`, `./storage-apk`, `./publish-android` are
Node-only (they import `ws`/`jose`/`express`/`fs`/`child_process`).
`./auth-client`, `./storage-upload` are browser-safe (only
`@supabase/supabase-js`) — never add a Node-only import to these two.
`./email`/`./contact` are Node-only (`resend`). `./whatsapp` has no Node-only
imports but is **server-only** because it carries a shared API key. `./geo`
is browser-safe with no dependencies at all (`fetch` + `navigator`), and so
is `./clarity` (guarded `window`/`document`).

## Modules

- **`@hexatech-dev/shared/db`** — `createDb({ databaseUrl, schema })`. Picks
  the Neon WebSocket driver when `databaseUrl` is a `neon.tech` host,
  otherwise plain `node-postgres` — the same connection string works against
  production Neon and local Postgres with no code change.
- **`@hexatech-dev/shared/auth`** — `createSupabaseAdmin`,
  `resolveUserFromAccessToken` (verifies a Supabase access token locally via
  JWKS, no per-request round-trip to Supabase's Auth API),
  `createBearerVerifyMiddleware` (ready-made Express middleware), plus
  `createUserByEmail`/`updateUserPasswordById` admin helpers. All Hexatech
  products share one Supabase project for auth, so every consumer passes the
  same `SUPABASE_URL`.
- **`@hexatech-dev/shared/auth-client`** — `createAppSupabaseClient` (the
  browser-side Supabase client every product previously hand-rolled),
  `signInWithOAuth` (Google sign-in, with an optional system-browser flow for
  native — the seam for swapping auth methods later without touching every
  consumer), `sanitizeReturnTo`/`oauthRedirectUrl` (open-redirect-safe
  post-login routing).
- **`@hexatech-dev/shared/email`** — `createEmailClient({ apiKey })`, a thin
  Resend wrapper with safe-fail semantics (`send` never throws), plus
  `HEXATECH_SEND_DOMAIN`/`buildFromAddress` — every product must send from
  the shared `hexatech.dev` domain (Resend's free tier only verifies one
  domain). Validation, templating, and recipient routing stay app-specific.
- **`@hexatech-dev/shared/whatsapp`** — `createWhatsAppClient({ baseUrl,
  apiKey, app })` → `sendTemplate({ to, templateName, languageCode?,
  bodyParams?, components? })`. Sends a pre-approved WhatsApp template
  through hexatech-platform's `POST /api/messaging/whatsapp/send`, using the
  shared Hexatech WhatsApp Business account. It is safe-fail like `./email`:
  it never throws, and resolves to `{ ok: true, messageId }` or
  `{ ok: false, error, status, retryable }`, where `retryable` is true for a
  platform 503 or a network failure. `apiKey` is the platform's shared
  `MESSAGING_API_KEY`. See hexatech-platform's CLAUDE.md for the HTTP
  contract, which non-shared consumers can call with plain `fetch`.
- **`@hexatech-dev/shared/contact`** — `sendContactMessage`, the shared
  "contact us" form handler (honeypot spam guard + Resend send) used by every
  marketing site's contact Server Action.
- **`@hexatech-dev/shared/storage-apk`** — `uploadApkRelease`,
  `resolveLatestApkDownloadUrl` — self-hosted Android APK release
  distribution via a Supabase Storage bucket (credbox and jalkhata's
  previously-duplicated upload script + download-redirect route pattern).
- **`@hexatech-dev/shared/publish-android`** — `publishAndroidRelease`, the
  shared build+upload step behind every product's `release:android` script:
  reads `versionName`/`versionCode` from `android/app/build.gradle`, runs
  `./gradlew assembleRelease` (requires `android/keystore.properties`), then
  calls `uploadApkRelease` above. Each consumer's own
  `server/scripts/publish-android.ts` is a thin wrapper passing its own
  `bucket`/`fileNamePrefix`/`productLabel`/`androidDir`/`admin` — generalized
  from sportik's `scripts/publish-android.ts`, the most complete of the three
  near-identical scripts this replaced.
- **`@hexatech-dev/shared/storage-upload`** — `uploadPublicImage`, a
  direct-from-browser Supabase Storage upload (e.g. user avatars/logos),
  generalized from sportik's implementation.
- **`@hexatech-dev/shared/geo`** — `searchPlaces` / `reverseGeocode`
  (OpenStreetMap Nominatim from the browser, returning
  `PlaceResult { point, displayName, shortName }`; an `endpoint` option lets a
  proxy replace the public instance later), `getCurrentPosition`
  (`navigator.geolocation` with a typed `GeoError` code: `unsupported` /
  `denied` / `unavailable` / `timeout` — works in Capacitor Android's WebView
  once `ACCESS_*_LOCATION` is in the manifest), plus pure helpers
  `isValidGeoPoint`, `buildPlaceShortName`, `buildMapsUrl` (Google Maps
  search link) and `DEFAULT_MAP_CENTER_INDIA`. Framework-free: React Query
  hooks and the map UI (Leaflet) stay in each product. Generalized from
  sportik's tournament location picker.
- **`@hexatech-dev/shared/clarity`** — Microsoft Clarity (session
  recordings + heatmaps): `initClarity({ projectId, enabled?, tags? })`
  installs the official queue stub and injects the `clarity.ms` tag once
  (idempotent, SSR-safe, off when the id is missing/invalid or `enabled` is
  false), plus `clarityIdentify` (opaque user id only — no friendly-name
  parameter, by policy), `claritySetTag`, `clarityEvent`, `clarityUpgrade`,
  `clarityConsent` (Consent API v2) and `isClarityActive`. Every command is a
  no-op until init succeeds, so call sites need no guards. Framework-free:
  where to init and when to re-identify stays in each product. **Read
  [`docs/clarity.md`](docs/clarity.md) before integrating** — it is the
  cross-product guideline (project-per-surface, env vars, standard tags,
  identify/masking/consent policy, privacy text, Play Data Safety, adoption
  checklist). Adopted by sportik and jalkhata.
- **`@hexatech-dev/shared/ga`** — Google Analytics 4: `initGa({ measurementId,
  enabled?, config?, userProperties? })` installs the `gtag` queue stub and
  injects gtag.js once (idempotent, SSR-safe, off when the `G-…` id is
  missing/invalid or `enabled` is false). Privacy defaults are fixed, not
  optional: `send_page_view` is off (products send page views with
  `gaPageView`, using route templates), Google signals and ad personalisation
  are off, and there is no User-ID. Plus `gaEvent` (snake_case names),
  `gaSetUserProperties` and `isGaActive`. Framework-free. **Read
  [`docs/ga4.md`](docs/ga4.md) before integrating.**
- **`@hexatech-dev/shared/logger`** — `createLogger` (console-backed,
  `timestamp [source] message` shape, env-gated debug verbosity via
  `DEBUG_API`) and `createRequestLogger` (Express middleware — one debug
  line per `/api` request, one on response finish, 5xx logs at warn level).
  Generalized from sportik's `server/lib/logger.ts` +
  `server/middleware/requestLogger.ts`. Deliberately never logs request/
  response bodies — credbox/jalkhata/janmat's pre-existing hand-rolled
  middleware did, which risks leaking PII into logs.

## Installing

Each product depends on a specific tag, not a floating branch:

```json
"@hexatech-dev/shared": "github:hexatech-dev/hexatech-shared#v0.1.0"
```

`npm install` clones the tagged commit, runs this package's own `prepare`
script (`npm run build`) to produce `dist/`, and uses that — no registry
involved, so this works identically on a laptop and on Vercel.

## Versioning

Bump deliberately and tag a release when consumers need the change:

```bash
npm version <patch|minor|major>
git push --follow-tags
```

Then update the `#v<version>` tag in each consumer's `package.json`
dependency and reinstall — there's no auto-update; every product pins an
exact tag.

## Local development against this package

For iterating without cutting a real tag yet, use `npm link`:

```bash
npm run build   # in hexatech-shared
npm link        # in hexatech-shared
npm link @hexatech-dev/shared   # in the consumer repo
```

## Consumer version matrix

There's no registry and no CI, so nothing catches version drift automatically.
This table is the source of truth for who's on what — **update it in the same
change** whenever you bump a tag in any consumer's `package.json`. Check
current drift at any time with `scripts/check-consumer-pins.sh`.

| Consumer | `@hexatech-dev/shared` | `@hexatech-dev/ui` |
| --- | --- | --- |
| credbox-monorepo | v0.5.3 | v0.5.2 |
| jalkhata-monorepo (root) | v0.7.0 | v0.6.1 |
| jalkhata-monorepo/web | v0.7.0 | — |
| janmat-monorepo | v0.5.3 | v0.6.1 |
| sportik-monorepo (root) | v0.7.0 | v0.7.0 |
| sportik-monorepo/server | v0.6.0 | — |
| sportik-monorepo/web | v0.7.0 | — |
| hexatech-website | v0.3.2 | — |

When bumping a tag: land it in a test-user repo (janmat, jalkhata) first,
promote to credbox/sportik only after it's been consumed successfully
elsewhere.
