
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";

import { createCaptureServer } from "../../src/capture-server/createCaptureServer.js";
import { runDuplicateDelivery } from "../../src/scenarios/duplicateDelivery.js";

test("duplicate delivery detects repeated email side effects", async () => {
  const uri = "mongodb://127.0.0.1:27017";

  const database =
    `hookproof_email_test_${randomUUID().replaceAll("-", "")}`;

  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 5000,
  });

  const capture = createCaptureServer();

  let captureBaseUrl;

  const collection = client.db(database).collection("payments");

  // Temporary receiver with correct database protection
  // but intentionally incorrect email behavior.
  const receiver = createServer(async (req, res) => {
    try {
      let body = "";

      for await (const chunk of req) {
        body += chunk;
      }

      const event = JSON.parse(body);

      // Save payment only once
      try {
        await collection.insertOne({
          eventId: event.eventId,
        });
      } catch (error) {
        if (error.code !== 11000) {
          throw error;
        }
      }

      // INTENTIONAL BUG:
      // Capture an email for every delivery,
      // including duplicate deliveries.
      const captureResponse = await fetch(
        `${captureBaseUrl}/capture`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            eventId: event.eventId,
            kind: "email",
            details: {
              template: "payment-confirmation",
            },
          }),
        }
      );

      if (!captureResponse.ok) {
        throw new Error("Email capture failed");
      }

      res.writeHead(200);
      res.end("OK");
    } catch (error) {
      res.writeHead(500);
      res.end("Internal Server Error");
    }
  });

  let connected = false;
  let captureListening = false;
  let receiverListening = false;

  try {
    await client.connect();
    connected = true;

    // Enforce unique payment records
    await collection.createIndex(
      { eventId: 1 },
      { unique: true }
    );

    // Start temporary Capture Server
    await new Promise((resolve) => {
      capture.server.listen(0, "127.0.0.1", resolve);
    });

    captureListening = true;

    captureBaseUrl =
      `http://127.0.0.1:${capture.server.address().port}`;

    // Start temporary webhook receiver
    await new Promise((resolve) => {
      receiver.listen(0, "127.0.0.1", resolve);
    });

    receiverListening = true;

    const targetUrl =
      `http://127.0.0.1:${receiver.address().port}/webhook`;

    // Execute actual HookProof scenario
    const result = await runDuplicateDelivery({
      targetUrl,

      mongo: {
        uri,
        database,
        collection: "payments",
      },

      deliveries: 3,
      expectedCount: 1,

      capture: {
        baseUrl: captureBaseUrl,
        kind: "email",
        expectedCount: 1,
      },
    });

    // Overall scenario must FAIL because emails repeat
    assert.equal(result.passed, false);

    const paymentAssertion = result.assertions.find(
      (item) => item.name === "paymentCount"
    );

    const responseAssertion = result.assertions.find(
      (item) => item.name === "successfulResponses"
    );

    const emailAssertion = result.assertions.find(
      (item) => item.name === "emailCaptures"
    );

    // Database behavior is correct
    assert.equal(paymentAssertion.actual, 1);
    assert.equal(paymentAssertion.passed, true);

    // All HTTP requests succeeded
    assert.equal(responseAssertion.actual, 3);
    assert.equal(responseAssertion.passed, true);

    // Duplicate email side effect is detected
    assert.equal(emailAssertion.expected, 1);
    assert.equal(emailAssertion.actual, 3);
    assert.equal(emailAssertion.passed, false);

    // Verify that captures belong to the tested event
    assert.equal(
      capture.getCaptures(result.evidence.eventId).length,
      3
    );
  } finally {
    try {
      if (receiverListening) {
        await new Promise((resolve, reject) => {
          receiver.close((error) =>
            error ? reject(error) : resolve()
          );
        });
      }

      if (captureListening) {
        await new Promise((resolve, reject) => {
          capture.server.close((error) =>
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
