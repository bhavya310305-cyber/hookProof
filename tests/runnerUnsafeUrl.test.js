
import test from "node:test";
import assert from "node:assert/strict";

import { runScenarios } from "../src/runner/runScenarios.js";

test("runner reports unsafe retry URL as an execution error", async (t) => {
  // Prevent any real network request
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
      database: "unused_test_database",
      collection: "payments",
    },

    scenarios: {
      duplicateDelivery: {
        enabled: false,
      },

      concurrentDuplicate: {
        enabled: false,
      },

      retryAfterFailure: {
        enabled: true,
        maxAttempts: 5,
        expectedCount: 1,
      },
    },

    capture: {
      enabled: false,
    },
  };

  const result = await runScenarios(config);

  // Exactly one scenario should execute
  assert.equal(result.totalScenarios, 1);

  const retry = result.results[0];

  assert.equal(retry.scenario, "retry-after-failure");

  // Safety violation is an ERROR, not an assertion failure
  assert.equal(retry.status, "error");
  assert.equal(retry.passed, false);

  // Original safety error code must survive
  assert.equal(
    retry.error.code,
    "UNSAFE_WEBHOOK_URL"
  );

  assert.match(
    retry.error.message,
    /Webhook URL must point to localhost/
  );

  // Overall runner status must also be ERROR
  assert.equal(result.status, "error");
  assert.equal(result.passed, false);

  // No HTTP requests should be attempted
  assert.equal(fetchMock.mock.callCount(), 0);
});
