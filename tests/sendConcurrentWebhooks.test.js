import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";

import { sendConcurrentWebhooks } from "../src/executor/sendConcurrentWebhooks.js";

test("concurrent executor sends all webhook requests", async () => {
  const receivedEvents = [];

  const server = createServer(async (req, res) => {
    let body = "";

    for await (const chunk of req) {
      body += chunk;
    }

    receivedEvents.push(JSON.parse(body));

    res.writeHead(200);
    res.end("OK");
  });

  await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  try {
    const port = server.address().port;

    const event = {
      eventId: "evt_test",
      amount: 1000,
    };

    const results = await sendConcurrentWebhooks(
      `http://127.0.0.1:${port}/webhook`,
      event,
      3
    );

    assert.equal(results.length, 3);
    assert.equal(receivedEvents.length, 3);

    for (const received of receivedEvents) {
      assert.deepEqual(received, event);
    }

    assert.ok(results.every((result) => result.ok));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("concurrent executor rejects invalid delivery count", async () => {
  await assert.rejects(
    sendConcurrentWebhooks(
      "http://127.0.0.1:3000/webhook",
      { eventId: "evt_test" },
      0
    ),
    /positive integer/
  );
});

test("concurrent executor preserves responses when one request fails", async () => {
  let requestCount = 0;

  const server = createServer((req, res) => {
    requestCount++;

    // Simulate a network failure for the second request
    if (requestCount === 2) {
      req.socket.destroy();
      return;
    }

    res.writeHead(200);
    res.end("OK");
  });

  await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  try {
    const port = server.address().port;

    const results = await sendConcurrentWebhooks(
      `http://127.0.0.1:${port}/webhook`,
      { eventId: "evt_network_test" },
      3
    );

    const successful = results.filter((result) => result.ok);
    const failed = results.filter((result) => !result.ok);

    // All requests should be attempted
    assert.equal(requestCount, 3);
    assert.equal(results.length, 3);

    // Two requests should succeed
    assert.equal(successful.length, 2);
    assert.ok(successful.every((result) => result.status === 200));

    // One request should fail without losing other results
    assert.equal(failed.length, 1);
    assert.equal(failed[0].status, null);
    assert.equal(typeof failed[0].error, "string");
    assert.ok(failed[0].error.length > 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});