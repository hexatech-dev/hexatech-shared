/**
 * Google Analytics 4 for Hexatech front-ends.
 *
 * Browser-safe with no imports and no peer dependencies, same shape as
 * `./clarity`: it installs the standard `dataLayer` / `gtag` queue stub and
 * injects `https://www.googletagmanager.com/gtag/js?id=<id>` once. Every
 * function is safe to call during SSR / in Node (it just does nothing), and
 * every command is a no-op until `initGa` has succeeded, so call sites never
 * need their own "is analytics on?" guards and dev builds (no id, or
 * `enabled: false`) never touch `window.gtag` at all.
 *
 * Privacy defaults that products cannot switch off here:
 * - `send_page_view` is always `false`: the product sends its own page views
 *   through `gaPageView`, with route templates instead of raw URLs.
 * - Google signals and ad personalisation are always off.
 * - There is deliberately no `user_id` / `setUserId`: never link GA to an
 *   account. Keep attribution to accounts in first-party systems.
 *
 * See `docs/ga4.md` for the full integration guideline.
 */

const MEASUREMENT_ID_PATTERN = /^G-[A-Z0-9]{6,20}$/;
const EVENT_NAME_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;
const SCRIPT_ELEMENT_ID = "hexatech-ga-tag";

/** GA4 measurement ids look like `G-ABCDE12345`. */
export function isValidGaMeasurementId(id: unknown): id is string {
  return typeof id === "string" && MEASUREMENT_ID_PATTERN.test(id.trim());
}

/** The gtag.js URL for a measurement id (throws on an invalid id). */
export function buildGaScriptUrl(measurementId: string): string {
  if (!isValidGaMeasurementId(measurementId)) {
    throw new Error(
      `Invalid GA4 measurement id: ${JSON.stringify(measurementId)}`,
    );
  }
  return `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId.trim())}`;
}

export type GaParamValue = string | number | boolean;
export type GaParams = Record<string, GaParamValue | null | undefined>;

export interface GaInitOptions {
  /** GA4 measurement id (`G-…`). Empty/undefined/invalid → GA stays off. */
  measurementId: string | null | undefined;
  /** Extra kill switch, e.g. `import.meta.env.PROD`. Defaults to `true`. */
  enabled?: boolean;
  /** Extra `gtag('config')` fields. The privacy defaults above always win. */
  config?: GaParams;
  /** User properties applied right after init. */
  userProperties?: GaParams;
}

type GaWindow = Window & {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
};

let active = false;

function gtag(...args: unknown[]): void {
  if (!active || typeof window === "undefined") return;
  const fn = (window as GaWindow).gtag;
  if (typeof fn === "function") fn(...args);
}

function clean(params: GaParams | undefined): Record<string, GaParamValue> {
  const out: Record<string, GaParamValue> = {};
  if (!params) return out;
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined) continue;
    if (typeof value === "string" && value.trim() === "") continue;
    out[key] = value;
  }
  return out;
}

/**
 * Install GA4 once. Returns `true` when GA is (now or already) active,
 * `false` when it was skipped (disabled, invalid id, or no DOM). Calling it
 * again after a successful init is a no-op that returns `true`.
 */
export function initGa(options: GaInitOptions): boolean {
  if (active) return true;
  const { measurementId, enabled = true, config, userProperties } = options;
  if (!enabled || !isValidGaMeasurementId(measurementId)) return false;
  if (typeof window === "undefined" || typeof document === "undefined")
    return false;

  const w = window as GaWindow;
  w.dataLayer = w.dataLayer || [];
  if (typeof w.gtag !== "function") {
    // The official gtag stub: gtag.js replays the raw `arguments` objects.
    w.gtag = function gtagStub() {
      // biome-ignore lint/complexity/noArguments: gtag.js replays the raw `arguments` objects.
      w.dataLayer?.push(arguments);
    };
  }

  if (!document.getElementById(SCRIPT_ELEMENT_ID)) {
    const script = document.createElement("script");
    script.id = SCRIPT_ELEMENT_ID;
    script.async = true;
    script.src = buildGaScriptUrl(measurementId);
    (document.head ?? document.documentElement).appendChild(script);
  }

  active = true;

  w.gtag("js", new Date());
  w.gtag("config", measurementId.trim(), {
    ...clean(config),
    send_page_view: false,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  });
  if (userProperties) gaSetUserProperties(userProperties);
  return true;
}

/** Whether `initGa` has succeeded in this page. */
export function isGaActive(): boolean {
  return active;
}

/**
 * Send a page view. Pass a route template as `page_location` (never a raw URL
 * with ids or search text) and a fixed `page_title` (never `document.title`).
 */
export function gaPageView(params: {
  page_location: string;
  page_title?: string;
  page_referrer?: string;
}): void {
  gtag("event", "page_view", clean(params));
}

/** Record an event. Names are snake_case; anything else is dropped. */
export function gaEvent(name: string, params?: GaParams): void {
  const n = name?.trim();
  if (!n || !EVENT_NAME_PATTERN.test(n)) return;
  gtag("event", n, clean(params));
}

/** Set user-scoped properties (e.g. platform, role). Never PII. */
export function gaSetUserProperties(properties: GaParams): void {
  const cleaned = clean(properties);
  if (Object.keys(cleaned).length === 0) return;
  gtag("set", "user_properties", cleaned);
}
