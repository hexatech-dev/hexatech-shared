import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import {
  buildClarityScriptUrl,
  isValidClarityProjectId,
} from "../dist/clarity.js";

// Each runtime test imports a fresh module instance (distinct URL) so the
// module-level "active" flag never leaks between tests.
let freshCounter = 0;
const freshClarity = () => import(`../dist/clarity.js?fresh=${++freshCounter}`);

/** Minimal DOM stand-in: enough for initClarity's stub + script injection. */
function installFakeDom() {
  const appended = [];
  const byId = new Map();
  globalThis.window = {};
  globalThis.document = {
    head: {
      appendChild(el) {
        appended.push(el);
        if (el.id) byId.set(el.id, el);
      },
    },
    documentElement: null,
    getElementById: (id) => byId.get(id) ?? null,
    createElement: (tag) => ({
      tagName: tag.toUpperCase(),
      id: "",
      async: false,
      src: "",
    }),
  };
  return {
    appended,
    queue: () => (globalThis.window.clarity?.q ?? []).map((a) => [...a]),
  };
}

afterEach(() => {
  delete globalThis.window;
  delete globalThis.document;
});

describe("isValidClarityProjectId", () => {
  it("accepts short alphanumeric ids (trimmed)", () => {
    assert.equal(isValidClarityProjectId("abcd1234ef"), true);
    assert.equal(isValidClarityProjectId("  ABCD1234EF  "), true);
  });

  it("rejects empty, malformed or non-string values", () => {
    assert.equal(isValidClarityProjectId(""), false);
    assert.equal(isValidClarityProjectId("abc"), false);
    assert.equal(isValidClarityProjectId("abcd-1234"), false);
    assert.equal(isValidClarityProjectId("a".repeat(21)), false);
    assert.equal(isValidClarityProjectId(undefined), false);
    assert.equal(isValidClarityProjectId(12345678), false);
  });
});

describe("buildClarityScriptUrl", () => {
  it("builds the tag URL", () => {
    assert.equal(
      buildClarityScriptUrl(" abcd1234ef "),
      "https://www.clarity.ms/tag/abcd1234ef",
    );
  });

  it("throws on an invalid id", () => {
    assert.throws(() => buildClarityScriptUrl("not valid!"));
  });
});

describe("initClarity without a DOM (SSR / Node)", () => {
  it("returns false and commands are no-ops", async () => {
    const c = await freshClarity();
    assert.equal(c.initClarity({ projectId: "abcd1234ef" }), false);
    assert.equal(c.isClarityActive(), false);
    assert.doesNotThrow(() => {
      c.clarityIdentify("user-1");
      c.claritySetTag("app", "x");
      c.clarityEvent("x_y");
      c.clarityConsent({ analytics: true });
    });
  });
});

describe("initClarity with a DOM", () => {
  it("skips when disabled or the id is missing/invalid", async () => {
    const dom = installFakeDom();
    const c = await freshClarity();
    assert.equal(
      c.initClarity({ projectId: "abcd1234ef", enabled: false }),
      false,
    );
    assert.equal(c.initClarity({ projectId: undefined }), false);
    assert.equal(c.initClarity({ projectId: "bad id" }), false);
    assert.equal(c.isClarityActive(), false);
    assert.equal(dom.appended.length, 0);
    assert.equal(globalThis.window.clarity, undefined);
    c.claritySetTag("app", "x");
    assert.equal(globalThis.window.clarity, undefined);
  });

  it("injects the script once, queues initial tags, and is idempotent", async () => {
    const dom = installFakeDom();
    const c = await freshClarity();
    assert.equal(
      c.initClarity({
        projectId: "abcd1234ef",
        tags: { app: "sportik", empty: "  ", none: null },
      }),
      true,
    );
    assert.equal(c.initClarity({ projectId: "abcd1234ef" }), true);
    assert.equal(c.isClarityActive(), true);
    assert.equal(dom.appended.length, 1);
    assert.equal(dom.appended[0].src, "https://www.clarity.ms/tag/abcd1234ef");
    assert.equal(dom.appended[0].async, true);
    assert.deepEqual(dom.queue(), [["set", "app", "sportik"]]);
  });

  it("queues identify / set / event / upgrade / consentv2 commands", async () => {
    const dom = installFakeDom();
    const c = await freshClarity();
    c.initClarity({ projectId: "abcd1234ef" });
    c.clarityIdentify(" user-1 ");
    c.clarityIdentify("user-2", { pageId: "p1" });
    c.clarityIdentify("   ");
    c.claritySetTag("roles", ["owner", " ", "viewer"]);
    c.clarityEvent("auction_started");
    c.clarityUpgrade("bug_report");
    c.clarityConsent({ analytics: true });
    assert.deepEqual(dom.queue(), [
      ["identify", "user-1"],
      ["identify", "user-2", undefined, "p1"],
      ["set", "roles", ["owner", "viewer"]],
      ["event", "auction_started"],
      ["upgrade", "bug_report"],
      ["consentv2", { analytics_Storage: "granted", ad_Storage: "denied" }],
    ]);
  });

  it("reuses an existing window.clarity instead of replacing it", async () => {
    installFakeDom();
    const calls = [];
    globalThis.window.clarity = (...args) => calls.push(args);
    const c = await freshClarity();
    c.initClarity({ projectId: "abcd1234ef" });
    c.clarityEvent("x_y");
    assert.deepEqual(calls, [["event", "x_y"]]);
  });
});
