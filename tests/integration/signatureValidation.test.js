
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHmac, timingSafeEqual } from "node:crypto";

import { runSignatureValidation } from "../../src/scenarios/signatureValidation.js";

test("signature scenario detects valid and invalid signatures", async () => {
  const receiverSecret = "local-signature-test-secret";

  const receivedStatuses = [];
  const acceptedEventIds = [];

  // Temporary receiver with HMAC verification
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

      const rawBody = Buffer.concat(chunks);

      const signature =
        req.headers["x-hookproof-signature"];

      const validFormat =
        typeof signature === "string" &&
        /^sha256=[a-f0-9]{64}$/.test(signature);

      let signatureValid = false;

      if (validFormat) {
        const expected = createHmac(
          "sha256",
          receiverSecret
        )
          .update(rawBody)
          .digest();

        const received = Buffer.from(
          signature.slice(7),
          "hex"
        );

        signatureValid = timingSafeEqual(
          received,
          expected
        );
      }

      if (!signatureValid) {
        receivedStatuses.push(401);

        res.writeHead(401);
        res.end("Invalid signature");
        return;
      }

      // Process only successfully verified requests
      const event = JSON.parse(rawBody.toString("utf8"));

      acceptedEventIds.push(event.eventId);
      receivedStatuses.push(200);

      res.writeHead(200);
      res.end("OK");
    } catch {
      res.writeHead(500);
      res.end("Internal Server Error");
    }
  });

  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });

    const targetUrl =
      `http://127.0.0.1:${server.address().port}/webhook`;

    // Execute the actual HookProof scenario
    const result = await runSignatureValidation({
      targetUrl,
      signingSecret: receiverSecret,
      expectedValidStatus: 200,
      expectedInvalidStatus: 401,
      expectedUnsignedStatus: 401,
    });

    // HookProof should recognize all three results
    assert.equal(result.scenario, "signature-validation");
    assert.equal(result.passed, true);

    assert.equal(result.assertions.length, 3);

    assert.ok(
      result.assertions.every(
        (assertion) => assertion.passed
      )
    );

    // Receiver must return the expected statuses
    assert.deepEqual(
      receivedStatuses,
      [200, 401, 401]
    );

    // Only the correctly signed event was accepted
    assert.equal(acceptedEventIds.length, 1);

    // All three test events must have unique IDs
    const eventIds = result.evidence.requests.map(
      (request) => request.eventId
    );

    assert.equal(new Set(eventIds).size, 3);

    // Check the evidence produced by HookProof
    assert.deepEqual(
      result.evidence.requests.map(
        (request) => request.status
      ),
      [200, 401, 401]
    );

    // The signing secret must not appear in evidence
    assert.equal(
      JSON.stringify(result).includes(receiverSecret),
      false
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
