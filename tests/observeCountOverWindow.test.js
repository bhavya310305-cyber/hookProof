
import test from "node:test";
import assert from "node:assert/strict";

import { observeCountOverWindow } from "../src/observers/observeCountOverWindow.js";

test("observation window reads count immediately", async () => {
  let calls = 0;

  const result = await observeCountOverWindow({
    readCount: async () => {
      calls++;
      return 1;
    },
    windowMs: 0,
    intervalMs: 10,
  });

  assert.equal(calls, 1);
  assert.equal(result.finalCount, 1);
  assert.equal(result.maxCount, 1);
  assert.deepEqual(result.samples, [1]);
});

test("observation window detects delayed count increases", async () => {
  let calls = 0;

  const result = await observeCountOverWindow({
    readCount: async () => {
      calls++;

      if (calls === 1) return 0;
      if (calls === 2) return 1;

      return 2;
    },
    windowMs: 150,
    intervalMs: 10,
  });

  assert.equal(result.samples[0], 0);
  assert.ok(result.samples.includes(1));
  assert.ok(result.samples.includes(2));

  assert.equal(result.finalCount, 2);
  assert.equal(result.maxCount, 2);
});

test("observation window tracks the highest observed count", async () => {
  let calls = 0;

  const result = await observeCountOverWindow({
    readCount: async () => {
      calls++;
      return calls === 1 ? 2 : 0;
    },
    windowMs: 100,
    intervalMs: 10,
  });

  assert.equal(result.maxCount, 2);
  assert.equal(result.finalCount, 0);
});

test("observation window rejects invalid arguments", async () => {
  await assert.rejects(
    observeCountOverWindow({
      readCount: null,
    }),
    /readCount must be a function/
  );

  for (const windowMs of [-1, 1.5]) {
    await assert.rejects(
      observeCountOverWindow({
        readCount: async () => 1,
        windowMs,
      }),
      /windowMs must be a non-negative integer/
    );
  }

  for (const intervalMs of [0, -1, 1.5]) {
    await assert.rejects(
      observeCountOverWindow({
        readCount: async () => 1,
        intervalMs,
      }),
      /intervalMs must be a positive integer/
    );
  }
});

test("observation window rejects invalid count values", async () => {
  for (const count of [-1, 1.5, NaN, "1"]) {
    await assert.rejects(
      observeCountOverWindow({
        readCount: async () => count,
        windowMs: 0,
      }),
      /Observed count must be a non-negative integer/
    );
  }
});

test("observation window propagates database read errors", async () => {
  await assert.rejects(
    observeCountOverWindow({
      readCount: async () => {
        throw new Error("Database unavailable");
      },
      windowMs: 100,
      intervalMs: 10,
    }),
    /Database unavailable/
  );
});
