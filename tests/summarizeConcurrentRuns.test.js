import test from "node:test";
import assert from "node:assert/strict";

import { summarizeConcurrentRuns } from "../src/scenarios/summarizeConcurrentRuns.js";

test("summary correctly counts failed and duplicate runs", () => {
  const runs = [
    {
      passed: true,
      assertions: [
        { name: "paymentCount", expected: 1, actual: 1 },
      ],
    },
    {
      passed: false,
      assertions: [
        { name: "paymentCount", expected: 1, actual: 3 },
      ],
    },
    {
      passed: false,
      assertions: [
        { name: "paymentCount", expected: 1, actual: 1 },
        { name: "successfulResponses", expected: 3, actual: 2 },
      ],
    },
  ];

  const summary = summarizeConcurrentRuns(runs);

  assert.equal(summary.totalRuns, 3);
  assert.equal(summary.passedRuns, 1);
  assert.equal(summary.failedRuns, 2);
  assert.equal(summary.duplicateRuns, 1);

  assert.ok(
    Math.abs(summary.failureRatePercent - 66.6667) < 0.001
  );
});

test("summary handles zero runs safely", () => {
  const summary = summarizeConcurrentRuns([]);

  assert.equal(summary.totalRuns, 0);
  assert.equal(summary.failedRuns, 0);
  assert.equal(summary.duplicateRuns, 0);
  assert.equal(summary.failureRatePercent, 0);
});