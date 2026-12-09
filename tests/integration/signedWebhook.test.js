
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHmac } from "node:crypto";

import { sendWebhook } from "../../src/executor/sendWebhook.js";

test("signed webhook sends a valid HMAC for the exact HTTP body", async () => {
  let receivedRequest = null;

  // Temporary local webhook receiver
  const server = createServer(async (req, res) => {
    try {
      const chunks = [];

      for await (const chunk of req) {
        chunks.push(chunk);
      }

      const rawBody = Buffer.concat(chunks);

      receivedRequest = {
        method: req.method,
        path: req.url,
        body: rawBody,
        contentType: req.headers["content-type"],
        signature: req.headers["x-hookproof-signature"],
      };

      res.writeHead(200);
      res.end("OK");
    } catch {
      res.writeHead(500);
      res.end("Internal Server Error");
    }
  });

  try {
    await new Promise((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });

    const port = server.address().port;

    const targetUrl =
      `http://127.0.0.1:${port}/webhook`;

    // Test-only secret. Never use a production secret here.
    const signingSecret = "hookproof-test-secret";

    const event = {
      eventId: "evt_signed_test",
      type: "payment.success",
      amount: 1000,
    };

    // Send a real signed HTTP request
    const result = await sendWebhook(targetUrl, event, {
      signingSecret,
    });

    // HTTP delivery must succeed
    assert.equal(result.status, 200);
    assert.equal(result.ok, true);

    // Receiver must have captured the request
    assert.ok(receivedRequest);

    assert.equal(receivedRequest.method, "POST");
    assert.equal(receivedRequest.path, "/webhook");

    assert.equal(
      receivedRequest.contentType,
      "application/json"
    );

    // Verify exact JSON bytes sent
    const expectedBody = JSON.stringify(event);

    assert.equal(
      receivedRequest.body.toString("utf8"),
      expectedBody
    );

    // Independently calculate HMAC from received bytes
    const expectedSignature =
      "sha256=" +
      createHmac("sha256", signingSecret)
        .update(receivedRequest.body)
        .digest("hex");

    // Signature header must match
    assert.equal(
      receivedRequest.signature,
      expectedSignature
    );

  } finally {
    if (server.listening) {
      await new Promise((resolve, reject) => {
        server.close((error) =>
          error ? reject(error) : resolve()
        );
      });
    }
  }
});
