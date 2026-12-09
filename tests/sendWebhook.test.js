import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";

import { sendWebhook } from "../src/executor/sendWebhook.js";

test("sendWebhook sends a POST request with JSON body", async () => {
  let receivedMethod;
  let receivedBody;
  let receivedContentType;

  const server = createServer(async (req, res) => {
    let body = "";

    for await (const chunk of req) {
      body += chunk;
    }

    receivedMethod = req.method;
    receivedBody = JSON.parse(body);
    receivedContentType = req.headers["content-type"];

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

    const result = await sendWebhook(
      `http://127.0.0.1:${port}/webhook`,
      event
    );

    assert.equal(receivedMethod, "POST");
    assert.equal(receivedContentType, "application/json");
    assert.deepEqual(receivedBody, event);

    assert.equal(result.status, 200);
    assert.equal(result.ok, true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("sendWebhook identifies an HTTP 500 response as unsuccessful", async () => {
  const server = createServer((req, res) => {
    res.writeHead(500);
    res.end("Internal Server Error");
  });

  await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  try {
    const port = server.address().port;

    const result = await sendWebhook(
      `http://127.0.0.1:${port}/webhook`,
      { eventId: "evt_test" }
    );

    assert.equal(result.status, 500);
    assert.equal(result.ok, false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});