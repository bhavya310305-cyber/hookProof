
import test from "node:test";
import assert from "node:assert/strict";

import { createCaptureServer } from "../src/capture-server/createCaptureServer.js";
import { countCapturedActions } from "../src/observers/captureObserver.js";

test("capture observer counts actions by event ID and kind", async () => {
  const capture = createCaptureServer();

  // Start a temporary Capture Server on an available port
  await new Promise((resolve) => {
    capture.server.listen(0, "127.0.0.1", resolve);
  });

  try {
    const port = capture.server.address().port;
    const captureBaseUrl = `http://127.0.0.1:${port}`;

    // Simulate different email and API actions
    const actions = [
      { eventId: "evt_123", kind: "email" },
      { eventId: "evt_123", kind: "email" },
      { eventId: "evt_123", kind: "email" },
      { eventId: "evt_123", kind: "api" },
      { eventId: "evt_456", kind: "email" },
    ];

    // Send actions to the Capture Server
    for (const action of actions) {
      const response = await fetch(
        `${captureBaseUrl}/capture`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(action),
        }
      );

      assert.equal(response.status, 202);
    }

    // Count emails for the first event
    const emailCount = await countCapturedActions({
      captureBaseUrl,
      eventId: "evt_123",
      kind: "email",
    });

    // Count API actions for the first event
    const apiCount = await countCapturedActions({
      captureBaseUrl,
      eventId: "evt_123",
      kind: "api",
    });

    // Count emails for the second event
    const otherEventEmails = await countCapturedActions({
      captureBaseUrl,
      eventId: "evt_456",
      kind: "email",
    });

    // Verify results
    assert.equal(emailCount, 3);
    assert.equal(apiCount, 1);
    assert.equal(otherEventEmails, 1);

    // Unknown events should have zero captures
    const missingCount = await countCapturedActions({
      captureBaseUrl,
      eventId: "evt_unknown",
      kind: "email",
    });

    assert.equal(missingCount, 0);
  } finally {
    await new Promise((resolve) => {
      capture.server.close(resolve);
    });
  }
});
