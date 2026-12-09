
import test from "node:test";
import assert from "node:assert/strict";

import { classifyDeliveryResult } from "../src/executor/classifyDeliveryResult.js";

test("classifier recognizes successful HTTP responses", () => {
  for (const status of [200, 201, 204]) {
    assert.equal(
      classifyDeliveryResult({ status, ok: true }),
      "success"
    );
  }
});

test("classifier recognizes permanent HTTP failures", () => {
  for (const status of [400, 401, 403, 404, 422]) {
    assert.equal(
      classifyDeliveryResult({ status, ok: false }),
      "permanent-failure"
    );
  }
});

test("classifier recognizes retryable HTTP failures", () => {
  for (const status of [408, 429, 500, 502, 503, 504]) {
    assert.equal(
      classifyDeliveryResult({ status, ok: false }),
      "retryable-failure"
    );
  }
});

test("classifier recognizes network failures", () => {
  const result = {
    status: null,
    ok: false,
    error: "Connection refused",
  };

  assert.equal(
    classifyDeliveryResult(result),
    "retryable-failure"
  );
});

test("classifier rejects invalid input objects", () => {
  for (const input of [null, undefined, "error", []]) {
    assert.throws(
      () => classifyDeliveryResult(input),
      /Delivery result must be an object/
    );
  }
});

test("classifier rejects invalid HTTP status codes", () => {
  for (const status of [0, 99, 600, -1, "503", 200.5]) {
    assert.throws(
      () =>
        classifyDeliveryResult({
          status,
          ok: false,
        }),
      /Invalid HTTP status/
    );
  }
});
