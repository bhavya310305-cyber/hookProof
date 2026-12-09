
import test from "node:test";
import assert from "node:assert/strict";

import { sendWebhook } from "../src/executor/sendWebhook.js";

const event = {
  eventId: "evt_local_safety",
  type: "payment.success",
};

test("rejects external targets before calling fetch", async (t) => {
  const fetchMock = t.mock.method(
    globalThis,
    "fetch",
    async () => ({ status: 200, ok: true })
  );

  const unsafeUrls = [
    "https://example.com/webhook",
    "http://192.168.1.10/webhook",
    "http://localhost.evil.com/webhook",
    "http://127.0.0.1.evil.com/webhook",
  ];

  for (const url of unsafeUrls) {
    await assert.rejects(
      sendWebhook(url, event),
      /Webhook URL must point to localhost/
    );
  }

  // No HTTP requests should have been attempted
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("rejects malformed URLs and unsupported protocols", async (t) => {
  const fetchMock = t.mock.method(
    globalThis,
    "fetch",
    async () => ({ status: 200, ok: true })
  );

  await assert.rejects(
    sendWebhook("", event),
    /non-empty string/
  );

  await assert.rejects(
    sendWebhook("not-a-url", event),
    /Invalid webhook URL/
  );

  await assert.rejects(
    sendWebhook("file:///test", event),
    /must use HTTP or HTTPS/
  );

  assert.equal(fetchMock.mock.callCount(), 0);
});

test("rejects URLs containing credentials", async (t) => {
  const fetchMock = t.mock.method(
    globalThis,
    "fetch",
    async () => ({ status: 200, ok: true })
  );

  await assert.rejects(
    sendWebhook(
      "http://user:pass@127.0.0.1:3000/webhook",
      event
    ),
    /must not contain credentials/
  );

  assert.equal(fetchMock.mock.callCount(), 0);
});

test("allows supported loopback URLs", async (t) => {
  const fetchMock = t.mock.method(
    globalThis,
    "fetch",
    async () => ({ status: 200, ok: true })
  );

  const allowedUrls = [
    "http://127.0.0.1:3000/webhook",
    "http://localhost:3000/webhook",
    "http://[::1]:3000/webhook",
  ];

  for (const url of allowedUrls) {
    const result = await sendWebhook(url, event);

    assert.equal(result.status, 200);
    assert.equal(result.ok, true);
  }

  assert.equal(
    fetchMock.mock.callCount(),
    allowedUrls.length
  );

  // Redirects must remain disabled
  for (const call of fetchMock.mock.calls) {
    assert.equal(call.arguments[1].redirect, "manual");
  }
});
