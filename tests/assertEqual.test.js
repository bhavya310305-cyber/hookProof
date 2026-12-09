import test from "node:test";
import assert from "node:assert/strict";

import { assertEqual } from "../src/assertions/assertEqual.js";

test("assertEqual passes when expected equals actual", () => {
  const result = assertEqual("paymentCount", 1, 1);

  assert.equal(result.passed, true);
  assert.equal(result.name, "paymentCount");
  assert.equal(result.expected, 1);
  assert.equal(result.actual, 1);
});

test("assertEqual fails when expected differs from actual", () => {
  const result = assertEqual("paymentCount", 1, 3);

  assert.equal(result.passed, false);
  assert.equal(result.expected, 1);
  assert.equal(result.actual, 3);
});