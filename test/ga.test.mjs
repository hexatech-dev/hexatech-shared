import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { buildGaScriptUrl, isValidGaMeasurementId } from "../dist/ga.js";

// Fresh module instance per test so the module-level "active" flag never leaks.
let freshCounter = 0;
const freshGa = () => import(`../dist/ga.js?fresh=${++freshCounter}`);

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
    createElement: (tag) => ({ tagName: tag.toUpperCase(), id: "", src: "" }),
  };
  return {
    appended,
    calls: () => (globalThis.window.dataLayer ?? []).map((a) => [...a]),
  };
}

afterEach(() => {
  delete globalThis.window;
  delete globalThis.document;
});

describe("isValidGaMeasurementId", () => {
  it("accepts G- ids", () => {
    assert.equal(isValidGaMeasurementId("G-8VLY2S123Y"), true);
  });
  it("rejects others", () => {
    for (const bad of ["", "G-", "UA-12345-1", "g-8vly2s123y", "G-ab", undefined, 5]) {
      assert.equal(isValidGaMeasurementId(bad), false);
    }
  });
});

describe("buildGaScriptUrl", () => {
  it("builds the gtag url and throws on invalid ids", () => {
    assert.equal(
      buildGaScriptUrl("G-8VLY2S123Y"),
      "https://www.googletagmanager.com/gtag/js?id=G-8VLY2S123Y",
    );
    assert.throws(() => buildGaScriptUrl("nope"));
  });
});

describe("runtime", () => {
  it("is a no-op without a DOM, when disabled, or with a bad id", async () => {
    const ga = await freshGa();
    assert.equal(ga.initGa({ measurementId: "G-8VLY2S123Y" }), false);
    assert.doesNotThrow(() => ga.gaEvent("x_y"));
    installFakeDom();
    assert.equal(ga.initGa({ measurementId: "G-8VLY2S123Y", enabled: false }), false);
    assert.equal(ga.initGa({ measurementId: "bad" }), false);
    assert.equal(ga.isGaActive(), false);
    assert.equal(globalThis.window.gtag, undefined);
  });

  it("injects the tag once and always forces the privacy defaults", async () => {
    const ga = await freshGa();
    const dom = installFakeDom();
    assert.equal(
      ga.initGa({
        measurementId: "G-8VLY2S123Y",
        config: { send_page_view: true, allow_google_signals: true },
        userProperties: { app_platform: "web", empty: "" },
      }),
      true,
    );
    assert.equal(ga.initGa({ measurementId: "G-8VLY2S123Y" }), true);
    assert.equal(dom.appended.length, 1);
    const calls = dom.calls();
    assert.equal(calls[0][0], "js");
    assert.deepEqual(calls[1], [
      "config",
      "G-8VLY2S123Y",
      {
        send_page_view: false,
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
      },
    ]);
    assert.deepEqual(calls[2], ["set", "user_properties", { app_platform: "web" }]);
  });

  it("sends events and page views, dropping empty params and bad names", async () => {
    const ga = await freshGa();
    const dom = installFakeDom();
    ga.initGa({ measurementId: "G-8VLY2S123Y" });
    ga.gaEvent("customer_created", { method: "form", extra: undefined });
    ga.gaEvent("Bad Name");
    ga.gaEvent("");
    ga.gaPageView({ page_location: "https://app.jalkhata.in/customers", page_title: "Customers" });
    const calls = dom.calls().slice(2);
    assert.deepEqual(calls, [
      ["event", "customer_created", { method: "form" }],
      [
        "event",
        "page_view",
        { page_location: "https://app.jalkhata.in/customers", page_title: "Customers" },
      ],
    ]);
  });
});
