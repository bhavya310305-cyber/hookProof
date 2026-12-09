
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import {
  createHmac,
  timingSafeEqual,
  randomUUID,
} from "node:crypto";
import { MongoClient } from "mongodb";

import { runSignatureValidation } from "../../src/scenarios/signatureValidation.js";

test("signature scenario detects unauthorized payment creation", async () => {
  const uri = "mongodb://127.0.0.1:27017";

  const database =
    `hookproof_unauthorized_${randomUUID().replaceAll("-", "")}`;

  const signingSecret = "local-security-test-secret";

  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 5000,
  });

  const collection = client
    .db(database)
    .collection("payments");

  const receivedStatuses = [];

  // Intentionally vulnerable temporary receiver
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
      const event = JSON.parse(rawBody.toString("utf8"));

      const signature =
        req.headers["x-hookproof-signature"];

      const validFormat =
        typeof signature === "string" &&
        /^sha256=[a-f0-9]{64}$/.test(signature);

      let signatureValid = false;

      if (validFormat) {
        const expected = createHmac(
          "sha256",
          signingSecret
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

      if (signatureValid) {
        // Correct behavior: valid payment accepted
        await collection.insertOne({
          eventId: event.eventId,
        });

        receivedStatuses.push(200);

        res.writeHead(200);
        res.end("OK");
        return;
      }

      if (validFormat) {
        // SECURITY BUG:
        // Wrong signature, but payment is saved anyway!
        await collection.insertOne({
          eventId: event.eventId,
        });
      }

      // HTTP response looks correct even though
      // unauthorized processing occurred
      receivedStatuses.push(401);

      res.writeHead(401);
      res.end("Invalid signature");

    } catch {
      res.writeHead(500);
      res.end("Internal Server Error");
    }
  });

  let connected = false;

  try {
    await client.connect();
    connected = true;

    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });

    const targetUrl =
      `http://127.0.0.1:${server.address().port}/webhook`;

    // Execute HookProof's real signature scenario
    const result = await runSignatureValidation({
      targetUrl,
      signingSecret,

      mongo: {
        uri,
        database,
        collection: "payments",
      },

      observation: {
        windowMs: 500,
        intervalMs: 100,
      },
    });

    // All HTTP responses look correct
    assert.deepEqual(
      receivedStatuses,
      [200, 401, 401]
    );

    // HTTP assertions should PASS
    for (const name of [
      "validSignatureStatus",
      "invalidSignatureStatus",
      "missingSignatureStatus",
    ]) {
      const assertion = result.assertions.find(
        (item) => item.name === name
      );

      assert.equal(assertion.passed, true);
    }

    // But invalid signature created a payment!
    const invalidAssertion = result.assertions.find(
      (item) =>
        item.name === "invalidSignatureMaxPaymentCount"
    );

    assert.ok(invalidAssertion);
    assert.equal(invalidAssertion.expected, 0);
    assert.equal(invalidAssertion.actual, 1);
    assert.equal(invalidAssertion.passed, false);

    // Missing signature did not create a payment
    const missingAssertion = result.assertions.find(
      (item) =>
        item.name === "missingSignatureMaxPaymentCount"
    );

    assert.ok(missingAssertion);
    assert.equal(missingAssertion.actual, 0);
    assert.equal(missingAssertion.passed, true);

    // Overall scenario MUST fail
    assert.equal(result.scenario, "signature-validation");
    assert.equal(result.passed, false);

    // Independently confirm unauthorized DB record
    const invalidEventId = result.evidence.requests.find(
      (request) => request.case === "invalid-signature"
    ).eventId;

    const unauthorizedCount =
      await collection.countDocuments({
        eventId: invalidEventId,
      });

    assert.equal(unauthorizedCount, 1);

    // Secret must not appear in reported evidence
    assert.equal(
      JSON.stringify(result).includes(signingSecret),
      false
    );

  } finally {
    try {
      if (server.listening) {
        await new Promise((resolve, reject) => {
          server.close((error) =>
            error ? reject(error) : resolve()
          );
        });
      }
    } finally {
      try {
        if (connected) {
          await client.db(database).dropDatabase();
        }
      } finally {
        await client.close();
      }
    }
  }
});
