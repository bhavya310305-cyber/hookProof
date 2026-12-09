
import test from "node:test";
import assert from "node:assert/strict";

import { sendConcurrentWebhooks } from "../src/executor/sendConcurrentWebhooks.js";

test("concurrent executor blocks unsafe webhook URLs", async (t) => {
  // Mock fetch so no real network request can happen
  const fetchMock = t.mock.method(
    globalThis,
    "fetch",
    async () => ({ status: 200, ok: true })
  );

  const event = {
    eventId: "evt_concurrent_safety",
    type: "payment.success",
  };

  const unsafeUrls = [
    "https://example.com/webhook",
    "http://192.168.1.10/webhook",
    "http://user:pass@127.0.0.1:3000/webhook",
  ];


for (const url of unsafeUrls) {
  await assert.rejects(
    sendConcurrentWebhooks(url, event, 3),
    (error) => {
      assert.equal(
        error.code,
        "UNSAFE_WEBHOOK_URL"
      );

      return true;
    }
  );
}


  // No HTTP request should have reached fetch
  assert.equal(fetchMock.mock.callCount(), 0);
});
