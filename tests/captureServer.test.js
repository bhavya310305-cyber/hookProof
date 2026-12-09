import test from "node:test";
import assert from "node:assert/strict";

import { createCaptureServer } from "../src/capture-server/createCaptureServer.js";

test("capture server records side effects by event ID", async () => {
  const capture = createCaptureServer();

  await new Promise((resolve) => {
    capture.server.listen(0, "127.0.0.1", resolve);
  });

  try {
    const port = capture.server.address().port;
    const url = `http://127.0.0.1:${port}/capture`;

    const events = [
      { eventId: "evt_123", kind: "email" },
      { eventId: "evt_123", kind: "email" },
      { eventId: "evt_456", kind: "api" },
    ];

    for (const event of events) {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(event),
      });

      assert.equal(response.status, 202);
    }

    const firstEventCaptures = capture.getCaptures("evt_123");
    const secondEventCaptures = capture.getCaptures("evt_456");

    assert.equal(firstEventCaptures.length, 2);
    assert.equal(secondEventCaptures.length, 1);

    assert.equal(firstEventCaptures[0].kind, "email");
    assert.equal(secondEventCaptures[0].kind, "api");
  } finally {
    await new Promise((resolve) => {
      capture.server.close(resolve);
    });
  }
});

test("capture server rejects invalid payloads and clears captures", async () => {
  const capture = createCaptureServer();

  await new Promise((resolve) => {
    capture.server.listen(0, "127.0.0.1", resolve);
  });

  try {
    const port = capture.server.address().port;
    const url = `http://127.0.0.1:${port}/capture`;

    // Invalid: missing eventId
    const invalidResponse = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        kind: "email",
      }),
    });

    assert.equal(invalidResponse.status, 400);

    // Valid capture
    const validResponse = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        eventId: "evt_test",
        kind: "email",
      }),
    });

    assert.equal(validResponse.status, 202);
    assert.equal(capture.getCaptures("evt_test").length, 1);

    // Remove stored captures
    capture.clearCaptures();

    assert.equal(capture.getCaptures("evt_test").length, 0);
  } finally {
    await new Promise((resolve) => {
      capture.server.close(resolve);
    });
  }
});


test("capture server deletes only the requested event's captures", async () => {
  const capture = createCaptureServer();

  await new Promise((resolve) => {
    capture.server.listen(0, "127.0.0.1", resolve);
  });

  try {
    const port = capture.server.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;

    const actions = [
      { eventId: "evt_101", kind: "email" },
      { eventId: "evt_101", kind: "email" },
      { eventId: "evt_202", kind: "email" },
    ];

    // Record three simulated email actions
    for (const action of actions) {
      const response = await fetch(`${baseUrl}/capture`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(action),
      });

      assert.equal(response.status, 202);
    }

    // Confirm captures exist before cleanup
    assert.equal(capture.getCaptures("evt_101").length, 2);
    assert.equal(capture.getCaptures("evt_202").length, 1);

    // Delete only evt_101 captures
    const deleteResponse = await fetch(
      `${baseUrl}/captures?eventId=evt_101`,
      { method: "DELETE" }
    );

    assert.equal(deleteResponse.status, 200);

    const deleteResult = await deleteResponse.json();

    assert.equal(deleteResult.eventId, "evt_101");
    assert.equal(deleteResult.removed, 2);

    // Verify evt_101 captures were removed
    const firstResponse = await fetch(
      `${baseUrl}/captures?eventId=evt_101`
    );

    const firstResult = await firstResponse.json();

    assert.equal(firstResult.count, 0);

    // Verify evt_202 captures are still present
    const secondResponse = await fetch(
      `${baseUrl}/captures?eventId=evt_202`
    );

    const secondResult = await secondResponse.json();

    assert.equal(secondResult.count, 1);

    // Missing eventId should be rejected
    const invalidResponse = await fetch(
      `${baseUrl}/captures`,
      { method: "DELETE" }
    );

    assert.equal(invalidResponse.status, 400);
  } finally {
    await new Promise((resolve) => {
      capture.server.close(resolve);
    });
  }
});


test("capture server rejects malformed capture fields", async () => {
  const capture = createCaptureServer();

  await new Promise((resolve) => {
    capture.server.listen(0, "127.0.0.1", resolve);
  });

  try {
    const port = capture.server.address().port;
    const url = `http://127.0.0.1:${port}/capture`;

    const invalidPayloads = [
      { eventId: "", kind: "email" },
      { eventId: "   ", kind: "email" },
      { eventId: "evt_123", kind: "sms" },
      { eventId: "evt_123", kind: "email", details: [] },
      { eventId: "evt_123", kind: "email", details: null },
    ];

    for (const payload of invalidPayloads) {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      assert.equal(response.status, 400);
    }

    // Valid payload should still work
    const validResponse = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        eventId: "evt_valid",
        kind: "email",
        details: {
          template: "payment-confirmation",
        },
      }),
    });

    assert.equal(validResponse.status, 202);
    assert.equal(capture.getCaptures("evt_valid").length, 1);
  } finally {
    await new Promise((resolve) => {
      capture.server.close(resolve);
    });
  }
});


test("capture server rejects oversized request bodies", async () => {
  const capture = createCaptureServer();

  await new Promise((resolve) => {
    capture.server.listen(0, "127.0.0.1", resolve);
  });

  try {
    const port = capture.server.address().port;
    const url = `http://127.0.0.1:${port}/capture`;

    // Create a payload larger than 64 KB
    const largePayload = {
      eventId: "evt_large",
      kind: "email",
      details: {
        message: "x".repeat(70 * 1024),
      },
    };

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(largePayload),
    });

    // Oversized payload must be rejected
    assert.equal(response.status, 413);

    // Rejected payload must not be stored
    assert.equal(
      capture.getCaptures("evt_large").length,
      0
    );

    // Normal requests must still work
    const validResponse = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        eventId: "evt_small",
        kind: "email",
      }),
    });

    assert.equal(validResponse.status, 202);
    assert.equal(
      capture.getCaptures("evt_small").length,
      1
    );
  } finally {
    await new Promise((resolve) => {
      capture.server.close(resolve);
    });
  }
});
