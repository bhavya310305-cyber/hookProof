
import test from "node:test";
import assert from "node:assert/strict";

import { runScenarios } from "../src/runner/runScenarios.js";

test("runner reports concurrent unsafe URL as an execution error", async (t) => {
  // Prevent any real HTTP request
  const fetchMock = t.mock.method(
    globalThis,
    "fetch",
    async () => {
      throw new Error("fetch should not be called");
    }
  );

  const config = {
    targetUrl: "https://example.com/webhook",

    mongo: {
      uri: "mongodb://127.0.0.1:27017",
      database: "unused_concurrent_safety_test",
      collection: "payments",
    },

    scenarios: {
      duplicateDelivery: {
        enabled: false,
      },

      concurrentDuplicate: {
        enabled: true,
        deliveries: 3,
        repeats: 2,
        expectedCount: 1,
      },

      retryAfterFailure: {
        enabled: false,
      },
    },

    capture: {
      enabled: false,
    },
  };

  // Call the Central Runner directly to test its
  // safety behavior independently of Config Loader
  const result = await runScenarios(config);

  // Exactly one scenario was selected
  assert.equal(result.totalScenarios, 1);
  assert.equal(result.results.length, 1);

  const concurrent = result.results[0];

  assert.equal(
    concurrent.scenario,
    "concurrent-duplicate"
  );

  // Safety violation must be an ERROR, not FAIL
  assert.equal(concurrent.status, "error");
  assert.equal(concurrent.passed, false);

  // Original error code must be preserved
  assert.equal(
    concurrent.error.code,
    "UNSAFE_WEBHOOK_URL"
  );

  assert.match(
    concurrent.error.message,
    /Webhook URL must point to localhost/
  );

  // Overall runner must report ERROR
  assert.equal(result.status, "error");
  assert.equal(result.passed, false);

  // Absolutely no HTTP requests attempted
  assert.equal(fetchMock.mock.callCount(), 0);
});
