
import test from "node:test";
import assert from "node:assert/strict";

import { executeRetrySequence } from "../src/executor/executeRetrySequence.js";
import { sendWebhook } from "../src/executor/sendWebhook.js";

test("retry executor stops after immediate success", async () => {
  const event = { eventId: "evt_success" };
  let calls = 0;

  const result = await executeRetrySequence({
    event,
    maxAttempts: 3,
    deliver: async () => {
      calls++;
      return { status: 200, ok: true };
    },
  });

  assert.equal(calls, 1);
  assert.equal(result.totalAttempts, 1);
  assert.equal(result.finalClassification, "success");
  assert.equal(result.recovered, false);
});

test("retry executor stops on permanent HTTP 400 failure", async () => {
  const event = { eventId: "evt_permanent" };
  let calls = 0;

  const result = await executeRetrySequence({
    event,
    maxAttempts: 3,
    deliver: async () => {
      calls++;
      return { status: 400, ok: false };
    },
  });

  assert.equal(calls, 1);
  assert.equal(result.totalAttempts, 1);
  assert.equal(
    result.finalClassification,
    "permanent-failure"
  );
  assert.equal(result.recovered, false);
});

test("retry executor stops after maximum attempts", async () => {
  const event = { eventId: "evt_exhausted" };
  let calls = 0;

  const result = await executeRetrySequence({
    event,
    maxAttempts: 3,
    deliver: async () => {
      calls++;
      return { status: 503, ok: false };
    },
  });

  assert.equal(calls, 3);
  assert.equal(result.totalAttempts, 3);
  assert.equal(
    result.finalClassification,
    "retryable-failure"
  );
  assert.equal(result.recovered, false);

  assert.deepEqual(
    result.attempts.map((attempt) => attempt.status),
    [503, 503, 503]
  );
});

test("retry executor recovers after network failure", async () => {
  const event = { eventId: "evt_network" };
  let calls = 0;

  const result = await executeRetrySequence({
    event,
    maxAttempts: 3,
    deliver: async () => {
      calls++;

      if (calls === 1) {
        throw new Error("Connection refused");
      }

      return { status: 200, ok: true };
    },
  });

  assert.equal(calls, 2);
  assert.equal(result.recovered, true);
  assert.equal(result.totalAttempts, 2);

  assert.equal(result.attempts[0].status, null);
  assert.equal(
    result.attempts[0].classification,
    "retryable-failure"
  );
  assert.equal(
    result.attempts[0].error,
    "Connection refused"
  );

  assert.equal(result.attempts[1].status, 200);
});

test("retry executor preserves the same event across attempts", async () => {
  const event = {
    eventId: "evt_same",
    paymentId: "pay_123",
  };

  const receivedEvents = [];

  const result = await executeRetrySequence({
    event,
    maxAttempts: 3,
    deliver: async (receivedEvent) => {
      receivedEvents.push(receivedEvent);

      return receivedEvents.length === 1
        ? { status: 503, ok: false }
        : { status: 200, ok: true };
    },
  });

  assert.equal(receivedEvents.length, 2);

  // Both deliveries receive the original event object
  assert.strictEqual(receivedEvents[0], event);
  assert.strictEqual(receivedEvents[1], event);

  assert.deepEqual(
    result.attempts.map((attempt) => attempt.eventId),
    ["evt_same", "evt_same"]
  );
});

test("retry executor rejects invalid arguments", async () => {
  const validEvent = { eventId: "evt_valid" };
  const validDeliver = async () => ({
    status: 200,
    ok: true,
  });

  await assert.rejects(
    executeRetrySequence({
      event: {},
      deliver: validDeliver,
    }),
    /valid event with eventId/
  );

  await assert.rejects(
    executeRetrySequence({
      event: validEvent,
      deliver: null,
    }),
    /deliver must be a function/
  );

  for (const maxAttempts of [0, -1, 1.5]) {
    await assert.rejects(
      executeRetrySequence({
        event: validEvent,
        deliver: validDeliver,
        maxAttempts,
      }),
      /maxAttempts must be a positive integer/
    );
  }
});



test("retry executor stops immediately for unsafe URLs", async () => {
  const event = {
    eventId: "evt_unsafe_retry",
  };

  let deliveryCalls = 0;

  await assert.rejects(
    executeRetrySequence({
      event,
      maxAttempts: 5,

      deliver: async (currentEvent) => {
        deliveryCalls++;

        return sendWebhook(
          "https://example.com/webhook",
          currentEvent
        );
      },
    }),

    (error) => {
      assert.equal(
        error.code,
        "UNSAFE_WEBHOOK_URL"
      );

      assert.match(
        error.message,
        /Webhook URL must point to localhost/
      );

      return true;
    }
  );

  // Must stop after the first attempt
  assert.equal(deliveryCalls, 1);
});
