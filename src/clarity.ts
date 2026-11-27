/**
 * Microsoft Clarity (session recordings + heatmaps) for Hexatech front-ends.
 *
 * Browser-safe with no imports and no peer dependencies: it installs the
 * official `window.clarity` queue stub and injects the
 * `https://www.clarity.ms/tag/<projectId>` script once. Every function is
 * safe to call during SSR / in Node (it just does nothing), and every command
 * wrapper is a no-op until `initClarity` has succeeded — so call sites never
 * need their own "is analytics on?" guards, and dev builds (no project id, or
 * `enabled: false`) never touch `window.clarity` at all.
 *
 * Deliberately not exposed: Clarity's `identify` "friendly name" parameter.
 * Hexatech policy is to identify users by their opaque Supabase user id only
 * — never a name, email or phone. See `docs/clarity.md` for the full
 * integration guideline (env vars, tags, masking, privacy text).
 *
 * Framework-free: React/Next.js wiring (where to call `initClarity`, when to
 * re-identify) stays in each product.
 */

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

const PROJECT_ID_PATTERN = /^[a-z0-9]{6,20}$/i;
const SCRIPT_ELEMENT_ID = "hexatech-clarity-tag";

/** Clarity project ids are short alphanumeric strings (e.g. `"abcd1234ef"`). */
export function isValidClarityProjectId(
  projectId: unknown,
): projectId is string {
  return (
    typeof projectId === "string" && PROJECT_ID_PATTERN.test(projectId.trim())
  );
}

/** The tag script URL for a project (throws on an invalid id). */
export function buildClarityScriptUrl(projectId: string): string {
  if (!isValidClarityProjectId(projectId)) {
    throw new Error(`Invalid Clarity project id: ${JSON.stringify(projectId)}`);
  }
  return `https://www.clarity.ms/tag/${encodeURIComponent(projectId.trim())}`;
}

// ---------------------------------------------------------------------------
// Runtime
// ---------------------------------------------------------------------------

export type ClarityTagValue = string | string[];

export interface ClarityInitOptions {
  /** Clarity project id. Empty/undefined/invalid → Clarity stays off. */
  projectId: string | null | undefined;
  /** Extra kill switch, e.g. `import.meta.env.PROD`. Defaults to `true`. */
  enabled?: boolean;
  /** Custom tags applied right after init (`clarity("set", key, value)`). */
  tags?: Record<string, ClarityTagValue | null | undefined>;
}

type ClarityFn = ((...args: unknown[]) => void) & { q?: unknown[] };
type ClarityWindow = Window & { clarity?: ClarityFn };

let active = false;

function clarity(...args: unknown[]): void {
  if (!active || typeof window === "undefined") return;
  const fn = (window as ClarityWindow).clarity;
  if (typeof fn === "function") fn(...args);
}

function normalizeTagValue(
  value: ClarityTagValue | null | undefined,
): ClarityTagValue | null {
  if (value == null) return null;
  if (Array.isArray(value)) {
    const items = value.map((v) => String(v).trim()).filter(Boolean);
    return items.length > 0 ? items : null;
  }
  const trimmed = String(value).trim();
  return trimmed ? trimmed : null;
}

/**
 * Install Clarity once. Returns `true` when Clarity is (now or already)
 * active, `false` when it was skipped (disabled, invalid id, or no DOM).
 * Calling it again after a successful init is a no-op that returns `true`.
 */
export function initClarity(options: ClarityInitOptions): boolean {
  if (active) return true;
  const { projectId, enabled = true, tags } = options;
  if (!enabled || !isValidClarityProjectId(projectId)) return false;
  if (typeof window === "undefined" || typeof document === "undefined")
    return false;

  const w = window as ClarityWindow;
  if (typeof w.clarity !== "function") {
    // The official Clarity stub: queue commands until the tag script loads.
    const stub: ClarityFn = function (this: unknown) {
      // biome-ignore lint/complexity/noArguments: Clarity's loader replays the raw `arguments` objects.
      (stub.q = stub.q || []).push(arguments);
    };
    w.clarity = stub;
  }

  if (!document.getElementById(SCRIPT_ELEMENT_ID)) {
    const script = document.createElement("script");
    script.id = SCRIPT_ELEMENT_ID;
    script.async = true;
    script.src = buildClarityScriptUrl(projectId);
    (document.head ?? document.documentElement).appendChild(script);
  }

  active = true;

  if (tags) {
    for (const [key, value] of Object.entries(tags)) claritySetTag(key, value);
  }
  return true;
}

/** Whether `initClarity` has succeeded in this page. */
export function isClarityActive(): boolean {
  return active;
}

/**
 * Link the current session to an opaque user id (Clarity hashes it
 * client-side). Pass the Supabase `user.id` — never PII.
 */
export function clarityIdentify(
  customId: string,
  options: { sessionId?: string; pageId?: string } = {},
): void {
  const id = customId?.trim();
  if (!id) return;
  const args: unknown[] = ["identify", id];
  if (options.sessionId || options.pageId) args.push(options.sessionId);
  if (options.pageId) args.push(options.pageId);
  clarity(...args);
}

/** Set a custom tag for filtering sessions (empty values are ignored). */
export function claritySetTag(
  key: string,
  value: ClarityTagValue | null | undefined,
): void {
  const k = key?.trim();
  const v = normalizeTagValue(value);
  if (!k || v === null) return;
  clarity("set", k, v);
}

/** Record a custom event (convention: snake_case `<domain>_<action>`). */
export function clarityEvent(name: string): void {
  const n = name?.trim();
  if (!n) return;
  clarity("event", n);
}

/** Prioritise this session for recording (sampling bypass). */
export function clarityUpgrade(reason: string): void {
  const r = reason?.trim();
  if (!r) return;
  clarity("upgrade", r);
}

/**
 * Send a consent signal (Clarity Consent API v2). Only needed once a consent
 * banner exists or EEA/UK/CH traffic matters — see `docs/clarity.md`.
 */
export function clarityConsent(consent: {
  analytics: boolean;
  ads?: boolean;
}): void {
  clarity("consentv2", {
    analytics_Storage: consent.analytics ? "granted" : "denied",
    ad_Storage: consent.ads ? "granted" : "denied",
  });
}
