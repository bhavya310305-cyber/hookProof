
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";

import { createCaptureServer } from "../../src/capture-server/createCaptureServer.js";
import { runDuplicateDelivery } from "../../src/scenarios/duplicateDelivery.js";

test("duplicate delivery passes when email is triggered only once", async () => {
  const uri = "mongodb://127.0.0.1:27017";

  const database =
    `hookproof_email_fixed_${randomUUID().replaceAll("-", "")}`;

  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 5000,
  });

  const collection = client.db(database).collection("payments");
  const capture = createCaptureServer();

  let captureBaseUrl;
  let connected = false;
  let captureListening = false;
  let receiverListening = false;

  // Temporary receiver with correct payment and email behavior
  const receiver = createServer(async (req, res) => {
    try {
      let body = "";

      for await (const chunk of req) {
        body += chunk;
      }

      const event = JSON.parse(body);
      let paymentCreated = false;

      try {
        await collection.insertOne({
          eventId: event.eventId,
        });

        paymentCreated = true;
      } catch (error) {
        if (error.code !== 11000) {
          throw error;
        }
      }

      // CORRECT BEHAVIOR:
      // Trigger the email only when a new payment is created.
      if (paymentCreated) {
        const response = await fetch(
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

        if (!response.ok) {
          throw new Error("Email capture failed");
        }
      }

      res.writeHead(200);
      res.end("OK");
    } catch (error) {
      res.writeHead(500);
      res.end("Internal Server Error");
    }
  });

  try {
    await client.connect();
    connected = true;

    // Prevent duplicate payment records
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

    // Run actual HookProof scenario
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

    // Everything should PASS
    assert.equal(result.passed, true);

    const paymentAssertion = result.assertions.find(
      (item) => item.name === "paymentCount"
    );

    const responseAssertion = result.assertions.find(
      (item) => item.name === "successfulResponses"
    );

    const emailAssertion = result.assertions.find(
      (item) => item.name === "emailCaptures"
    );

    assert.equal(paymentAssertion.actual, 1);
    assert.equal(paymentAssertion.passed, true);

    assert.equal(responseAssertion.actual, 3);
    assert.equal(responseAssertion.passed, true);

    assert.equal(emailAssertion.actual, 1);
    assert.equal(emailAssertion.passed, true);

    assert.equal(
      capture.getCaptures(result.evidence.eventId).length,
      1
    );
  } finally {
    try {
      if (receiverListening) {
        await new Promise((resolve) => receiver.close(resolve));
      }

      if (captureListening) {
        await new Promise((resolve) =>
          capture.server.close(resolve)
        );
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
