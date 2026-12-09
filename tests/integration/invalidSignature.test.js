
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHmac, timingSafeEqual } from "node:crypto";

import { sendWebhook } from "../../src/executor/sendWebhook.js";
import { signWebhookBody } from "../../src/security/signWebhookBody.js";

test("receiver accepts valid signatures and rejects invalid ones", async () => {
  const receiverSecret = "local-receiver-test-secret";
  const receivedStatuses = [];

  // Temporary receiver that verifies HMAC signatures
  const server = createServer(async (req, res) => {
    if (req.method !== "POST" || req.url !== "/webhook") {
      res.writeHead(404);
      res.end("Not Found");
      return;
    }

    try {
      const chunks = [];

      for await (const chunk of req) {
        chunks.push(chunk);
      }

      // Verify the exact bytes received
      const rawBody = Buffer.concat(chunks);

      const expectedHex = createHmac(
        "sha256",
        receiverSecret
      )
        .update(rawBody)
        .digest("hex");

      const receivedSignature =
        req.headers["x-hookproof-signature"];

      // Require our exact signature format
      const validFormat =
        typeof receivedSignature === "string" &&
        /^sha256=[a-f0-9]{64}$/.test(receivedSignature);

      let signatureValid = false;

      if (validFormat) {
        const receivedBytes = Buffer.from(
          receivedSignature.slice(7),
          "hex"
        );

        const expectedBytes = Buffer.from(
          expectedHex,
          "hex"
        );

        signatureValid = timingSafeEqual(
          receivedBytes,
          expectedBytes
        );
      }

      const status = signatureValid ? 200 : 401;

      receivedStatuses.push(status);

      res.writeHead(status);
      res.end(
        signatureValid ? "OK" : "Invalid signature"
      );
    } catch {
      res.writeHead(500);
      res.end("Internal Server Error");
    }
  });

  try {
    await new Promise((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });

    const targetUrl =
      `http://127.0.0.1:${server.address().port}/webhook`;

    const event = {
      eventId: "evt_signature_security",
      type: "payment.success",
      amount: 1000,
    };

    // CASE 1: Correct secret must be accepted
    const validResult = await sendWebhook(
      targetUrl,
      event,
      {
        signingSecret: receiverSecret,
      }
    );

    assert.equal(validResult.status, 200);
    assert.equal(validResult.ok, true);

    // CASE 2: Wrong secret must be rejected
    const wrongSecretResult = await sendWebhook(
      targetUrl,
      event,
      {
        signingSecret: "incorrect-secret",
      }
    );

    assert.equal(wrongSecretResult.status, 401);
    assert.equal(wrongSecretResult.ok, false);

    // CASE 3: Tamper with body AFTER signing it
    const originalBody = JSON.stringify(event);

    const originalSignature = signWebhookBody(
      originalBody,
      receiverSecret
    );

    const tamperedBody = JSON.stringify({
      ...event,
      amount: 9000,
    });

    // Send modified body with original signature
    const tamperedResponse = await fetch(targetUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-HookProof-Signature": originalSignature,
      },
      body: tamperedBody,
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
    });

    assert.equal(tamperedResponse.status, 401);

    // Verify receiver observed correct decisions
    assert.deepEqual(
      receivedStatuses,
      [200, 401, 401]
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
